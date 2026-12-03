import { Router } from 'express';
import { one, many, tx } from '../../lib/db.js';
import { parse, z } from '../../lib/validate.js';
import { conflict, forbidden, notFound } from '../../lib/errors.js';
import { authenticate, requireRole, hasPermission } from '../../lib/auth.js';
import { audit } from '../../lib/audit.js';
import { publishToRoom } from '../../realtime/hub.js';
import { rateLimit } from '../../lib/rateLimit.js';
import {
  loadConsultation, participantRole, presentConsultation, presentMessage, accept, start, complete, cancelBeforeStart, systemMessage,
} from './service.js';
import { latestChart, generateChart, presentChart } from '../charts/service.js';
import { presentBirth } from '../clients/routes.js';
import { putObject } from '../files/storage.js';
import { postEntry } from '../wallet/service.js';
import { REVIEW_TAGS } from '../content/appConfig.js';
import { rupees } from '../../lib/money.js';
import { badRequest } from '../../lib/errors.js';
import { profileInsights } from '../charts/compute.js';
import { ai } from '../../providers/ai/index.js';
import { LANGUAGES } from '../../lib/languages.js';
import { LANGUAGE_NAMES } from '../ai/prompt.js';

const r = Router();
r.use(authenticate);

/** Statuses in which the assigned astrologer may access the client's chart and profile. */
const CHART_ACCESS_STATUSES = ['accepted', 'ready', 'in_progress'];
const POST_SESSION_ACCESS_MIN = 60; // wrap-up window for notes after completion

r.get('/', async (req, res) => {
  const { status } = parse(z.object({ status: z.string().optional() }), req.query);
  const statuses = status ? status.split(',') : null;
  let rows;
  if (req.user.role === 'astrologer') {
    rows = await many(
      `SELECT c.consultation_id FROM consultations c JOIN astrologer_profiles a USING (astrologer_id)
       WHERE a.user_id = $1 AND ($2::text[] IS NULL OR c.status = ANY($2)) ORDER BY c.created_at DESC LIMIT 100`,
      [req.user.userId, statuses],
    );
  } else if (req.user.role === 'customer') {
    rows = await many(
      `SELECT c.consultation_id FROM consultations c JOIN client_profiles p USING (client_id)
       WHERE p.user_id = $1 AND ($2::text[] IS NULL OR c.status = ANY($2)) ORDER BY c.created_at DESC LIMIT 100`,
      [req.user.userId, statuses],
    );
  } else throw forbidden();
  const out = [];
  for (const row of rows) {
    const c = await loadConsultation(null, row.consultation_id);
    const unread = await one(
      `SELECT count(*)::int AS n FROM messages WHERE consultation_id = $1 AND read_at IS NULL
       AND (sender_user_id IS NULL OR sender_user_id <> $2) AND kind = 'text'`, [c.consultation_id, req.user.userId],
    );
    out.push({ ...presentConsultation(c, req.user.role), unreadCount: unread.n });
  }
  res.json(out);
});

async function forParticipant(req, lock = false, t = null) {
  const c = await loadConsultation(t, req.params.id, lock);
  if (req.user.role === 'admin' && hasPermission(req.user, 'bookings.view')) return { c, role: 'admin' };
  return { c, role: participantRole(c, req.user) };
}

r.get('/:id', async (req, res) => {
  const { c, role } = await forParticipant(req);
  res.json(presentConsultation(c, role));
});

r.post('/:id/accept', requireRole('astrologer'), async (req, res) => {
  const out = await tx(async (t) => {
    const { c } = await forParticipant(req, true, t);
    if (c.accept_deadline && new Date(c.accept_deadline) < new Date()) throw conflict('This request has expired');
    return accept(t, c);
  });
  res.json(presentConsultation(out, 'astrologer'));
});

r.post('/:id/reject', requireRole('astrologer'), async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().max(300).default('The astrologer is unavailable') }), req.body || {});
  const out = await tx(async (t) => {
    const { c } = await forParticipant(req, true, t);
    if (c.status === 'requested') return cancelBeforeStart(t, c, { to: 'rejected', by: 'astrologer', byUserId: req.user.userId, reason });
    if (['accepted', 'ready'].includes(c.status)) {
      return cancelBeforeStart(t, c, { to: 'cancelled', by: 'astrologer', byUserId: req.user.userId, reason });
    }
    throw conflict(`Cannot decline a ${c.status} consultation`);
  });
  res.json(presentConsultation(out.consultation, 'astrologer'));
});

