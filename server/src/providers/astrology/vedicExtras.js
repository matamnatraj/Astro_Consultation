// Vedic extras computed from a chart produced by builtinEngine.calculate():
// D9 (Navamsa), Vimshottari antardashas, yogas, doshas, Sade Sati, Panchang and Muhurat.
//
// The rules are the common textbook definitions. Classical texts differ on details
// (cancellations, orbs, exceptions), so results are labelled "indicative" and should be
// reviewed by the platform's astrologers before they are relied on (DPR §5).
import { SIGNS, NAKSHATRAS, siderealLongitude, sunriseSunset } from './builtinEngine.js';

const norm = (x) => ((x % 360) + 360) % 360;
const KENDRA = [1, 4, 7, 10];
const TRIKONA = [1, 5, 9];
const DUSTHANA = [6, 8, 12];
const SEVEN = ['Sun', 'Moon', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn'];
const EXALT = { Sun: 0, Moon: 1, Mars: 9, Mercury: 5, Jupiter: 3, Venus: 11, Saturn: 6 };
const OWN = { Sun: [4], Moon: [3], Mars: [0, 7], Mercury: [2, 5], Jupiter: [8, 11], Venus: [1, 6], Saturn: [9, 10] };
const SIGN_LORD = ['Mars', 'Venus', 'Mercury', 'Moon', 'Sun', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Saturn', 'Jupiter'];
const DASHA_ORDER = ['Ketu', 'Venus', 'Sun', 'Moon', 'Mars', 'Rahu', 'Jupiter', 'Saturn', 'Mercury'];
const DASHA_YEARS = { Ketu: 7, Venus: 20, Sun: 6, Moon: 10, Mars: 7, Rahu: 18, Jupiter: 16, Saturn: 19, Mercury: 17 };

const byName = (chart) => Object.fromEntries(chart.planets.map((p) => [p.name, p]));
/** House of sign `s` counted from sign `from` (1–12). */
const houseFrom = (from, s) => ((s - from + 12) % 12) + 1;

// ───────────── D9 Navamsa ─────────────
export function navamsaSignIndex(siderealLon) {
  return Math.floor((norm(siderealLon) * 9) / 30) % 12;
}
export function navamsa(chart) {
  const rows = chart.planets.map((p) => ({ name: p.name, sign: SIGNS[navamsaSignIndex(p.longitude)], signIndex: navamsaSignIndex(p.longitude) }));
  const asc = navamsaSignIndex(chart.ascendant.longitude);
  return {
    ascendant: { sign: SIGNS[asc], signIndex: asc, reliable: chart.ascendant.reliable },
    planets: rows.map((r) => ({ ...r, house: houseFrom(asc, r.signIndex), vargottama: r.signIndex === chart.planets.find((p) => p.name === r.name).signIndex })),
  };
}

// ───────────── Vimshottari: current mahadasha + antardasha ─────────────
export function currentDasha(chart, at = new Date()) {
  const t = at.getTime();
  const md = chart.dasha?.mahadashas.find((d) => new Date(d.start) <= t && t < new Date(d.end));
  if (!md) return null;
  const start = new Date(md.start).getTime(); const len = new Date(md.end).getTime() - start;
  let s = start; const i0 = DASHA_ORDER.indexOf(md.lord); const antardashas = [];
  for (let i = 0; i < 9; i++) {
    const lord = DASHA_ORDER[(i0 + i) % 9];
    const e = s + (len * DASHA_YEARS[lord]) / 120;
    antardashas.push({ lord, start: new Date(s).toISOString(), end: new Date(e).toISOString() });
    s = e;
  }
  const ad = antardashas.find((d) => new Date(d.start) <= t && t < new Date(d.end));
  return { mahadasha: md, antardasha: ad, antardashas };
}

// ───────────── Yogas ─────────────
/**
 * Common yogas. Lagna-based ones are skipped when the birth time is not exact.
 * Each: { key, name, category, present, basis }
 */
export function yogas(chart) {
  const P = byName(chart);
  const lagnaOk = chart.ascendant.reliable;
  const L = chart.ascendant.signIndex;
  const moon = P.Moon.signIndex; const sun = P.Sun.signIndex;
  const out = [];
  const add = (key, name, category, present, basis) => out.push({ key, name, category, present: !!present, basis });

  const jupFromMoon = houseFrom(moon, P.Jupiter.signIndex);
  add('gajakesari', 'Gajakesari Yoga', 'wisdom', KENDRA.includes(jupFromMoon), `Jupiter is in house ${jupFromMoon} from the Moon (needs 1, 4, 7 or 10).`);
  add('budhaditya', 'Budhaditya Yoga', 'intellect', P.Sun.signIndex === P.Mercury.signIndex, `Sun in ${P.Sun.sign}, Mercury in ${P.Mercury.sign}.`);
  add('chandra_mangal', 'Chandra–Mangal Yoga', 'wealth', P.Moon.signIndex === P.Mars.signIndex, `Moon in ${P.Moon.sign}, Mars in ${P.Mars.sign}.`);
  add('guru_chandal', 'Guru–Chandal Yoga', 'challenge', P.Jupiter.signIndex === P.Rahu.signIndex, `Jupiter in ${P.Jupiter.sign}, Rahu in ${P.Rahu.sign}.`);

  // Pancha Mahapurusha: Mars/Mercury/Jupiter/Venus/Saturn in own or exaltation sign, in a kendra from Lagna.
  const mahapurusha = { Mars: ['ruchaka', 'Ruchaka Yoga'], Mercury: ['bhadra', 'Bhadra Yoga'], Jupiter: ['hamsa', 'Hamsa Yoga'], Venus: ['malavya', 'Malavya Yoga'], Saturn: ['sasa', 'Sasa Yoga'] };
  for (const [planet, [key, name]] of Object.entries(mahapurusha)) {
    if (!lagnaOk) continue;
    const p = P[planet]; const h = houseFrom(L, p.signIndex);
    const dignity = p.signIndex === EXALT[planet] ? 'exalted' : OWN[planet].includes(p.signIndex) ? 'own sign' : null;
    add(key, name, 'mahapurusha', dignity && KENDRA.includes(h), `${planet} in ${p.sign}${dignity ? ` (${dignity})` : ''}, house ${h} from Lagna.`);
  }

  // Moon-based: Sunapha, Anapha, Durudhara, Kemadruma (planets other than Sun, Rahu, Ketu).
  const others = ['Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn'];
  const in2 = others.filter((n) => houseFrom(moon, P[n].signIndex) === 2);
  const in12 = others.filter((n) => houseFrom(moon, P[n].signIndex) === 12);
  const withMoon = others.filter((n) => P[n].signIndex === moon);
  add('sunapha', 'Sunapha Yoga', 'wealth', in2.length && !in12.length, in2.length ? `${in2.join(', ')} in the 2nd from the Moon.` : 'No planet in the 2nd from the Moon.');
  add('anapha', 'Anapha Yoga', 'character', in12.length && !in2.length, in12.length ? `${in12.join(', ')} in the 12th from the Moon.` : 'No planet in the 12th from the Moon.');
  add('durudhara', 'Durudhara Yoga', 'comfort', in2.length && in12.length, 'Planets on both sides of the Moon.');
  add('kemadruma', 'Kemadruma Yoga', 'challenge', !in2.length && !in12.length && !withMoon.length && !KENDRA.includes(houseFrom(L, moon)),
    'No planet beside or with the Moon (and the Moon not in a kendra from Lagna).');

  // Sun-based: Vesi, Vasi, Ubhayachari (planets other than Moon, Rahu, Ketu).
  const sunOthers = ['Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn'];
  const s2 = sunOthers.filter((n) => houseFrom(sun, P[n].signIndex) === 2);
  const s12 = sunOthers.filter((n) => houseFrom(sun, P[n].signIndex) === 12);
  add('vesi', 'Vesi Yoga', 'character', s2.length && !s12.length, s2.length ? `${s2.join(', ')} in the 2nd from the Sun.` : 'No planet in the 2nd from the Sun.');
  add('vasi', 'Vasi Yoga', 'character', s12.length && !s2.length, s12.length ? `${s12.join(', ')} in the 12th from the Sun.` : 'No planet in the 12th from the Sun.');
  add('ubhayachari', 'Ubhayachari Yoga', 'status', s2.length && s12.length, 'Planets on both sides of the Sun.');

  // Adhi Yoga: benefics in 6, 7, 8 from the Moon.
  const adhi = ['Mercury', 'Venus', 'Jupiter'].filter((n) => [6, 7, 8].includes(houseFrom(moon, P[n].signIndex)));
  add('adhi', 'Adhi Yoga', 'status', adhi.length >= 2, adhi.length ? `${adhi.join(', ')} in houses 6–8 from the Moon.` : 'No benefic in houses 6–8 from the Moon.');
  // Amala: a benefic in the 10th from the Moon.
  const amala = ['Mercury', 'Venus', 'Jupiter'].filter((n) => houseFrom(moon, P[n].signIndex) === 10);
  add('amala', 'Amala Yoga', 'reputation', amala.length, amala.length ? `${amala.join(', ')} in the 10th from the Moon.` : 'No benefic in the 10th from the Moon.');

  if (lagnaOk) {
    const lordOf = (h) => SIGN_LORD[(L + h - 1) % 12];
    const houseOf = (planet) => houseFrom(L, P[planet].signIndex);
    // Raja Yoga: lords of a kendra and a trikona (other than the Lagna lord alone) in the same sign.
    const pairs = [];
    for (const k of [4, 7, 10]) for (const tr of [5, 9]) {
      const a = lordOf(k), b = lordOf(tr);
      if (a !== b && P[a].signIndex === P[b].signIndex) pairs.push(`${a} (lord of ${k}) with ${b} (lord of ${tr})`);
    }
    add('raja', 'Raja Yoga (kendra–trikona lords)', 'status', pairs.length, pairs.length ? `${pairs.join('; ')}.` : 'No kendra lord joins a trikona lord.');
    // Dhana Yoga: lords of 2 or 11 with lords of 5 or 9.
    const dhana = [];
    for (const w of [2, 11]) for (const tr of [5, 9]) {
      const a = lordOf(w), b = lordOf(tr);
      if (a !== b && P[a].signIndex === P[b].signIndex) dhana.push(`${a} (lord of ${w}) with ${b} (lord of ${tr})`);
    }
    add('dhana', 'Dhana Yoga', 'wealth', dhana.length, dhana.length ? `${dhana.join('; ')}.` : 'No wealth-house lord joins a trikona lord.');
    // Viparita Raja Yoga: a lord of 6, 8 or 12 placed in another dusthana.
    const vip = DUSTHANA.filter((h) => { const lord = lordOf(h); return DUSTHANA.includes(houseOf(lord)) && houseOf(lord) !== h; });
    add('viparita_raja', 'Viparita Raja Yoga', 'resilience', vip.length, vip.length ? `Lord of house ${vip.join(', ')} placed in another of houses 6, 8, 12.` : 'No dusthana lord in another dusthana.');
    // Lakshmi Yoga (simplified): 9th lord in own/exaltation in a kendra or trikona, and Lagna lord strong (kendra/trikona).
    const l9 = lordOf(9); const l1 = lordOf(1);
    const l9strong = (P[l9].signIndex === EXALT[l9] || OWN[l9]?.includes(P[l9].signIndex)) && [...KENDRA, ...TRIKONA].includes(houseOf(l9));
    add('lakshmi', 'Lakshmi Yoga', 'wealth', l9strong && [...KENDRA, ...TRIKONA].includes(houseOf(l1)), `9th lord ${l9} in ${P[l9].sign}, Lagna lord ${l1} in house ${houseOf(l1)}.`);
  }
  return out;
}

// ───────────── Doshas ─────────────
const MANGLIK_HOUSES = [1, 2, 4, 7, 8, 12];
export function doshas(chart) {
  const P = byName(chart);
  const lagnaOk = chart.ascendant.reliable;
  const L = chart.ascendant.signIndex;
  const out = [];
  const add = (key, name, present, basis, severity = 'moderate') => out.push({ key, name, present: !!present, basis, severity: present ? severity : null });

  const marsFromMoon = houseFrom(P.Moon.signIndex, P.Mars.signIndex);
  const marsFromLagna = houseFrom(L, P.Mars.signIndex);
  const fromLagna = lagnaOk && MANGLIK_HOUSES.includes(marsFromLagna);
  const fromMoon = MANGLIK_HOUSES.includes(marsFromMoon);
  add('manglik', 'Manglik (Mangal) Dosha', fromLagna || fromMoon,
    `Mars is in house ${lagnaOk ? `${marsFromLagna} from Lagna and ` : ''}${marsFromMoon} from the Moon (dosha houses: 1, 2, 4, 7, 8, 12).`, fromLagna && fromMoon ? 'high' : 'moderate');

  // Kaal Sarpa: all seven planets on one side of the Rahu–Ketu axis.
  const rahu = P.Rahu.longitude;
  const side = SEVEN.map((n) => norm(P[n].longitude - rahu) < 180);
  const ksd = side.every(Boolean) || side.every((x) => !x);
  add('kaal_sarpa', 'Kaal Sarpa Dosha', ksd, ksd ? 'All seven planets lie on one side of the Rahu–Ketu axis.' : 'Planets fall on both sides of the Rahu–Ketu axis.', 'high');

  // Pitra dosha (one common definition): Sun with Rahu or Ketu, or Rahu in the 9th from Lagna.
  const sunNode = P.Sun.signIndex === P.Rahu.signIndex || P.Sun.signIndex === P.Ketu.signIndex;
  const rahu9 = lagnaOk && houseFrom(L, P.Rahu.signIndex) === 9;
  add('pitra', 'Pitra Dosha', sunNode || rahu9, sunNode ? 'The Sun shares a sign with Rahu or Ketu.' : rahu9 ? 'Rahu is in the 9th house.' : 'Sun is clear of the nodes and Rahu is not in the 9th.');

  // Grahan dosha: Sun or Moon in the same sign as Rahu or Ketu.
  const moonNode = P.Moon.signIndex === P.Rahu.signIndex || P.Moon.signIndex === P.Ketu.signIndex;
  add('grahan', 'Grahan Dosha', sunNode || moonNode, sunNode || moonNode ? `${[sunNode && 'Sun', moonNode && 'Moon'].filter(Boolean).join(' and ')} with Rahu or Ketu.` : 'Neither the Sun nor the Moon is with Rahu or Ketu.');

  // Shrapit dosha: Saturn with Rahu.
  const shrapit = P.Saturn.signIndex === P.Rahu.signIndex;
  add('shrapit', 'Shrapit Dosha', shrapit, `Saturn in ${P.Saturn.sign}, Rahu in ${P.Rahu.sign}.`);

  // Kemadruma also counts as a dosha in popular use.
  const km = yogas(chart).find((y) => y.key === 'kemadruma');
  add('kemadruma', 'Kemadruma Dosha', km.present, km.basis, 'mild');
  return out;
}

// ───────────── Sade Sati (Saturn over 12th, 1st, 2nd from natal Moon) ─────────────
function saturnSignAt(date) { return Math.floor(siderealLongitude('Saturn', date) / 30); }

/** Find the next moment (from `from`, stepping by days) when Saturn's sign satisfies `pred`. */
function scanSaturn(from, pred, direction = 1, maxYears = 32) {
  const step = 5 * 86400_000 * direction;
  let t = from.getTime();
  const limit = t + maxYears * 365.25 * 86400_000 * direction;
  let prev = pred(saturnSignAt(new Date(t)));
  for (; direction > 0 ? t < limit : t > limit; t += step) {
    const now = pred(saturnSignAt(new Date(t)));
    if (now && !prev) return new Date(t);
    prev = now;
  }
  return null;
}

export function sadeSati(chart, at = new Date()) {
  const moon = chart.planets.find((p) => p.name === 'Moon').signIndex;
  const phaseOf = (s) => ({ 12: 'rising', 1: 'peak', 2: 'setting' })[houseFrom(moon, s)] || null;
  const inSS = (s) => !!phaseOf(s);
  const satSign = saturnSignAt(at);
  const phase = phaseOf(satSign);
  const dhaiya = { 4: 'Kantaka Shani (4th from the Moon)', 8: 'Ashtama Shani (8th from the Moon)' }[houseFrom(moon, satSign)] || null;
  let start = null; let end = null;
  if (phase) {
    // Walk back to when this Sade Sati began, forward to when it ends.
    const began = scanSaturn(at, (s) => !inSS(s), -1, 8); // last time Saturn was outside, going backwards
    start = began ? new Date(began.getTime()) : null;
    end = scanSaturn(at, (s) => !inSS(s), 1, 8);
  } else {
    start = scanSaturn(at, inSS, 1);
    end = start ? scanSaturn(start, (s) => !inSS(s), 1, 9) : null;
  }
  return {
    active: !!phase,
    phase,
    saturnSign: SIGNS[satSign],
    moonSign: SIGNS[moon],
    smallPanoti: dhaiya,
    start: start?.toISOString().slice(0, 10) ?? null,
    end: end?.toISOString().slice(0, 10) ?? null,
    note: 'Dates are approximate (to within a few days) and ignore brief retrograde re-entries.',
  };
}

// ───────────── Panchang ─────────────
const TITHIS = ['Pratipada', 'Dwitiya', 'Tritiya', 'Chaturthi', 'Panchami', 'Shashthi', 'Saptami', 'Ashtami', 'Navami', 'Dashami', 'Ekadashi', 'Dwadashi', 'Trayodashi', 'Chaturdashi'];
const YOGAS_27 = ['Vishkambha', 'Priti', 'Ayushman', 'Saubhagya', 'Shobhana', 'Atiganda', 'Sukarma', 'Dhriti', 'Shula', 'Ganda', 'Vriddhi', 'Dhruva', 'Vyaghata', 'Harshana', 'Vajra', 'Siddhi', 'Vyatipata', 'Variyana', 'Parigha', 'Shiva', 'Siddha', 'Sadhya', 'Shubha', 'Shukla', 'Brahma', 'Indra', 'Vaidhriti'];
const KARANAS_MOVABLE = ['Bava', 'Balava', 'Kaulava', 'Taitila', 'Garaja', 'Vanija', 'Vishti (Bhadra)'];
const VARAS = ['Sunday (Ravivar)', 'Monday (Somvar)', 'Tuesday (Mangalvar)', 'Wednesday (Budhvar)', 'Thursday (Guruvar)', 'Friday (Shukravar)', 'Saturday (Shanivar)'];
// Rahu Kaal: which eighth of the daytime, by weekday (Sun..Sat).
const RAHU_PART = [8, 2, 7, 5, 6, 4, 3];
const YAMA_PART = [5, 4, 3, 2, 1, 7, 6];
const GULIKA_PART = [7, 6, 5, 4, 3, 2, 1];

function tithiAt(date) {
  const diff = norm(siderealLongitude('Moon', date) - siderealLongitude('Sun', date));
  const n = Math.floor(diff / 12); // 0..29
  const paksha = n < 15 ? 'Shukla' : 'Krishna';
  const idx = n % 15;
  const name = idx === 14 ? (paksha === 'Shukla' ? 'Purnima' : 'Amavasya') : TITHIS[idx];
  return { number: n + 1, name, paksha, progress: Number(((diff % 12) / 12).toFixed(3)) };
}
function karanaAt(date) {
  const diff = norm(siderealLongitude('Moon', date) - siderealLongitude('Sun', date));
  const k = Math.floor(diff / 6); // 0..59
  if (k === 0) return 'Kimstughna';
  if (k >= 57) return ['Shakuni', 'Chatushpada', 'Naga'][k - 57];
  return KARANAS_MOVABLE[(k - 1) % 7];
}

/** Local calendar day in a time zone → the UTC instant of local noon. */
function localNoonUtc(dateStr, tzName) {
  const guess = new Date(`${dateStr}T12:00:00Z`);
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tzName, hour: 'numeric', hourCycle: 'h23', minute: 'numeric' });
  const [h, m] = fmt.format(guess).split(':').map(Number);
  return new Date(guess.getTime() - ((h * 60 + m) - 12 * 60) * 60_000);
}
const localTime = (d, tz) => (d ? d.toLocaleTimeString('en-IN', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: true }) : null);
const span = (a, b, tz) => ({ start: a.toISOString(), end: b.toISOString(), label: `${localTime(a, tz)} – ${localTime(b, tz)}` });

