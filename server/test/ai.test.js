// Engine extras and AI Astrologer safety pieces that run without a database or API key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { panchang, sadeSati, navamsaSignIndex } from '../src/providers/astrology/vedicExtras.js';
import { chartForProfile, profileInsights } from '../src/modules/charts/compute.js';
import { isDistress, systemPrompt, toolsFor, introNotice } from '../src/modules/ai/prompt.js';
import { ai } from '../src/providers/ai/index.js';

const BP = { full_name: 'Test Person', birth_date: '1990-08-15', birth_time: '10:30:00', time_accuracy: 'exact', place_name: 'Delhi', latitude: 28.6139, longitude: 77.209, tz_name: 'Asia/Kolkata' };

test('panchang: Diwali 2024 (1 Nov, Delhi) is Amavasya', () => {
  const p = panchang({ date: '2024-11-01', latitude: 28.6139, longitude: 77.209, tzName: 'Asia/Kolkata' });
  assert.match(p.tithi.name, /Amavasya/);
  assert.ok(p.rahuKaal.start && p.rahuKaal.end);
});

test('navamsa: first navamsa of Aries is Aries; first of Taurus is Capricorn', () => {
  assert.equal(navamsaSignIndex(1), 0);
  assert.equal(navamsaSignIndex(31), 9);
});

test('insights include D9, dasha, yogas, doshas and Sade Sati', () => {
  const x = profileInsights(BP);
  assert.equal(x.navamsa.planets.length, 9);
  assert.ok(x.dasha.mahadasha.lord);
  assert.ok(Array.isArray(x.yogas) && Array.isArray(x.doshas));
  assert.equal(typeof sadeSati(chartForProfile(BP), new Date()).active, 'boolean');
});

test('distress detection in several languages; ordinary questions pass', () => {
  for (const s of ['I want to end my life', 'thinking about suicide', 'मैं आत्महत्या करना चाहता हूँ', 'આત્મહત્યા', 'I keep wanting to hurt myself']) assert.ok(isDistress(s), s);
  for (const s of ['When will I get married?', 'Is my career going to die down?', 'Saturn transit effects']) assert.ok(!isDistress(s), s);
});

test('system prompt discloses AI, carries safety rules, approved rules and the voice style', () => {
  const p = systemPrompt({ language: 'gu', mode: 'voice', rules: [{ topic: 'career', title: 'Career reading', body: 'Look at the 10th house.' }] });
  assert.match(p, /You are an AI/);
  assert.match(p, /Tele-MANAS 14416/);
  assert.match(p, /Gujarati/);
  assert.match(p, /voice call/);
  assert.match(p, /Look at the 10th house/);
});

test('tools are scoped to the kundli and validate input', async () => {
  const { tools, execute } = toolsFor(BP);
  assert.deepEqual(tools.map((t) => t.name).sort(), ['find_muhurat', 'get_birth_chart', 'get_current_dasha', 'get_navamsa', 'get_panchang', 'get_transits', 'get_yogas_and_doshas']);
  const chart = await execute('get_birth_chart', {});
  assert.equal(chart.planets.length, 9);
  assert.equal(chart.person.name, 'Test');
  const muhurat = tools.find((t) => t.name === 'find_muhurat');
  assert.equal(muhurat.schema.safeParse({ purpose: 'rocket_launch' }).success, false);
  await assert.rejects(() => execute('read_other_chart', {}));
});

test('demo provider answers from the chart tools', { skip: ai.provider !== 'demo' }, async () => {
  const { execute, tools } = toolsFor(BP);
  let streamed = '';
  const out = await ai.converse({ system: 'x', messages: [{ role: 'user', content: 'How is my career?' }], tools, executeTool: execute, onText: (d) => { streamed += d; } });
  assert.ok(out.toolTrace.some((t) => t.name === 'get_birth_chart'));
  assert.match(out.text, /10th house/);
  assert.equal(streamed.trim(), out.text.trim());
});

test('AI Plus notice states plan minutes in the session language', () => {
  assert.match(introNotice('en', { plan: 10, left: 45 }), /up to 10 min from your plan \(45 min left/);
  assert.match(introNotice('hi', { plan: 10, left: 45 }), /10 मिनट/);
  assert.match(introNotice('xx', { free: 2 }), /2 free question/);
});

test('demo daily reading uses transits, dasha and Panchang', { skip: ai.provider !== 'demo' }, async () => {
  const { execute, tools } = toolsFor(BP);
  const out = await ai.converse({ system: 'x', daily: true, messages: [{ role: 'user', content: 'Today' }], tools, executeTool: execute });
  for (const n of ['get_transits', 'get_current_dasha', 'get_panchang']) assert.ok(out.toolTrace.some((t) => t.name === n), n);
  assert.match(out.text, /tithi/);
});
