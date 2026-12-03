// Panchang and Muhurat for any date and place (computed, not editorial content).
import { Router } from 'express';
import { authenticate } from '../../lib/auth.js';
import { parse, z } from '../../lib/validate.js';
import { badRequest } from '../../lib/errors.js';
import { isValidTimeZone } from '../../lib/timezone.js';
import { panchang, muhurat, MUHURAT_PURPOSES } from '../../providers/astrology/vedicExtras.js';

const r = Router();
r.use(authenticate);

const place = {
  latitude: z.coerce.number().min(-66).max(66),
  longitude: z.coerce.number().min(-180).max(180),
  tz: z.string().default('Asia/Kolkata'),
};
const today = () => new Date().toISOString().slice(0, 10);

r.get('/panchang', async (req, res) => {
  const q = parse(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(today()), ...place }), req.query);
  if (!isValidTimeZone(q.tz)) throw badRequest('Unknown time zone');
  res.json(panchang({ date: q.date, latitude: q.latitude, longitude: q.longitude, tzName: q.tz }));
});

r.get('/muhurat/purposes', (_req, res) => {
  res.json(Object.entries(MUHURAT_PURPOSES).map(([key, v]) => ({ key, label: v.label })));
});

r.get('/muhurat', async (req, res) => {
  const q = parse(z.object({
    purpose: z.enum(Object.keys(MUHURAT_PURPOSES)), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(today()),
    days: z.coerce.number().int().min(1).max(60).default(30), ...place,
  }), req.query);
  if (!isValidTimeZone(q.tz)) throw badRequest('Unknown time zone');
  res.json(muhurat({ purpose: q.purpose, from: q.from, days: q.days, latitude: q.latitude, longitude: q.longitude, tzName: q.tz }));
});

export default r;
