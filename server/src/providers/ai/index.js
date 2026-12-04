// Language-model provider for the AI Astrologer, the astrologer co-pilot and chat translation.
//
//   anthropic — Claude through the official SDK. Used when ANTHROPIC_API_KEY is set (or AI_PROVIDER=anthropic).
//   mock      — a built-in demo that answers from the same chart tools with template sentences, so the
//               product works end to end in development and tests without an API key.
//
// The provider only talks; chart facts always come from our own engine through `executeTool`.
import Anthropic from '@anthropic-ai/sdk';
import { AppError } from '../../lib/errors.js';

const env = process.env;
export const AI_MODEL = env.AI_MODEL || 'claude-opus-5-5';
export const AI_FAST_MODEL = env.AI_FAST_MODEL || 'claude-haiku-5-5';
const useAnthropic = env.AI_PROVIDER ? env.AI_PROVIDER === 'anthropic' : Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN);

const MAX_ROUNDS = 6;

// ───────────── Claude ─────────────
let client = null;
const claude = () => (client ||= new Anthropic());

async function anthropicConverse({ system, messages, tools, executeTool, onText, effort = 'low', maxTokens = 4096 }) {
  const convo = [...messages];
  const toolTrace = [];
  let text = '';
  let usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0 };
  let model = AI_MODEL;
  let stopReason = null;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const stream = claude().beta.messages.stream({
      model: AI_MODEL,
      max_tokens: maxTokens,
      // Instructions + approved rules are identical across a session: cache them.
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages: convo,
      tools: tools.map(({ schema: _s, ...t }) => ({ ...t, eager_input_streaming: true })),
      output_config: { effort },
      // On a policy refusal, the API re-runs the turn on a fallback model.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
    stream.on('text', (delta) => { text += delta; onText?.(delta); });
    let msg;
    try {
      msg = await stream.finalMessage();
    } catch (e) {
      if (e instanceof Anthropic.APIError) throw new AppError(503, 'ai_unavailable', 'The AI astrologer is busy right now. Please try again in a moment.');
      throw e;
    }
    model = msg.model;
    stopReason = msg.stop_reason;
    for (const k of Object.keys(usage)) usage[k] += msg.usage?.[k] || 0;
    if (msg.stop_reason === 'refusal') {
      const sorry = '\n\nI can\'t help with that question. You can ask me something else about your chart, or talk to one of our astrologers.';
      text += sorry; onText?.(sorry);
      break;
    }
    const calls = msg.content.filter((b) => b.type === 'tool_use');
    if (msg.stop_reason !== 'tool_use' || !calls.length) break;
    if (msg.stop_reason === 'max_tokens') break;
    convo.push({ role: 'assistant', content: msg.content });
    const results = [];
    for (const call of calls) {
      const def = tools.find((t) => t.name === call.name);
      const parsed = def?.schema ? def.schema.safeParse(call.input) : { success: !!def, data: call.input };
      if (!parsed.success) {
        results.push({ type: 'tool_result', tool_use_id: call.id, is_error: true, content: JSON.stringify({ INVALID_JSON: JSON.stringify(call.input) }) });
        toolTrace.push({ name: call.name, ok: false });
        continue;
      }
      try {
        const out = await executeTool(call.name, parsed.data);
        results.push({ type: 'tool_result', tool_use_id: call.id, content: JSON.stringify(out) });
        toolTrace.push({ name: call.name, input: parsed.data, ok: true });
      } catch (err) {
        results.push({ type: 'tool_result', tool_use_id: call.id, is_error: true, content: err.message });
        toolTrace.push({ name: call.name, ok: false });
      }
    }
    convo.push({ role: 'user', content: results });
  }
  return { text: text.trim(), toolTrace, usage, model, stopReason };
}

async function anthropicComplete({ system, prompt, maxTokens = 1500 }) {
  try {
    const msg = await claude().messages.create({
      model: AI_FAST_MODEL, max_tokens: maxTokens, system, messages: [{ role: 'user', content: prompt }],
      output_config: { effort: 'low' },
    });
    if (msg.stop_reason === 'refusal') return '';
    return msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  } catch (e) {
    if (e instanceof Anthropic.APIError) throw new AppError(503, 'ai_unavailable', 'The AI service is busy right now. Please try again in a moment.');
    throw e;
  }
}

// ───────────── Demo provider (no API key) ─────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TOPICS = [
  ['career', /career|job|work|promotion|business|naukri|नौकरी|करियर|व्यापार|ఉద్యోగ|வேலை|ಉದ್ಯೋಗ|नोकरी|চাকরি|નોકરી/i, 10],
  ['marriage', /marri|wedding|spouse|partner|love|relationship|शादी|विवाह|प्रेम|పెళ్లి|திருமண|ಮದುವೆ|लग्न|বিয়ে|લગ્ન/i, 7],
  ['money', /money|wealth|finance|income|invest|पैसा|धन|డబ్బు|பணம்|ಹಣ|पैसे|টাকা|પૈસા/i, 2],
  ['health', /health|disease|ill|स्वास्थ्य|सेहत|ఆరోగ్య|ஆரோக்கிய|ಆರೋಗ್ಯ|आरोग्य|স্বাস্থ্য|સ્વાસ્થ્ય/i, 6],
  ['education', /study|exam|education|college|पढ़ाई|शिक्षा|చదువు|படிப்பு|ಓದು|अभ्यास|পড়াশোনা|અભ્યાસ/i, 5],
];

