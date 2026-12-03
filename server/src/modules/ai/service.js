// AI Astrologer sessions: free questions, per-minute wallet billing, the chat turn and hand-off.
import { db, many, one, tx } from '../../lib/db.js';
import { badRequest, conflict, forbidden, notFound, AppError } from '../../lib/errors.js';
import { rupees } from '../../lib/money.js';
import { publishToUser } from '../../realtime/hub.js';
import { postEntry } from '../wallet/service.js';
import { ai } from '../../providers/ai/index.js';
import { systemPrompt, toolsFor, isDistress, DISTRESS_REPLY, LANGUAGE_NAMES } from './prompt.js';

const env = process.env;
export const AI_FREE_QUESTIONS = Number(env.AI_FREE_QUESTIONS ?? 3);
export const AI_RATES = { chat: Number(env.AI_CHAT_RATE_PAISE ?? 500), voice: Number(env.AI_VOICE_RATE_PAISE ?? 800) };
const FREE_SESSION_MINUTES = 30;
const HISTORY_MESSAGES = 20;

// ───────────── Approved rules (cached briefly; they change rarely) ─────────────
let rulesCache = { at: 0, rows: [] };
export async function approvedRules() {
  if (Date.now() - rulesCache.at < 60_000) return rulesCache.rows;
  const rows = await many(`SELECT topic, title, body FROM ai_rules WHERE status = 'approved' ORDER BY topic, title`);
  rulesCache = { at: Date.now(), rows };
  return rows;
}
export const clearRulesCache = () => { rulesCache = { at: 0, rows: [] }; };

// ───────────── Presenters ─────────────
export const presentSession = (s) => ({
  id: s.session_id, birthProfileId: s.birth_profile_id, personName: s.full_name, mode: s.mode, status: s.status, language: s.language,
  isFree: s.is_free, ratePaise: s.rate_paise, minutes: s.minutes, heldPaise: s.held_paise, chargedPaise: s.charged_paise,
  questions: s.questions, startedAt: s.started_at, expiresAt: s.expires_at, endedAt: s.ended_at, endReason: s.end_reason,
  flagged: s.flagged, handoffSummary: s.handoff_summary,
});
export const presentMessage = (m) => ({
  id: m.message_id, role: m.role, content: m.content, reported: m.reported, createdAt: m.created_at,
  basis: (m.tool_trace || []).filter((t) => t.ok).map((t) => t.name),
});

export async function freeQuestionsLeft(t, clientId) {
  const r = await db(t).one(`SELECT COALESCE(sum(questions),0)::int AS used FROM ai_sessions WHERE client_id = $1 AND is_free`, [clientId]);
  return Math.max(0, AI_FREE_QUESTIONS - r.used);
}

export async function loadSession(t, id, lock = false) {
  const s = await db(t).one(
    `SELECT s.*, b.full_name FROM ai_sessions s JOIN birth_profiles b USING (birth_profile_id) WHERE s.session_id = $1 ${lock ? 'FOR UPDATE OF s' : ''}`, [id],
  );
  if (!s) throw notFound('AI session');
  return s;
}

export async function ownSession(t, user, id, lock = false) {
  const s = await loadSession(t, id, lock);
  if (s.user_id !== user.userId) throw notFound('AI session');
  return s;
}

// ───────────── Start / extend / end ─────────────
export async function startSession({ user, clientId, birthProfileId, mode, minutes, free, language }) {
  return tx(async (t) => {
    const consent = await t.one('SELECT ai_consent_at FROM client_profiles WHERE client_id = $1', [clientId]);
    if (!consent?.ai_consent_at) throw new AppError(412, 'ai_consent_required', 'Please accept the AI Astrologer terms first.');
    const bp = await t.one('SELECT birth_profile_id FROM birth_profiles WHERE birth_profile_id = $1 AND client_id = $2 AND archived_at IS NULL', [birthProfileId, clientId]);
    if (!bp) throw notFound('Birth profile');
    await t.query('SELECT 1 FROM client_profiles WHERE client_id = $1 FOR UPDATE', [clientId]);
    const active = await t.one(`SELECT session_id FROM ai_sessions WHERE client_id = $1 AND status = 'active'`, [clientId]);
    if (active) throw conflict('You already have an AI session open. End it before starting a new one.', { code: 'ai_session_active', sessionId: active.session_id });

    let s;
    if (free) {
      if ((await freeQuestionsLeft(t, clientId)) <= 0) throw conflict('Your free questions are used up. Start a paid session to continue.', { code: 'ai_free_used' });
      s = await t.one(
        `INSERT INTO ai_sessions (client_id, user_id, birth_profile_id, mode, language, is_free, expires_at)
         VALUES ($1,$2,$3,$4,$5,true, now() + make_interval(mins => $6)) RETURNING session_id`,
        [clientId, user.userId, birthProfileId, mode, language, FREE_SESSION_MINUTES],
      );
    } else {
      const rate = AI_RATES[mode];
      s = await t.one(
        `INSERT INTO ai_sessions (client_id, user_id, birth_profile_id, mode, language, rate_paise, minutes, held_paise, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now() + make_interval(mins => $7)) RETURNING session_id`,
        [clientId, user.userId, birthProfileId, mode, language, rate, minutes, rate * minutes],
      );
      await postEntry(t, { userId: user.userId, type: 'hold', amountPaise: -rate * minutes, aiSessionId: s.session_id,
        description: `AI Astrologer ${mode} — ${minutes} min held at ${rupees(rate)}/min` });
    }
    await t.query(`INSERT INTO ai_messages (session_id, role, content) VALUES ($1,'notice',$2)`, [s.session_id,
      free ? `You are chatting with the Astrovedas AI Astrologer, an AI system. ${await freeQuestionsLeft(t, clientId)} free question(s) left.`
        : `You are chatting with the Astrovedas AI Astrologer, an AI system. Billed per started minute at ${rupees(AI_RATES[mode])}/min, up to ${minutes} min. Unused minutes go back to your wallet.`]);
    return loadSession(t, s.session_id);
  });
}