r.post('/:id/start', requireRole('astrologer'), async (req, res) => {
  const out = await tx(async (t) => {
    const { c } = await forParticipant(req, true, t);
    const busy = await t.one(`SELECT 1 FROM consultations WHERE astrologer_id = $1 AND status = 'in_progress' AND consultation_id <> $2`,
      [c.astrologer_id, c.consultation_id]);
    if (busy) throw conflict('Finish your current consultation first');
    return start(t, c);
  });
  res.json(presentConsultation(out, 'astrologer'));
});

r.post('/:id/end', async (req, res) => {
  const out = await tx(async (t) => {
    const { c, role } = await forParticipant(req, true, t);
    if (role === 'admin') throw forbidden();
    if (c.status !== 'in_progress') throw conflict('Consultation is not in progress');
    return complete(t, c, { endedBy: role, reason: `ended by ${role}` });
  });
  res.json(presentConsultation(out, req.user.role));
});

// ───────────── Messages (REST fallback; WebSocket is primary) ─────────────
r.get('/:id/messages', async (req, res) => {
  const { c } = await forParticipant(req);
  const after = Number(req.query.afterSeq || 0);
  const rows = await many('SELECT * FROM messages WHERE consultation_id = $1 AND seq > $2 ORDER BY seq LIMIT 500', [c.consultation_id, after]);
  res.json(rows.map(presentMessage));
});

export async function postMessage(c, user, { content, clientMsgId }) {
  if (c.status !== 'in_progress') throw conflict('Messages can be sent only while the consultation is in progress');
  const role = participantRole(c, user);
  const m = await one(
    `INSERT INTO messages (consultation_id, sender_user_id, sender_role, content, client_msg_id) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (consultation_id, sender_user_id, client_msg_id) DO UPDATE SET client_msg_id = EXCLUDED.client_msg_id
     RETURNING *`,
    [c.consultation_id, user.userId, role, content, clientMsgId || null],
  );
  const msg = presentMessage(m);
  publishToRoom(c.consultation_id, { type: 'message', message: msg });
  return msg;
}

const messageSchema = z.object({ content: z.string().trim().min(1).max(4000), clientMsgId: z.string().max(64).optional() });
r.post('/:id/messages', rateLimit('msg', 60, 60, (req) => req.user.userId), async (req, res) => {
  const b = parse(messageSchema, req.body);
  const c = await loadConsultation(null, req.params.id);
  res.status(201).json(await postMessage(c, req.user, b));
});

r.post('/:id/read', async (req, res) => {
  const { upToSeq } = parse(z.object({ upToSeq: z.number().int() }), req.body);
  const { c } = await forParticipant(req);
  await markRead(c.consultation_id, req.user.userId, upToSeq);
  res.json({ ok: true });
});

export async function markRead(consultationId, userId, upToSeq) {
  await one(
    `UPDATE messages SET read_at = now(), delivered_at = COALESCE(delivered_at, now())
     WHERE consultation_id = $1 AND seq <= $2 AND read_at IS NULL AND (sender_user_id IS NULL OR sender_user_id <> $3)`,
    [consultationId, upToSeq, userId],
  );
  publishToRoom(consultationId, { type: 'read', consultationId, userId, upToSeq });
}

// ───────────── Client chart & profile for the assigned astrologer (U4/U5) ─────────────
function canAccessClientData(c) {
  if (CHART_ACCESS_STATUSES.includes(c.status)) return true;
  return c.status === 'completed' && c.ended_at && Date.now() - new Date(c.ended_at) < POST_SESSION_ACCESS_MIN * 60000;
}

async function authorizeClientData(req, purpose) {
  const c = await loadConsultation(null, req.params.id);
  let role;
  try {
    role = participantRole(c, req.user);
  } catch (e) {
    await audit(null, { actor: req.user, action: 'chart.access', targetType: 'consultation', targetId: req.params.id, purpose, outcome: 'denied', ip: req.ip });
    throw e;
  }
  if (role === 'astrologer' && !canAccessClientData(c)) {
    await audit(null, { actor: req.user, action: 'chart.access', targetType: 'consultation', targetId: c.consultation_id, purpose, outcome: 'denied', context: { status: c.status }, ip: req.ip });
    throw forbidden('Client details are available only during an accepted consultation');
  }
  return { c, role };
}