export function panchang({ date, latitude, longitude, tzName }) {
  const noon = localNoonUtc(date, tzName);
  const { sunrise, sunset } = sunriseSunset(noon, latitude, longitude);
  const ref = sunrise || noon; // Panchang elements are taken at sunrise
  const moonLon = siderealLongitude('Moon', ref); const sunLon = siderealLongitude('Sun', ref);
  const nak = Math.floor(moonLon / (360 / 27));
  const yogaIdx = Math.floor(norm(moonLon + sunLon) / (360 / 27));
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const out = {
    date, place: { latitude, longitude, tzName },
    vara: VARAS[weekday], weekday,
    tithi: tithiAt(ref),
    nakshatra: { name: NAKSHATRAS[nak], index: nak, pada: Math.floor((moonLon % (360 / 27)) / (360 / 108)) + 1 },
    yoga: YOGAS_27[yogaIdx],
    karana: karanaAt(ref),
    moonSign: SIGNS[Math.floor(moonLon / 30)],
    sunSign: SIGNS[Math.floor(sunLon / 30)],
    sunrise: sunrise?.toISOString() ?? null, sunset: sunset?.toISOString() ?? null,
    sunriseLocal: localTime(sunrise, tzName), sunsetLocal: localTime(sunset, tzName),
  };
  if (sunrise && sunset) {
    const part = (sunset - sunrise) / 8;
    const seg = (n) => span(new Date(sunrise.getTime() + (n - 1) * part), new Date(sunrise.getTime() + n * part), tzName);
    out.rahuKaal = seg(RAHU_PART[weekday]);
    out.yamaganda = seg(YAMA_PART[weekday]);
    out.gulikaKaal = seg(GULIKA_PART[weekday]);
    const mid = new Date((sunrise.getTime() + sunset.getTime()) / 2);
    out.abhijitMuhurat = weekday === 3 ? null : span(new Date(mid.getTime() - 24 * 60_000), new Date(mid.getTime() + 24 * 60_000), tzName);
  }
  return out;
}

