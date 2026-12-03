// Fresh calculation for one saved birth profile (used by insights, the PDF report and the AI tools).
import { calculate } from '../../providers/astrology/builtinEngine.js';
import { insights } from '../../providers/astrology/vedicExtras.js';
import { zonedToUtc } from '../../lib/timezone.js';

const dateStr = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

export function chartForProfile(bp) {
  const time = bp.birth_time ? String(bp.birth_time).slice(0, 8).padEnd(8, ':00').slice(0, 8) : '12:00:00';
  const { utc } = zonedToUtc(dateStr(bp.birth_date), time.length === 5 ? `${time}:00` : time, bp.tz_name);
  return calculate({ birthUtc: utc, latitude: Number(bp.latitude), longitude: Number(bp.longitude), timeKnown: bp.time_accuracy === 'exact' },
    { system: 'vedic', ayanamsa: 'lahiri', houseSystem: 'whole_sign' });
}

export function profileInsights(bp, at = new Date()) {
  const chart = chartForProfile(bp);
  return { chart, ...insights(chart, at) };
}

export const presentBirth = (bp) => ({
  birthProfileId: bp.birth_profile_id, fullName: bp.full_name, label: bp.label, birthDate: dateStr(bp.birth_date),
  birthTime: bp.birth_time ? String(bp.birth_time).slice(0, 5) : null, timeAccuracy: bp.time_accuracy, placeName: bp.place_name, tzName: bp.tz_name,
});
