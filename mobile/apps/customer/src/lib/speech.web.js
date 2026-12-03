// Voice for the AI Astrologer in the browser (Expo web): Web Speech API.
import * as Speech from 'expo-speech';

export const SPEECH_LANG = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN', ta: 'ta-IN', kn: 'kn-IN', mr: 'mr-IN', bn: 'bn-IN', gu: 'gu-IN' };
const Recognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
export const canListen = Boolean(Recognition);
export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

export function speak(text, lang) {
  if (!canSpeak) return Promise.resolve();
  return new Promise((resolve) => {
    Speech.stop();
    Speech.speak(String(text).replace(/[*_#>`]/g, ''), { language: SPEECH_LANG[lang] || 'en-IN', onDone: resolve, onStopped: resolve, onError: resolve });
  });
}
export const stopSpeaking = () => { if (canSpeak) Speech.stop(); };

export async function listen({ lang, onText, onEnd, onError }) {
  if (!Recognition) { onError?.(new Error('unavailable')); return () => {}; }
  const r = new Recognition();
  r.lang = SPEECH_LANG[lang] || 'en-IN'; r.interimResults = true; r.continuous = false;
  let finalText = '';
  r.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) finalText += e.results[i][0].transcript; else interim += e.results[i][0].transcript; }
    onText?.(finalText + interim, !interim);
  };
  r.onerror = (e) => onError?.(new Error(e.error));
  r.onend = () => onEnd?.(finalText);
  r.start();
  return () => r.stop();
}
