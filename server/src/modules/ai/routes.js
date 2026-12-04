// Customer-facing AI Astrologer API (chat and voice share it; voice clients do speech on-device).
import { Router } from 'express';
import { one, many, tx } from '../../lib/db.js';
import { parse, z } from '../../lib/validate.js';
import { authenticate, requireRole, clientIdFor } from '../../lib/auth.js';
import { rateLimit } from '../../lib/rateLimit.js';
import { audit } from '../../lib/audit.js';
import { conflict } from '../../lib/errors.js';
import { LANGUAGES } from '../../lib/languages.js';
import { ai } from '../../providers/ai/index.js';
import {
  AI_FREE_QUESTIONS, AI_RATES, freeQuestionsLeft, presentSession, presentMessage, startSession, extendSession, endSession,
  ownSession, loadSession, ask, handoff, reportMessage,
} from './service.js';
import { AI_PLAN, activePlan, presentPlan, subscribe, setAutoRenew, dailyReading } from './plan.js';

const r = Router();
r.use(authenticate, requireRole('customer'));
r.use(async (req, _res, next) => { req.clientId = await clientIdFor(req.user.userId); next(); });

r.get('/status', async (req, res) => {
  const c = await one('SELECT ai_consent_at FROM client_profiles WHERE client_id = $1', [req.clientId]);
  const active = await one(`SELECT s.*, b.full_name FROM ai_sessions s JOIN birth_profiles b USING (birth_profile_id) WHERE s.client_id = $1 AND s.status = 'active'`, [req.clientId]);
  res.json({
    consented: Boolean(c?.ai_consent_at), freeQuestions: AI_FREE_QUESTIONS, freeQuestionsLeft: await freeQuestionsLeft(null, req.clientId),
    rates: AI_RATES, plan: presentPlan(await activePlan(null, req.clientId)),
    planOffer: { pricePaise: AI_PLAN.pricePaise, minutes: AI_PLAN.minutes, days: AI_PLAN.days },
    activeSession: active ? presentSession(active) : null, provider: ai.provider,
    disclosure: 'The AI Astrologer is an automated system, not a human astrologer. It reads your saved kundli to answer. Answers are guidance, not medical, legal or financial advice. Conversations are stored and may be reviewed by our team for safety and quality.',
  });
});

r.post('/consent', async (req, res) => {
  await tx(async (t) => {
    await t.query('UPDATE client_profiles SET ai_consent_at = COALESCE(ai_consent_at, now()) WHERE client_id = $1', [req.clientId]);
    await audit(t, { actor: req.user, action: 'ai.consent', targetType: 'client', targetId: req.clientId, purpose: 'ai_astrologer' });
  });
  res.json({ consented: true });
});

r.get('/sessions', async (req, res) => {
  const rows = await many(
    `SELECT s.*, b.full_name FROM ai_sessions s JOIN birth_profiles b USING (birth_profile_id) WHERE s.client_id = $1 ORDER BY s.created_at DESC LIMIT 50`, [req.clientId],
  );
  res.json(rows.map(presentSession));
});

r.post('/sessions', rateLimit('ai-start', 20, 3600, (req) => req.user.userId), async (req, res) => {
  const b = parse(z.object({
    birthProfileId: z.string().uuid(), mode: z.enum(['chat', 'voice']).default('chat'),
    free: z.boolean().default(false), usePlan: z.boolean().default(false), minutes: z.number().int().min(1).max(60).default(10),
    language: z.enum(LANGUAGES).default('en'),
  }), req.body);
  const s = await startSession({ user: req.user, clientId: req.clientId, ...b });
  const messages = await many('SELECT * FROM ai_messages WHERE session_id = $1 ORDER BY created_at', [s.session_id]);
  res.status(201).json({ ...presentSession(s), messages: messages.map(presentMessage) });
});

r.get('/sessions/:id', async (req, res) => {
  const s = await ownSession(null, req.user, req.params.id);
  const messages = await many('SELECT * FROM ai_messages WHERE session_id = $1 ORDER BY created_at', [s.session_id]);
  res.json({ ...presentSession(s), messages: messages.map(presentMessage), freeQuestionsLeft: s.is_free ? await freeQuestionsLeft(null, req.clientId) : null });
});

r.post('/sessions/:id/messages', rateLimit('ai-ask', 30, 600, (req) => req.user.userId), async (req, res) => {
  const { content } = parse(z.object({ content: z.string().trim().min(1).max(1500) }), req.body);
  res.json(await ask(req.user, req.params.id, content));
});

r.post('/sessions/:id/extend', async (req, res) => {
  const { minutes } = parse(z.object({ minutes: z.number().int().min(1).max(60) }), req.body);
  res.json(presentSession(await extendSession(req.user, req.params.id, minutes)));
});

r.post('/sessions/:id/end', async (req, res) => {
  const s = await tx(async (t) => {
    const cur = await ownSession(t, req.user, req.params.id, true);
    if (cur.status !== 'active') throw conflict('This session has already ended');
    return endSession(t, cur, 'ended by you');
  });
  const messages = await many('SELECT * FROM ai_messages WHERE session_id = $1 ORDER BY created_at', [s.session_id]);
  res.json({ ...presentSession(s), messages: messages.map(presentMessage) });
});

r.post('/sessions/:id/handoff', rateLimit('ai-handoff', 10, 3600, (req) => req.user.userId), async (req, res) => {
  res.json(await handoff(req.user, req.params.id));
});

// ───────────── AI Plus monthly plan ─────────────
r.post('/plan', rateLimit('ai-plan', 10, 3600, (req) => req.user.userId), async (req, res) => {
  res.status(201).json(presentPlan(await subscribe({ user: req.user, clientId: req.clientId })));
});

r.put('/plan/auto-renew', async (req, res) => {
  const { autoRenew } = parse(z.object({ autoRenew: z.boolean() }), req.body);
  res.json(presentPlan(await setAutoRenew({ clientId: req.clientId, autoRenew })));
});

r.get('/plan/daily', rateLimit('ai-daily', 30, 3600, (req) => req.user.userId), async (req, res) => {
  const q = parse(z.object({ birthProfileId: z.string().uuid(), language: z.enum(LANGUAGES).default('en') }), req.query);
  res.json(await dailyReading({ clientId: req.clientId, ...q }));
});

r.post('/messages/:id/report', async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string().trim().min(1).max(500) }), req.body);
  await reportMessage(req.user, req.params.id, reason);
  res.json({ reported: true });
});

export default r;
export { loadSession };