r.get('/:id/client-chart', async (req, res) => {
  const { c, role } = await authorizeClientData(req, 'consultation_chart_view');
  const bp = await one('SELECT * FROM birth_profiles WHERE birth_profile_id = $1', [c.birth_profile_id]);
  const chart = await latestChart(null, c.birth_profile_id);
  let availability = 'available';
  if (!chart) availability = 'missing';
  else if (chart.status === 'stale' || chart.birth_profile_version !== bp.version) availability = 'stale';
  await audit(null, {
    actor: req.user, action: 'chart.view', targetType: 'birth_profile', targetId: c.birth_profile_id, purpose: 'consultation',
    context: { consultationId: c.consultation_id, chartId: chart?.chart_id || null, viewerRole: role }, ip: req.ip,
  });
  res.json({
    consultationId: c.consultation_id,
    availability,
    canGenerate: Boolean(bp) && !bp.archived_at,
    birthProfile: presentBirth(bp),
    chart: presentChart(chart),
  });
});

r.post('/:id/client-chart/generate', async (req, res) => {
  const { c } = await authorizeClientData(req, 'consultation_chart_generate');
  const chart = await tx(async (t) => {
    const bp = await t.one('SELECT * FROM birth_profiles WHERE birth_profile_id = $1 FOR UPDATE', [c.birth_profile_id]);
    await audit(t, { actor: req.user, action: 'chart.generate', targetType: 'birth_profile', targetId: bp.birth_profile_id, purpose: 'consultation', context: { consultationId: c.consultation_id } });
    return generateChart(t, bp, req.body?.config);
  });
  res.status(201).json(presentChart(chart));
});

r.get('/:id/client-summary', requireRole('astrologer'), async (req, res) => {
  const { c } = await authorizeClientData(req, 'consultation_client_summary');
  const [profile, history] = await Promise.all([
    one('SELECT full_name, gender, preferred_language FROM client_profiles WHERE client_id = $1', [c.client_id]),
    many(`SELECT consultation_id, status, started_at, billable_seconds FROM consultations
          WHERE client_id = $1 AND astrologer_id = $2 AND status = 'completed' AND consultation_id <> $3 ORDER BY started_at DESC LIMIT 10`,
      [c.client_id, c.astrologer_id, c.consultation_id]),
  ]);
  await audit(null, { actor: req.user, action: 'client_profile.view', targetType: 'client', targetId: c.client_id, purpose: 'consultation', context: { consultationId: c.consultation_id }, ip: req.ip });
  res.json({ name: profile.full_name, gender: profile.gender, preferredLanguage: profile.preferred_language, topic: c.topic, previousConsultationsWithYou: history });
});

// ───────────── Private astrologer notes ─────────────
r.get('/:id/notes', requireRole('astrologer'), async (req, res) => {
  const { c } = await forParticipant(req);
  res.json(await many('SELECT note_id, body, created_at FROM consultation_notes WHERE consultation_id = $1 AND astrologer_id = $2 ORDER BY created_at',
    [c.consultation_id, c.astrologer_id]));
});

r.post('/:id/notes', requireRole('astrologer'), async (req, res) => {
  const { body } = parse(z.object({ body: z.string().trim().min(1).max(4000) }), req.body);
  const { c } = await authorizeClientData(req, 'consultation_notes');
  res.status(201).json(await one(
    'INSERT INTO consultation_notes (consultation_id, astrologer_id, body) VALUES ($1,$2,$3) RETURNING note_id, body, created_at',
    [c.consultation_id, c.astrologer_id, body],
  ));
});

// ───────────── Reviews & receipt (customer) ─────────────
r.post('/:id/review', requireRole('customer'), async (req, res) => {
  const b = parse(z.object({
    rating: z.number().int().min(1).max(5), comment: z.string().trim().max(1000).optional(),
    tags: z.array(z.enum(REVIEW_TAGS)).max(8).default([]),
  }), req.body);
  const review = await tx(async (t) => {
    const { c } = await forParticipant(req, true, t);
    if (c.status !== 'completed') throw conflict('You can review only completed consultations');
    const exists = await t.one('SELECT 1 FROM reviews WHERE consultation_id = $1', [c.consultation_id]);
    if (exists) throw conflict('You have already reviewed this consultation');
    const row = await t.one(
      'INSERT INTO reviews (consultation_id, client_id, astrologer_id, rating, comment, tags) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [c.consultation_id, c.client_id, c.astrologer_id, b.rating, b.comment || null, b.tags],
    );
    await t.query(
      `UPDATE astrologer_profiles a SET rating_avg = s.avg, rating_count = s.n FROM
         (SELECT COALESCE(avg(rating),0) AS avg, count(*)::int AS n FROM reviews WHERE astrologer_id = $1 AND status = 'published') s
       WHERE a.astrologer_id = $1`, [c.astrologer_id],
    );
    return row;
  });
  res.status(201).json(review);
});

