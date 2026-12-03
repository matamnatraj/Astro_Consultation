// Downloadable kundli report (PDF). Built from computed chart data only — no free-text predictions.
import PDFDocument from 'pdfkit';
import { SIGNS } from '../../providers/astrology/builtinEngine.js';

const SAFFRON = '#E8711A';
const BROWN = '#2A170C';
const MUTED = '#6B5E54';
const fmt = (iso) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/** North Indian (diamond) chart: houses fixed, signs rotate with the Lagna. */
function northChart(doc, x, y, size, chart, title) {
  const s = size; const h = s / 2;
  doc.save().lineWidth(1).strokeColor(BROWN);
  doc.rect(x, y, s, s).stroke();
  doc.moveTo(x, y).lineTo(x + s, y + s).stroke();
  doc.moveTo(x + s, y).lineTo(x, y + s).stroke();
  doc.moveTo(x + h, y).lineTo(x + s, y + h).lineTo(x + h, y + s).lineTo(x, y + h).closePath().stroke();
  doc.restore();
  // Centre point of each house (1 = top diamond, counter-clockwise).
  const c = [[h, h * 0.5], [h * 0.5, h * 0.22], [h * 0.22, h * 0.5], [h * 0.5, h], [h * 0.22, h * 1.5], [h * 0.5, h * 1.78],
    [h, h * 1.5], [h * 1.5, h * 1.78], [h * 1.78, h * 1.5], [h * 1.5, h], [h * 1.78, h * 0.5], [h * 1.5, h * 0.22]];
  const asc = chart.ascendantSignIndex;
  for (let i = 0; i < 12; i++) {
    const [cx, cy] = c[i];
    const sign = (asc + i) % 12;
    doc.fontSize(7).fillColor(MUTED).text(String(sign + 1), x + cx - 10, y + cy - 14, { width: 20, align: 'center' });
    const names = chart.planets.filter((p) => p.signIndex === sign).map((p) => p.abbr).join(' ');
    if (names) doc.fontSize(8).fillColor(BROWN).text(names, x + cx - 24, y + cy - 3, { width: 48, align: 'center' });
  }
  doc.fontSize(9).fillColor(BROWN).text(title, x, y + s + 6, { width: s, align: 'center' });
}

const ABBR = { Sun: 'Su', Moon: 'Mo', Mars: 'Ma', Mercury: 'Me', Jupiter: 'Ju', Venus: 'Ve', Saturn: 'Sa', Rahu: 'Ra', Ketu: 'Ke' };

function table(doc, x, y, widths, rows, { header = true } = {}) {
  let cy = y;
  rows.forEach((row, ri) => {
    let cx = x;
    const bold = header && ri === 0;
    if (bold) doc.save().rect(x, cy - 2, widths.reduce((a, b) => a + b, 0), 14).fill('#FDE7D6').restore();
    row.forEach((cell, ci) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5).fillColor(BROWN).text(String(cell ?? ''), cx + 3, cy, { width: widths[ci] - 6, lineBreak: false, ellipsis: true });
      cx += widths[ci];
    });
    cy += 14;
  });
  return cy;
}

