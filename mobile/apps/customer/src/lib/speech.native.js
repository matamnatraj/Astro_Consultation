// Voice for the AI Astrologer on phones.
//  - Speaking answers: expo-speech (works in Expo Go and full builds).
//  - Listening: expo-speech-recognition, which needs a development or store build. In Expo Go
//    it is missing, so the screen falls back to the keyboard's own dictation (mic key).
import * as Speech from 'expo-speech';

let Rec = null;
try {
  // eslint-disable-next-line global-require
  const mod = require('expo-speech-recognition');
  Rec = mod?.ExpoSpeechRecognitionModule || null;
} catch {
  Rec = null;
}

export const SPEECH_LANG = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN', ta: 'ta-IN', kn: 'kn-IN', mr: 'mr-IN', bn: 'bn-IN', gu: 'gu-IN' };
export const canListen = Boolean(Rec);
export const canSpeak = true;

export function speak(text, lang) {
  return new Promise((resolve) => {
    Speech.stop();
    Speech.speak(String(text).replace(/[*_#>`]/g, ''), { language: SPEECH_LANG[lang] || 'en-IN', onDone: resolve, onStopped: resolve, onError: resolve });
  });
}
export const stopSpeaking = () => Speech.stop();

/** Start listening; calls onText(partialOrFinal, isFinal) and onEnd(finalText). Returns a stop function. */
export async function listen({ lang, onText, onEnd, onError }) {
  if (!Rec) { onError?.(new Error('unavailable')); return () => {}; }
  const perm = await Rec.requestPermissionsAsync();
  if (!perm.granted) { onError?.(new Error('not-allowed')); return () => {}; }
  let finalText = '';
  const subs = [
    Rec.addListener('result', (e) => {
      const tr = e.results?.[0]?.transcript || '';
      if (e.isFinal) finalText = tr;
      onText?.(tr, e.isFinal);
    }),
    Rec.addListener('error', (e) => onError?.(new Error(e.error || 'error'))),
    Rec.addListener('end', () => { subs.forEach((s) => s.remove()); onEnd?.(finalText); }),
  ];
  Rec.start({ lang: SPEECH_LANG[lang] || 'en-IN', interimResults: true, continuous: false });
  return () => Rec.stop();
}