export async function extendSession(user, id, minutes) {
  return tx(async (t) => {
    const s = await ownSession(t, user, id, true);
    if (s.status !== 'active') throw conflict('This session has ended');
    if (s.is_free) throw badRequest('Free sessions cannot be extended; start a paid session instead.');
    const amount = s.rate_paise * minutes;
    await postEntry(t, { userId: s.user_id, type: 'hold', amountPaise: -amount, aiSessionId: s.session_id, description: `AI Astrologer — ${minutes} more min held` });
    await t.query(`UPDATE ai_sessions SET minutes = minutes + $2, held_paise = held_paise + $3,
                   expires_at = GREATEST(expires_at, now()) + make_interval(mins => $2) WHERE session_id = $1`, [s.session_id, minutes, amount]);
    return loadSession(t, s.session_id);
  });
}

/** End and settle: charge started minutes (minimum one) up to the amount held; release the rest. */
export async function endSession(t, s, reason) {
  if (s.status !== 'active') return s;
  const endedAt = new Date();
  let charged = 0;
  if (!s.is_free) {
    const elapsedMin = Math.max(1, Math.ceil((endedAt - new Date(s.started_at)) / 60_000));
    charged = Math.min(s.held_paise, elapsedMin * s.rate_paise);
    // An unanswered session (no question asked) is not charged.
    if (s.questions === 0) charged = 0;
    await postEntry(t, { userId: s.user_id, type: 'release', amountPaise: s.held_paise - charged, aiSessionId: s.session_id, description: 'AI Astrologer — unused balance released' });
  }
  await t.query(`UPDATE ai_sessions SET status = 'ended', ended_at = $2, end_reason = $3, charged_paise = $4 WHERE session_id = $1`,
    [s.session_id, endedAt, reason, charged]);
  await t.query(`INSERT INTO ai_messages (session_id, role, content) VALUES ($1,'notice',$2)`, [s.session_id,
    s.is_free ? `Session ended (${reason}).` : `Session ended (${reason}). Charged ${rupees(charged)}; the rest of the held amount is back in your wallet.`]);
  t.afterCommit(() => publishToUser(s.user_id, { type: 'ai.ended', sessionId: s.session_id, chargedPaise: charged }));
  return loadSession(t, s.session_id);
}

// ───────────── A chat turn ─────────────
const inFlight = new Set();

