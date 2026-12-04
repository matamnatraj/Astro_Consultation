// AI Plus: a monthly plan for the AI Astrologer, paid from the VEDA Wallet.
// Each billing period is one ai_subscriptions row with a minute allowance and a daily personal reading.
// Renewal charges the wallet when the period ends; if the balance is short, the plan lapses (no debt).
import { db, many, one, tx } from '../../lib/db.js';
import { conflict, notFound, AppError } from '../../lib/errors.js';
import { rupees } from '../../lib/money.js';
import { postEntry } from '../wallet/service.js';
import { notify } from '../notifications/service.js';
import { ai } from '../../providers/ai/index.js';
import { toolsFor, LANGUAGE_NAMES } from './prompt.js';

const env = process.env;
export const AI_PLAN = {
  id: 'ai_plus',
  pricePaise: Number(env.AI_PLAN_PRICE_PAISE ?? 19900),
  minutes: Number(env.AI_PLAN_MINUTES ?? 60),
  days: Number(env.AI_PLAN_DAYS ?? 30),
};

export const presentPlan = (p) => p && ({
  id: p.subscription_id, plan: p.plan, pricePaise: p.price_paise, minutesIncluded: p.minutes_included, minutesUsed: p.minutes_used,
  minutesLeft: Math.max(0, p.minutes_included - p.minutes_used), periodStart: p.period_start, periodEnd: p.period_end,
  autoRenew: p.auto_renew, status: p.status,
});

/** The client's current plan period, if any (lock it when changing minutes). */
export async function activePlan(t, clientId, lock = false) {
  return db(t).one(
    `SELECT * FROM ai_subscriptions WHERE client_id = $1 AND status = 'active' AND period_end > now() ${lock ? 'FOR UPDATE' : ''}`, [clientId],
  );
}

async function openPeriod(t, { clientId, userId, renewedFrom = null }) {
  const p = await t.one(
    `INSERT INTO ai_subscriptions (client_id, user_id, plan, price_paise, minutes_included, period_end, renewed_from)
     VALUES ($1,$2,$3,$4,$5, now() + make_interval(days => $6), $7) RETURNING *`,
    [clientId, userId, AI_PLAN.id, AI_PLAN.pricePaise, AI_PLAN.minutes, AI_PLAN.days, renewedFrom],
  );
  await postEntry(t, { userId, type: 'purchase', amountPaise: -AI_PLAN.pricePaise, subscriptionId: p.subscription_id,
    description: `AI Plus monthly plan${renewedFrom ? ' renewal' : ''} — ${AI_PLAN.minutes} AI minutes + daily reading, ${AI_PLAN.days} days` });
  return p;
}

export async function subscribe({ user, clientId }) {
  return tx(async (t) => {
    const consent = await t.one('SELECT ai_consent_at FROM client_profiles WHERE client_id = $1 FOR UPDATE', [clientId]);
    if (!consent?.ai_consent_at) throw new AppError(412, 'ai_consent_required', 'Please accept the AI Astrologer terms first.');
    // A period that ran out but was not yet processed by the renewal job is closed here.
    await t.query(`UPDATE ai_subscriptions SET status = 'expired' WHERE client_id = $1 AND status = 'active' AND period_end <= now()`, [clientId]);
    const cur = await activePlan(t, clientId);
    if (cur) throw conflict('You already have AI Plus.', { code: 'ai_plan_active' });
    const p = await openPeriod(t, { clientId, userId: user.userId });
    await notify(t, user.userId, { type: 'ai.plan', title: 'AI Plus is active', body: `${AI_PLAN.minutes} AI minutes and a daily reading until ${fmtDate(p.period_end)}. ₹${rupees(AI_PLAN.pricePaise)} was paid from your wallet.`, data: { subscriptionId: p.subscription_id }, channels: ['in_app'] });
    return p;
  });
}

export async function setAutoRenew({ clientId, autoRenew }) {
  return tx(async (t) => {
    const p = await activePlan(t, clientId, true);
    if (!p) throw notFound('AI Plus plan');
    return t.one(`UPDATE ai_subscriptions SET auto_renew = $2, cancelled_at = CASE WHEN $2 THEN NULL ELSE now() END WHERE subscription_id = $1 RETURNING *`,
      [p.subscription_id, autoRenew]);
  });
}

const fmtDate = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

