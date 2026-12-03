import { Router } from 'express';
import { ENABLED_MODES } from '../bookings/routes.js';
import { WELCOME_FREE_MINUTES } from '../wallet/service.js';
import { AI_FREE_QUESTIONS, AI_RATES } from '../ai/service.js';
import { LANGUAGES } from '../../lib/languages.js';
import { ai } from '../../providers/ai/index.js';

// STUN for NAT discovery; set TURN_URL/TURN_USERNAME/TURN_CREDENTIAL in production so calls work behind strict NATs.
export function iceServers() {
  const list = [{ urls: (process.env.STUN_URLS || 'stun:stun.l.google.com:19302').split(',') }];
  if (process.env.TURN_URL) list.push({ urls: process.env.TURN_URL.split(','), username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL });
  return list;
}

// Public app configuration for the mobile and web clients.
const r = Router();
r.get('/', (_req, res) => {
  res.json({
    brand: process.env.BRAND_NAME || 'Astrovedas',
    walletName: process.env.WALLET_NAME || 'VEDA Wallet',
    enabledModes: ENABLED_MODES,
    welcomeFreeMinutes: WELCOME_FREE_MINUTES,
    reviewTags: REVIEW_TAGS,
    languages: LANGUAGES,
    ai: { freeQuestions: AI_FREE_QUESTIONS, rates: AI_RATES, provider: ai.provider, modes: ['chat', 'voice'] },
    iceServers: iceServers(),
  });
});
export const REVIEW_TAGS = ['Knowledgeable', 'Helpful', 'Polite', 'Accurate', 'Friendly', 'Professional', 'Patient', 'Clear guidance'];
export default r;