async function mockDaily(call) {
  const chart = await call('get_birth_chart');
  const dasha = await call('get_current_dasha');
  const { transits } = await call('get_transits');
  const p = await call('get_panchang', {});
  const moon = transits.find((x) => x.planet === 'Moon');
  const jup = transits.find((x) => x.planet === 'Jupiter');
  const parts = [
    `Today the Moon moves through ${moon.sign}, your ${moon.houseFromMoon}th house from the natal Moon in ${chart.summary.moonSign}, which puts ${moon.theme.toLowerCase()} in focus.`,
    dasha?.antardasha ? `With ${dasha.mahadasha.lord}–${dasha.antardasha.lord} dasha running, steady effort pays better than haste at work.` : '',
    jup ? `Jupiter in your ${jup.houseFromMoon}th house from the Moon supports ${jup.theme.toLowerCase()}; be patient and generous in relationships.` : '',
    `The day's tithi is ${p.tithi.paksha} ${p.tithi.name} with ${p.nakshatra.name} nakshatra.${p.rahuKaal ? ` Avoid starting important work during Rahu Kaal (${p.rahuKaal.label}).` : ''}`,
    'A short walk and a few minutes of quiet prayer or breathing will help you stay balanced.',
  ];
  return `(Demo mode: a template reading until an AI key is configured.)\n${parts.filter(Boolean).join(' ')}`;
}

async function mockConverse({ messages, executeTool, onText, voice, daily }) {
  const last = [...messages].reverse().find((m) => m.role === 'user');
  const q = typeof last?.content === 'string' ? last.content : '';
  const toolTrace = [];
  const call = async (name, input = {}) => { const out = await executeTool(name, input); toolTrace.push({ name, input, ok: true }); return out; };
  if (daily) { const text = await mockDaily(call); return { text, toolTrace, usage: null, model: 'demo', stopReason: 'end_turn' }; }
  const chart = await call('get_birth_chart');
  const dasha = await call('get_current_dasha');
  const topic = TOPICS.find(([, re]) => re.test(q));
  const parts = [];
  parts.push(`Looking at your chart: your Moon is in ${chart.summary.moonSign}, in ${chart.summary.janmaNakshatra} nakshatra${chart.lagnaReliable ? ` and your Lagna is ${chart.summary.lagna}` : ''}.`);
  if (dasha?.mahadasha) parts.push(`You are running ${dasha.mahadasha.lord} mahadasha with ${dasha.antardasha.lord} antardasha until ${dasha.antardasha.end.slice(0, 10)}.`);
  if (topic) {
    const [name, , house] = topic;
    const transits = await call('get_transits');
    const lordInfo = chart.houses?.[house - 1];
    const inHouse = lordInfo?.planets?.length ? `Your ${house}th house holds ${lordInfo.planets.join(', ')}.` : `Your ${house}th house, which governs ${name}, has no planets, so its lord matters most.`;
    parts.push(inHouse);
    const jup = transits.transits.find((t) => t.planet === 'Jupiter');
    if (jup) parts.push(`Jupiter is transiting the ${jup.houseFromMoon}th house from your Moon, which highlights ${jup.theme.toLowerCase()}.`);
    if (name === 'health') parts.push('For any health concern, please also consult a doctor; astrology can only offer general guidance.');
    if (name === 'money') parts.push('Treat this as general guidance, not financial advice.');
  } else {
    const yd = await call('get_yogas_and_doshas');
    const ys = yd.yogas.filter((y) => y.present).map((y) => y.name);
    if (ys.length) parts.push(`Notable yogas in your chart include ${ys.slice(0, 3).join(', ')}.`);
  }
  parts.push(voice ? 'Would you like to go deeper with one of our astrologers?' : 'For a detailed reading, you can talk to one of our verified astrologers.');
  const text = `${voice ? '' : '(Demo mode: answers are template-based until an AI key is configured.)\n\n'}${parts.join(' ')}`;
  for (const chunk of text.split(/(?<=\s)/)) { onText?.(chunk); await sleep(4); }
  return { text, toolTrace, usage: null, model: 'demo', stopReason: 'end_turn' };
}

async function mockComplete({ prompt, task }) {
  if (task === 'translate') {
    const m = prompt.match(/<text>([\s\S]*)<\/text>/);
    return `[demo translation] ${m ? m[1].trim() : prompt}`;
  }
  if (task === 'summary') return 'Customer asked the AI astrologer about their chart; see the transcript for details.';
  return '';
}

export const ai = {
  provider: useAnthropic ? 'anthropic' : 'demo',
  model: useAnthropic ? AI_MODEL : 'demo',
  converse: (args) => (useAnthropic ? anthropicConverse(args) : mockConverse(args)),
  complete: (args) => (useAnthropic ? anthropicComplete(args) : mockComplete(args)),
};