// ───────────── Muhurat (simplified electional rules) ─────────────
const RIKTA = ['Chaturthi', 'Navami', 'Chaturdashi'];
export const MUHURAT_PURPOSES = {
  marriage: { label: 'Marriage', nakshatras: ['Rohini', 'Mrigashira', 'Magha', 'Uttara Phalguni', 'Hasta', 'Swati', 'Anuradha', 'Mula', 'Uttara Ashadha', 'Uttara Bhadrapada', 'Revati'], weekdays: [1, 3, 4, 5] },
  griha_pravesh: { label: 'Griha Pravesh (house warming)', nakshatras: ['Rohini', 'Mrigashira', 'Uttara Phalguni', 'Chitra', 'Anuradha', 'Uttara Ashadha', 'Uttara Bhadrapada', 'Revati'], weekdays: [1, 3, 4, 5] },
  vehicle: { label: 'Vehicle purchase', nakshatras: ['Ashwini', 'Rohini', 'Mrigashira', 'Punarvasu', 'Pushya', 'Hasta', 'Chitra', 'Swati', 'Anuradha', 'Shravana', 'Dhanishta', 'Shatabhisha', 'Revati'], weekdays: [0, 1, 3, 4, 5] },
  business: { label: 'Starting a business', nakshatras: ['Ashwini', 'Rohini', 'Pushya', 'Uttara Phalguni', 'Hasta', 'Chitra', 'Anuradha', 'Uttara Ashadha', 'Uttara Bhadrapada', 'Revati'], weekdays: [3, 4, 5] },
  property: { label: 'Property purchase', nakshatras: ['Mrigashira', 'Punarvasu', 'Pushya', 'Uttara Phalguni', 'Hasta', 'Anuradha', 'Uttara Ashadha', 'Uttara Bhadrapada', 'Revati'], weekdays: [1, 3, 4, 5] },
};