r.get('/:id/receipt', async (req, res) => {
  const { c, role } = await forParticipant(req);
  const payments = await many(
    `SELECT p.transaction_id, p.gateway, p.gateway_payment_id, p.amount_paise, p.captured_paise, p.refunded_paise, p.status, p.created_at
     FROM payment_transactions p WHERE booking_id = $1 AND status <> 'created' ORDER BY created_at`, [c.booking_id],
  );
  const refunds = await many(
    `SELECT r.refund_id, r.amount_paise, r.reason, r.created_at FROM refunds r JOIN payment_transactions p USING (transaction_id)
     WHERE p.booking_id = $1`, [c.booking_id],
  );
  res.json({
    receiptNumber: `RCPT-${c.booking_id.slice(0, 8).toUpperCase()}`,
    consultation: presentConsultation(c, role),
    payments, refunds,
    note: 'Taxes and invoice format to be confirmed with finance/tax professionals before launch.',
  });
});


// ───────────── Attachments (images / PDFs shared during a live session) ─────────────
const ATTACHMENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
r.post('/:id/attachments', rateLimit('attach', 20, 600, (req) => req.user.userId), async (req, res) => {
  const b = parse(z.object({
    fileName: z.string().trim().min(1).max(120), mimeType: z.enum(ATTACHMENT_TYPES), contentBase64: z.string().min(10),
  }), req.body);
  const c = await loadConsultation(null, req.params.id);
  const role = participantRole(c, req.user);
  if (c.status !== 'in_progress') throw conflict('Files can be shared only while the consultation is in progress');
  const buf = Buffer.from(b.contentBase64, 'base64');
  if (buf.length > 5 * 1024 * 1024) throw badRequest('File must be 5 MB or smaller');
  const storageKey = await putObject(buf);
  const attachment = { fileName: b.fileName.replace(/[^\w.\- ]/g, '_'), mimeType: b.mimeType, sizeBytes: buf.length, storageKey };
  const m = await one(
    `INSERT INTO messages (consultation_id, sender_user_id, sender_role, kind, content, attachment) VALUES ($1,$2,$3,'file',$4,$5) RETURNING *`,
    [c.consultation_id, req.user.userId, role, attachment.fileName, attachment],
  );
  const msg = presentMessage(m);
  publishToRoom(c.consultation_id, { type: 'message', message: msg });
  res.status(201).json(msg);
});

// ───────────── Extend a live wallet-paid session ─────────────
r.post('/:id/extend', requireRole('customer'), async (req, res) => {
  const { minutes } = parse(z.object({ minutes: z.number().int().refine((m) => [5, 10, 15, 20, 30].includes(m), 'Choose 5, 10, 15, 20 or 30 minutes') }), req.body);
  const out = await tx(async (t) => {
    const { c } = await forParticipant(req, true, t);
    if (c.status !== 'in_progress') throw conflict('Only a live consultation can be extended');
    if (c.payment_method !== 'wallet') throw conflict('Only wallet-paid consultations can be extended');
    if (c.duration_minutes + minutes > 120) throw badRequest('Consultations can last at most 120 minutes');
    const extra = c.rate_paise * minutes;
    await postEntry(t, { userId: c.client_user_id, type: 'hold', amountPaise: -extra, bookingId: c.booking_id, description: `Extended consultation by ${minutes} min` });
    await t.query('UPDATE bookings SET duration_minutes = duration_minutes + $2, quoted_amount_paise = quoted_amount_paise + $3, updated_at = now() WHERE booking_id = $1',
      [c.booking_id, minutes, extra]);
    const row = await t.one('UPDATE consultations SET max_billable_seconds = max_billable_seconds + $2, updated_at = now() WHERE consultation_id = $1 RETURNING *',
      [c.consultation_id, minutes * 60]);
    await systemMessage(t, c.consultation_id, `Session extended by ${minutes} minutes (₹${rupees(extra)} held from wallet).`);
    const full = { ...c, ...row, duration_minutes: c.duration_minutes + minutes, quoted_amount_paise: c.quoted_amount_paise + extra };
    t.afterCommit(() => publishToRoom(c.consultation_id, { type: 'consultation.state', consultation: presentConsultation(full) }));
    return full;
  });
  res.json(presentConsultation(out, 'customer'));
});

export default r;

