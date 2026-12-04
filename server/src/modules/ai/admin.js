// Admin: review AI conversations (flagged, reported or any), and manage astrologer-approved interpretation rules.
import { Router } from 'express';
import { one, many, tx } from '../../lib/db.js';
import { parse, z } from '../../lib/validate.js';
import { notFound } from '../../lib/errors.js';
import { authenticate, requireRole, requirePermission as perm } from '../../lib/auth.js';
import { audit } from '../../lib/audit.js';
import { presentSession, presentMessage, clearRulesCache } from './service.js';

const r = Router();
r.use(authenticate, requireRole('admin'));

r.get('/summary', perm('ai.review'), async (_req, res) => {
  const k = await one(`SELECT
    (SELECT count(*) FROM ai_sessions WHERE created_at > now() - interval '24 hours')::int AS sessions_24h,
    (SELECT count(*) FROM ai_sessions WHERE status = 'active')::int AS active,
    (SELECT count(*) FROM ai_sessions WHERE flagged AND reviewed_at IS NULL)::int AS to_review,
    (SELECT count(*) FROM ai_messages WHERE reported)::int AS reported_answers,
    (SELECT COALESCE(sum(charged_paise),0) FROM ai_sessions WHERE ended_at > now() - interval '30 days')::bigint AS revenue_30d,
    (SELECT count(*) FROM ai_subscriptions WHERE status = 'active' AND period_end > now())::int AS plan_subscribers,
    (SELECT COALESCE(sum(price_paise),0) FROM ai_subscriptions WHERE created_at > now() - interval '30 days')::bigint AS plan_revenue_30d`);
  res.json(k);
});

r.get('/sessions', perm('ai.review'), async (req, res) => {
  const q = parse(z.object({ filter: z.enum(['to_review', 'flagged', 'reported', 'all']).default('to_review'), limit: z.coerce.number().int().min(1).max(200).default(50) }), req.query);
  const where = { to_review: 's.flagged AND s.reviewed_at IS NULL', flagged: 's.flagged', reported: 'EXISTS (SELECT 1 FROM ai_messages m WHERE m.session_id = s.session_id AND m.reported)', all: 'true' }[q.filter];
  const rows = await many(
    `SELECT s.*, b.full_name, u.phone,
       (SELECT count(*) FROM ai_messages m WHERE m.session_id = s.session_id AND m.reported)::int AS reported_count
     FROM ai_sessions s JOIN birth_profiles b USING (birth_profile_id) JOIN user_accounts u ON u.user_id = s.user_id
     WHERE ${where} ORDER BY s.created_at DESC LIMIT $1`, [q.limit],
  );
  res.json(rows.map((s) => ({ ...presentSession(s), customerPhone: s.phone ? `••••${String(s.phone).slice(-4)}` : null, flagReason: s.flag_reason, reportedCount: s.reported_count, reviewedAt: s.reviewed_at })));
});

r.get('/sessions/:id', perm('ai.review'), async (req, res) => {
  const s = await one(`SELECT s.*, b.full_name FROM ai_sessions s JOIN birth_profiles b USING (birth_profile_id) WHERE s.session_id = $1`, [req.params.id]);
  if (!s) throw notFound('AI session');
  const msgs = await many('SELECT * FROM ai_messages WHERE session_id = $1 ORDER BY created_at', [s.session_id]);
  await audit(null, { actor: req.user, action: 'ai.transcript.view', targetType: 'ai_session', targetId: s.session_id, purpose: 'safety_review' });
  res.json({ ...presentSession(s), flagReason: s.flag_reason, reviewedAt: s.reviewed_at,
    messages: msgs.map((m) => ({ ...presentMessage(m), model: m.model, toolTrace: m.tool_trace, reportReason: m.report_reason, safety: m.safety })) });
});

r.post('/sessions/:id/review', perm('ai.review'), async (req, res) => {
  const { note } = parse(z.object({ note: z.string().max(1000).optional() }), req.body);
  const s = await tx(async (t) => {
    const row = await t.one('UPDATE ai_sessions SET reviewed_at = now(), reviewed_by = $2 WHERE session_id = $1 RETURNING session_id', [req.params.id, req.user.userId]);
    if (!row) throw notFound('AI session');
    await audit(t, { actor: req.user, action: 'ai.session.reviewed', targetType: 'ai_session', targetId: row.session_id, purpose: 'safety_review', context: { note } });
    return row;
  });
  res.json({ reviewed: true, id: s.session_id });
});

// ───────────── Interpretation rules ─────────────
const presentRule = (x) => ({ id: x.rule_id, topic: x.topic, title: x.title, body: x.body, status: x.status, approvedBy: x.approved_by, updatedAt: x.updated_at });
const ruleSchema = z.object({
  topic: z.string().trim().min(2).max(40), title: z.string().trim().min(3).max(120), body: z.string().trim().min(10).max(4000),
  status: z.enum(['draft', 'approved', 'retired']).default('draft'), approvedBy: z.string().trim().max(120).optional(),
});

r.get('/rules', perm('ai.rules'), async (_req, res) => {
  res.json((await many(`SELECT * FROM ai_rules ORDER BY status = 'approved' DESC, topic, title`)).map(presentRule));
});

r.post('/rules', perm('ai.rules'), async (req, res) => {
  const b = parse(ruleSchema, req.body);
  const row = await tx(async (t) => {
    const x = await t.one(`INSERT INTO ai_rules (topic, title, body, status, approved_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [b.topic, b.title, b.body, b.status, b.status === 'approved' ? b.approvedBy || null : null, req.user.userId]);
    await audit(t, { actor: req.user, action: 'ai.rule.create', targetType: 'ai_rule', targetId: x.rule_id, purpose: 'ai_rules', context: { status: b.status } });
    return x;
  });
  clearRulesCache();
  res.status(201).json(presentRule(row));
});

r.put('/rules/:id', perm('ai.rules'), async (req, res) => {
  const b = parse(ruleSchema, req.body);
  const row = await tx(async (t) => {
    const x = await t.one(`UPDATE ai_rules SET topic=$2, title=$3, body=$4, status=$5, approved_by=$6, updated_by=$7, updated_at=now() WHERE rule_id=$1 RETURNING *`,
      [req.params.id, b.topic, b.title, b.body, b.status, b.status === 'approved' ? b.approvedBy || null : null, req.user.userId]);
    if (!x) throw notFound('Rule');
    await audit(t, { actor: req.user, action: 'ai.rule.update', targetType: 'ai_rule', targetId: x.rule_id, purpose: 'ai_rules', context: { status: b.status } });
    return x;
  });
  clearRulesCache();
  res.json(presentRule(row));
});

export default r;