export async function ask(user, id, content) {
  if (inFlight.has(id)) throw conflict('Please wait for the current answer to finish.');
  inFlight.add(id);
  try {
    const s = await ownSession(null, user, id);
    if (s.status !== 'active') throw conflict('This session has ended');
    if (new Date(s.expires_at) <= new Date()) {
      await tx(async (t) => endSession(t, await loadSession(t, id, true), 'time up'));
      throw conflict('Your session time is up. Start a new session to continue.', { code: 'ai_time_up' });
    }
    if (s.is_free && (await freeQuestionsLeft(null, s.client_id)) <= 0) {
      throw conflict('Your free questions are used up. Start a paid session to continue.', { code: 'ai_free_used' });
    }
    const userMsg = await one(`INSERT INTO ai_messages (session_id, role, content) VALUES ($1,'user',$2) RETURNING *`, [id, content]);
    // Safety first: a person in distress gets help numbers, not a reading. The model is not called.
    if (isDistress(content)) {
      const reply = DISTRESS_REPLY[s.language] || DISTRESS_REPLY.en;
      const m = await one(`INSERT INTO ai_messages (session_id, role, content, model, safety) VALUES ($1,'assistant',$2,'safety',$3) RETURNING *`,
        [id, reply, { distress: true }]);
      await one(`UPDATE ai_sessions SET flagged = true, flag_reason = COALESCE(flag_reason, 'distress language') WHERE session_id = $1 RETURNING 1`, [id]);
      publishToUser(user.userId, { type: 'ai.done', sessionId: id, message: presentMessage(m) });
      return { user: presentMessage(userMsg), reply: presentMessage(m), safety: 'distress' };
    }

    // Distress messages above are not counted against free questions or billing.
    await one(`UPDATE ai_sessions SET questions = questions + 1 WHERE session_id = $1 RETURNING questions`, [id]);
    const bp = await one('SELECT * FROM birth_profiles WHERE birth_profile_id = $1', [s.birth_profile_id]);
    const history = (await many(
      `SELECT role, content FROM (SELECT role, content, created_at FROM ai_messages WHERE session_id = $1 AND role IN ('user','assistant')
       ORDER BY created_at DESC LIMIT $2) h ORDER BY created_at`, [id, HISTORY_MESSAGES],
    )).map((m) => ({ role: m.role, content: m.content }));
    // The API needs the conversation to start with a user turn.
    while (history.length && history[0].role !== 'user') history.shift();

    const { tools, execute } = toolsFor(bp);
    publishToUser(user.userId, { type: 'ai.start', sessionId: id });
    const out = await ai.converse({
      system: systemPrompt({ language: s.language, mode: s.mode, rules: await approvedRules() }),
      messages: history, tools, executeTool: execute, voice: s.mode === 'voice',
      onText: (delta) => publishToUser(user.userId, { type: 'ai.delta', sessionId: id, text: delta }),
    });
    const text = out.text || 'Sorry, I could not form an answer. Please rephrase your question.';
    const m = await one(
      `INSERT INTO ai_messages (session_id, role, content, model, tool_trace, usage, safety) VALUES ($1,'assistant',$2,$3,$4,$5,$6) RETURNING *`,
      [id, text, out.model, JSON.stringify(out.toolTrace), out.usage, out.stopReason === 'refusal' ? { refusal: true } : null],
    );
    publishToUser(user.userId, { type: 'ai.done', sessionId: id, message: presentMessage(m) });
    const left = s.is_free ? await freeQuestionsLeft(null, s.client_id) : null;
    if (s.is_free && left === 0) await tx(async (t) => endSession(t, await loadSession(t, id, true), 'free questions used'));
    return { user: presentMessage(userMsg), reply: presentMessage(m), freeQuestionsLeft: left };
  } finally {
    inFlight.delete(id);
  }
}

/** Summarise the AI conversation for a human astrologer; the customer reviews it before booking. */
export async function handoff(user, id) {
  const s = await ownSession(null, user, id);
  const msgs = await many(`SELECT role, content FROM ai_messages WHERE session_id = $1 AND role IN ('user','assistant') ORDER BY created_at`, [id]);
  if (!msgs.some((m) => m.role === 'user')) throw badRequest('Ask at least one question before handing over.');
  const transcript = msgs.map((m) => `${m.role === 'user' ? 'Customer' : 'AI'}: ${m.content}`).join('\n').slice(-8000);
  let summary = await ai.complete({
    task: 'summary', maxTokens: 400,
    system: 'You write short hand-over notes for a human Vedic astrologer. Write 2 to 4 plain sentences in English: what the customer wants to know and any chart points the AI raised. No greetings, no advice, no personal data beyond the questions.',
    prompt: `<transcript>\n${transcript}\n</transcript>`,
  });
  if (!summary) summary = `Customer asked the AI astrologer: ${msgs.filter((m) => m.role === 'user').map((m) => m.content).join(' / ').slice(0, 400)}`;
  const ended = await tx(async (t) => {
    await t.query('UPDATE ai_sessions SET handoff_summary = $2 WHERE session_id = $1', [id, summary]);
    return endSession(t, await loadSession(t, id, true), 'handed over to an astrologer');
  });
  return { summary, birthProfileId: s.birth_profile_id, session: presentSession(ended) };
}

export async function reportMessage(user, messageId, reason) {
  const m = await one(`SELECT m.*, s.user_id FROM ai_messages m JOIN ai_sessions s USING (session_id) WHERE m.message_id = $1`, [messageId]);
  if (!m || m.user_id !== user.userId) throw notFound('Message');
  if (m.role !== 'assistant') throw forbidden('Only AI answers can be reported');
  await tx(async (t) => {
    await t.query('UPDATE ai_messages SET reported = true, report_reason = $2 WHERE message_id = $1', [messageId, reason]);
    await t.query(`UPDATE ai_sessions SET flagged = true, flag_reason = COALESCE(flag_reason, 'answer reported'), reviewed_at = NULL WHERE session_id = $1`, [m.session_id]);
  });
}

/** Scheduler: settle sessions whose time ran out. */
export async function endExpiredSessions() {
  const rows = await many(`SELECT session_id FROM ai_sessions WHERE status = 'active' AND expires_at < now()`);
  for (const r of rows) {
    if (inFlight.has(r.session_id)) continue;
    try { await tx(async (t) => endSession(t, await loadSession(t, r.session_id, true), 'time up')); } catch (e) { console.error('ai expiry failed', e.message); }
  }
  return rows.length;
}

export { LANGUAGE_NAMES };