// ───────────── Astrologer co-pilot: computed chart highlights + AI talking points ─────────────
const copilotCache = new Map(); // consultationId -> { at, body }
r.get('/:id/copilot', rateLimit('copilot', 20, 600, (req) => req.user.userId), async (req, res) => {
  const { c, role } = await authorizeClientData(req, 'consultation_copilot');
  if (role !== 'astrologer') throw forbidden('The co-pilot is for the astrologer');
  const cached = copilotCache.get(c.consultation_id);
  if (cached && Date.now() - cached.at < 10 * 60_000 && !req.query.refresh) return res.json(cached.body);
  const bp = await one('SELECT * FROM birth_profiles WHERE birth_profile_id = $1', [c.birth_profile_id]);
  const { chart, navamsa, dasha, yogas, doshas, sadeSati } = profileInsights(bp);
  const recent = await many(`SELECT sender_role, content FROM messages WHERE consultation_id = $1 AND kind = 'text' ORDER BY seq DESC LIMIT 12`, [c.consultation_id]);
  const facts = {
    summary: chart.summary, lagnaReliable: chart.ascendant.reliable,
    planets: chart.planets.map((p) => `${p.name} ${p.sign} H${p.house}${p.retrograde && !['Rahu', 'Ketu'].includes(p.name) ? ' R' : ''}`),
    dasha: dasha ? `${dasha.mahadasha.lord}/${dasha.antardasha.lord} until ${dasha.antardasha.end.slice(0, 10)}` : null,
    yogas: yogas.filter((y) => y.present).map((y) => y.name), doshas: doshas.filter((d) => d.present).map((d) => d.name),
    vargottama: navamsa.planets.filter((p) => p.vargottama).map((p) => p.name),
    sadeSati: sadeSati.active ? `${sadeSati.phase} phase until ${sadeSati.end}` : 'not active',
  };
  let talkingPoints = await ai.complete({
    task: 'copilot', maxTokens: 600,
    system: 'You assist a professional Vedic astrologer during a paid consultation. From the computed chart facts and the customer\'s question, list 3 to 5 short talking points (one line each, starting with "- "), naming the chart basis for each. Do not invent facts beyond those given. No fear-based or fatalistic statements. The astrologer decides what to say.',
    prompt: `<topic>${c.topic || 'not stated'}</topic>\n<facts>${JSON.stringify(facts)}</facts>\n<recent_chat>${recent.reverse().map((m) => `${m.sender_role}: ${m.content}`).join('\n').slice(-3000)}</recent_chat>`,
  });
  if (!talkingPoints) {
    talkingPoints = [
      dasha && `- Running ${facts.dasha}: frame timing around the ${dasha.antardasha.lord} sub-period.`,
      facts.yogas.length && `- Yogas present: ${facts.yogas.slice(0, 3).join(', ')}.`,
      facts.doshas.length && `- Doshas flagged: ${facts.doshas.join(', ')} — check cancellations before mentioning.`,
      `- Sade Sati: ${facts.sadeSati}.`,
      !facts.lagnaReliable && '- Birth time is not exact: lean on Moon-based analysis.',
    ].filter(Boolean).join('\n');
  }
  await audit(null, { actor: req.user, action: 'chart.copilot', targetType: 'birth_profile', targetId: c.birth_profile_id, purpose: 'consultation', context: { consultationId: c.consultation_id }, ip: req.ip });
  const body = { facts, talkingPoints, generatedAt: new Date().toISOString(), provider: ai.provider, note: 'AI suggestions for the astrologer only. Verify against the chart before using.' };
  copilotCache.set(c.consultation_id, { at: Date.now(), body });
  res.json(body);
});

// ───────────── Live chat translation (cached per message and language) ─────────────
r.post('/:id/messages/:messageId/translate', rateLimit('translate', 120, 600, (req) => req.user.userId), async (req, res) => {
  const { to } = parse(z.object({ to: z.enum(LANGUAGES) }), req.body);
  const { c } = await forParticipant(req);
  const m = await one(`SELECT message_id, content, kind FROM messages WHERE message_id = $1 AND consultation_id = $2`, [req.params.messageId, c.consultation_id]);
  if (!m || m.kind !== 'text') throw notFound('Message');
  const hit = await one('SELECT text FROM message_translations WHERE message_id = $1 AND lang = $2', [m.message_id, to]);
  if (hit) return res.json({ messageId: m.message_id, lang: to, text: hit.text, cached: true });
  const text = await ai.complete({
    task: 'translate', maxTokens: 1200,
    system: `Translate the chat message inside <text> into ${LANGUAGE_NAMES[to]} (native script). Keep names and astrology terms (dasha, nakshatra, Lagna, planet names) recognisable. Output only the translation, nothing else.`,
    prompt: `<text>${m.content}</text>`,
  });
  if (!text) throw badRequest('This message could not be translated');
  await one(`INSERT INTO message_translations (message_id, lang, text) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING 1`, [m.message_id, to, text]);
  res.json({ messageId: m.message_id, lang: to, text, cached: false });
});