/** Returns a Buffer with the PDF. */
export function kundliReportPdf({ person, chart, extras, generatedAt = new Date() }) {
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Kundli report — ${person.fullName}`, Author: 'Astrovedas' } });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const W = doc.page.width - 80;

  // Header
  doc.rect(0, 0, doc.page.width, 70).fill(BROWN);
  doc.fillColor('#F9B233').font('Helvetica-Bold').fontSize(20).text('ASTROVEDAS', 40, 22);
  doc.fillColor('#FFFFFF').font('Helvetica').fontSize(10).text('Kundli report', 40, 46);
  doc.fillColor('#FFFFFF').fontSize(9).text(`Generated ${fmt(generatedAt.toISOString())}`, 40, 46, { width: W, align: 'right' });

  let y = 90;
  doc.fillColor(BROWN).font('Helvetica-Bold').fontSize(16).text(person.fullName, 40, y);
  y += 22;
  doc.font('Helvetica').fontSize(10).fillColor(MUTED)
    .text(`Born ${fmt(person.birthDate)}${person.birthTime ? `, ${person.birthTime}` : ' (time unknown)'} · ${person.placeName} · ${person.tzName}`, 40, y);
  y += 16;
  const s = chart.summary;
  doc.fillColor(BROWN).text(`Lagna: ${chart.ascendant.reliable ? s.lagna : `${s.lagna} (uncertain)`}    Moon sign: ${s.moonSign}    Sun sign: ${s.sunSign}    Nakshatra: ${s.janmaNakshatra}`, 40, y);
  y += 22;

  // Charts: D1 and D9
  const d1 = { ascendantSignIndex: chart.ascendant.signIndex, planets: chart.planets.map((p) => ({ signIndex: p.signIndex, abbr: ABBR[p.name] })) };
  const d9 = { ascendantSignIndex: extras.navamsa.ascendant.signIndex, planets: extras.navamsa.planets.map((p) => ({ signIndex: p.signIndex, abbr: ABBR[p.name] })) };
  northChart(doc, 60, y, 200, d1, 'Rashi chart (D1)');
  northChart(doc, 330, y, 200, d9, 'Navamsa chart (D9)');
  y += 228;

  // Planets
  doc.font('Helvetica-Bold').fontSize(12).fillColor(SAFFRON).text('Planetary positions', 40, y); y += 18;
  const rows = [['Planet', 'Sign', 'Degree', 'Nakshatra', 'Pada', 'House', 'D9 sign', 'Retro']];
  for (const p of chart.planets) {
    const n9 = extras.navamsa.planets.find((q) => q.name === p.name);
    rows.push([p.name, p.sign, p.dms, p.nakshatra, p.pada, p.house, `${n9.sign}${n9.vargottama ? ' (V)' : ''}`, p.retrograde && !['Rahu', 'Ketu'].includes(p.name) ? 'R' : '']);
  }
  y = table(doc, 40, y, [62, 70, 62, 92, 36, 40, 92, 36], rows) + 10;

  // Dasha
  doc.font('Helvetica-Bold').fontSize(12).fillColor(SAFFRON).text('Vimshottari dasha', 40, y); y += 18;
  const cd = extras.dasha;
  doc.font('Helvetica').fontSize(9.5).fillColor(BROWN)
    .text(cd ? `Running now: ${cd.mahadasha.lord} mahadasha (${fmt(cd.mahadasha.start)} – ${fmt(cd.mahadasha.end)}), ${cd.antardasha.lord} antardasha (${fmt(cd.antardasha.start)} – ${fmt(cd.antardasha.end)}).` : 'Dasha not available.', 40, y, { width: W });
  y += 16;
  const drows = [['Mahadasha', 'From', 'To', 'Years']].concat((chart.dasha?.mahadashas || []).map((d) => [d.lord, fmt(d.start), fmt(d.end), d.years]));
  y = table(doc, 40, y, [100, 110, 110, 60], drows) + 10;

  // Page 2: yogas, doshas, Sade Sati
  doc.addPage(); y = 40;
  doc.font('Helvetica-Bold').fontSize(12).fillColor(SAFFRON).text('Yogas present', 40, y); y += 18;
  const present = extras.yogas.filter((g) => g.present);
  if (!present.length) { doc.font('Helvetica').fontSize(9.5).fillColor(BROWN).text('None of the yogas we check for are present.', 40, y); y += 16; }
  for (const g of present) {
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(BROWN).text(g.name, 40, y, { continued: true }).font('Helvetica').fillColor(MUTED).text(` — ${g.basis}`, { width: W });
    y = doc.y + 4;
  }
  y += 8;
  doc.font('Helvetica-Bold').fontSize(12).fillColor(SAFFRON).text('Doshas', 40, y); y += 18;
  for (const d of extras.doshas) {
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(d.present ? '#B42318' : '#16A34A').text(`${d.name}: ${d.present ? 'present' : 'not present'}`, 40, y, { continued: true })
      .font('Helvetica').fillColor(MUTED).text(` — ${d.basis}`, { width: W });
    y = doc.y + 4;
  }
  y += 8;
  const ss = extras.sadeSati;
  doc.font('Helvetica-Bold').fontSize(12).fillColor(SAFFRON).text('Sade Sati', 40, y); y += 18;
  doc.font('Helvetica').fontSize(9.5).fillColor(BROWN).text(ss.active
    ? `Active now (${ss.phase} phase): Saturn in ${ss.saturnSign} over a ${ss.moonSign} Moon, about ${ss.start} to ${ss.end}.`
    : `Not active. Saturn is in ${ss.saturnSign}; the next Sade Sati for a ${ss.moonSign} Moon starts around ${ss.start ?? 'a date beyond 30 years'}${ss.end ? ` and ends around ${ss.end}` : ''}.${ss.smallPanoti ? ` ${ss.smallPanoti} is running now.` : ''}`, 40, y, { width: W });
  y = doc.y + 18;

  doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(
    `Calculated by the Astrovedas chart engine: sidereal zodiac, Lahiri ayanamsa, whole-sign houses. Yogas and doshas use common textbook rules; classical texts differ on exceptions, so discuss them with an astrologer. ${chart.ascendant.reliable ? '' : 'The birth time is not exact, so the Lagna, houses and Lagna-based yogas may be wrong. '}This report is for guidance and entertainment and is not medical, legal or financial advice. Signs: ${SIGNS.map((n, i) => `${i + 1} ${n}`).join(', ')}.`,
    40, y, { width: W },
  );
  doc.end();
  return done;
}