/** Scheduler job: close finished periods and renew those set to auto-renew. */
export async function renewDuePlans() {
  const due = await many(`SELECT subscription_id FROM ai_subscriptions WHERE status = 'active' AND period_end <= now()`);
  for (const { subscription_id: id } of due) {
    try {
      await tx(async (t) => {
        const p = await t.one(`SELECT * FROM ai_subscriptions WHERE subscription_id = $1 AND status = 'active' FOR UPDATE`, [id]);
        if (!p) return;
        // Don't close a period under a live plan session; it is settled first by the session expiry job.
        const live = await t.one(`SELECT 1 FROM ai_sessions WHERE subscription_id = $1 AND status = 'active'`, [id]);
        if (live) return;
        await t.query(`UPDATE ai_subscriptions SET status = 'expired' WHERE subscription_id = $1`, [id]);
        if (!p.auto_renew) {
          await notify(t, p.user_id, { type: 'ai.plan', title: 'AI Plus has ended', body: 'Your plan was not renewed. You can subscribe again any time from the AI Astrologer.', data: {}, channels: ['in_app'] });
          return;
        }
        try {
          await t.query('SAVEPOINT renew');
          const n = await openPeriod(t, { clientId: p.client_id, userId: p.user_id, renewedFrom: id });
          await t.query('RELEASE SAVEPOINT renew');
          await notify(t, p.user_id, { type: 'ai.plan', title: 'AI Plus renewed', body: `₹${rupees(n.price_paise)} paid from your wallet. ${n.minutes_included} new AI minutes until ${fmtDate(n.period_end)}.`, data: { subscriptionId: n.subscription_id }, channels: ['in_app', 'push'] });
        } catch (e) {
          if (e.details?.code !== 'insufficient_balance' && e.code !== 'insufficient_balance') throw e;
          await t.query('ROLLBACK TO SAVEPOINT renew');
          await notify(t, p.user_id, { type: 'ai.plan', title: 'AI Plus could not renew', body: `Your wallet didn't have ₹${rupees(AI_PLAN.pricePaise)}. Add money and subscribe again to keep your AI minutes and daily reading.`, data: {}, channels: ['in_app', 'push'] });
        }
      });
    } catch (e) { console.error('ai plan renewal failed', e.message); }
  }
  return due.length;
}

// ───────────── Daily reading ─────────────
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10); // India date

function dailySystem(language) {
  const lang = LANGUAGE_NAMES[language] || 'English';
  return `You are the Astrovedas AI Astrologer, an AI system. Write today's short personal reading for the customer from their Vedic chart.
Call the tools first: get_transits, get_current_dasha and get_panchang (today). Never invent a chart fact.
Write 90 to 130 words in ${lang}${language === 'en' ? '' : ` using the ${lang} script`}: one line on the day's overall tone, then work, relationships and wellbeing, each with its basis in plain words (for example "the Moon transits your 10th house"), then one simple, free suggestion. Mention Rahu Kaal if it matters for planning.
Never predict death, illness, accidents or certain bad outcomes; never sell remedies; no fear. No headings or markdown.`;
}

export async function dailyReading({ clientId, birthProfileId, language }) {
  const plan = await activePlan(null, clientId);
  if (!plan) throw new AppError(402, 'ai_plan_required', 'The daily reading is part of AI Plus.');
  const bp = await one(`SELECT * FROM birth_profiles WHERE birth_profile_id = $1 AND client_id = $2 AND archived_at IS NULL`, [birthProfileId, clientId]);
  if (!bp) throw notFound('Birth profile');
  const date = today();
  const cached = await one(`SELECT * FROM ai_daily_readings WHERE birth_profile_id = $1 AND reading_date = $2 AND language = $3`, [bp.birth_profile_id, date, language]);
  if (cached) return { date, personName: bp.full_name, content: cached.content, basis: cached.tool_trace.filter((x) => x.ok).map((x) => x.name) };
  const { tools, execute } = toolsFor(bp);
  const out = await ai.converse({
    system: dailySystem(language), tools, executeTool: execute, effort: 'low', maxTokens: 1500, daily: true, language,
    messages: [{ role: 'user', content: `Today's reading for ${date}, please.` }],
  });
  const content = out.text || '';
  if (!content) throw new AppError(503, 'ai_unavailable', 'Today\'s reading is not ready yet. Please try again in a moment.');
  await one(`INSERT INTO ai_daily_readings (birth_profile_id, reading_date, language, content, tool_trace) VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT DO NOTHING RETURNING 1`, [bp.birth_profile_id, date, language, content, JSON.stringify(out.toolTrace || [])]);
  return { date, personName: bp.full_name, content, basis: (out.toolTrace || []).filter((x) => x.ok).map((x) => x.name) };
}