export function muhurat({ purpose, from, days = 30, latitude, longitude, tzName }) {
  const rule = MUHURAT_PURPOSES[purpose];
  const results = [];
  const d0 = new Date(`${from}T00:00:00Z`);
  for (let i = 0; i < days; i++) {
    const date = new Date(d0.getTime() + i * 86400_000).toISOString().slice(0, 10);
    const p = panchang({ date, latitude, longitude, tzName });
    const reasons = []; let ok = true;
    if (rule.nakshatras.includes(p.nakshatra.name)) reasons.push(`${p.nakshatra.name} nakshatra is favourable`); else ok = false;
    if (RIKTA.includes(p.tithi.name) || p.tithi.name === 'Amavasya') { ok = false; reasons.push(`${p.tithi.name} tithi is avoided`); } else reasons.push(`${p.tithi.paksha} ${p.tithi.name}`);
    if (rule.weekdays.includes(p.weekday)) reasons.push(`${p.vara.split(' ')[0]} is a good weekday`); else ok = false;
    if (['Vyatipata', 'Vaidhriti'].includes(p.yoga)) { ok = false; reasons.push(`${p.yoga} yoga is avoided`); }
    if (p.karana.startsWith('Vishti')) { ok = false; reasons.push('Bhadra (Vishti karana) at sunrise'); }
    if (ok) results.push({ date, vara: p.vara, tithi: `${p.tithi.paksha} ${p.tithi.name}`, nakshatra: p.nakshatra.name, yoga: p.yoga, reasons, avoid: p.rahuKaal ? { rahuKaal: p.rahuKaal.label } : null, abhijit: p.abhijitMuhurat?.label ?? null });
  }
  return {
    purpose, label: rule.label, from, days, dates: results,
    note: 'Shortlisted with simplified textbook rules (nakshatra, tithi, weekday, yoga, Bhadra) at sunrise. Confirm the exact time with an astrologer.',
  };
}

/** Everything the AI astrologer and the report need about one chart. */
export function insights(chart, at = new Date()) {
  return {
    navamsa: navamsa(chart),
    dasha: currentDasha(chart, at),
    yogas: yogas(chart),
    doshas: doshas(chart),
    sadeSati: sadeSati(chart, at),
  };
}
