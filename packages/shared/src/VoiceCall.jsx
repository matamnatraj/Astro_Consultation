import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from './auth.jsx';
import { useRealtimeClient, useRealtimeEvent } from './realtime.js';
import { mmss } from './format.js';
import { Button } from './ui.jsx';
import { useT } from './i18n.jsx';

let iceCache = null;
const loadIce = (api) => (iceCache ||= api.get('/config').then((c) => c.iceServers || []).catch(() => [{ urls: ['stun:stun.l.google.com:19302'] }]));

/**
 * Peer-to-peer voice call between the two participants of a voice consultation (WebRTC).
 * The server only relays signaling (ring/accept/offer/answer/ice/hangup) over the consultation socket;
 * audio flows directly between browsers (or through TURN when configured). Billing follows the
 * consultation timer, not the call, so dropping and redialling costs nothing extra.
 */
export function useVoiceCall(consultationId, { enabled = true } = {}) {
  const { api } = useAuth();
  const rt = useRealtimeClient();
  const [state, setState] = useState('idle'); // idle | calling | incoming | connecting | connected | ended | failed
  const [muted, setMuted] = useState(false);
  const [peerMuted, setPeerMuted] = useState(false);
  const [error, setError] = useState(null);
  const [since, setSince] = useState(null);
  const [now, setNow] = useState(Date.now());
  const pc = useRef(null);
  const local = useRef(null);
  const pendingIce = useRef([]);
  const audioRef = useRef(null);

  const signal = useCallback((s) => rt.send({ type: 'call', consultationId, signal: s }), [rt, consultationId]);

  const cleanup = useCallback(() => {
    pc.current?.close(); pc.current = null;
    local.current?.getTracks().forEach((tr) => tr.stop()); local.current = null;
    pendingIce.current = [];
    setMuted(false); setPeerMuted(false); setSince(null);
  }, []);
  useEffect(() => () => { if (pc.current || local.current) { signal({ kind: 'hangup' }); cleanup(); } }, [cleanup, signal]);
  useEffect(() => { if (state !== 'connected') return undefined; const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, [state]);

  const mic = async () => {
    if (local.current) return local.current;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot make calls. Please use a recent Chrome, Edge, Safari or Firefox.');
    local.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    return local.current;
  };

  const peer = async () => {
    if (pc.current) return pc.current;
    const conn = new RTCPeerConnection({ iceServers: await loadIce(api) });
    pc.current = conn;
    (await mic()).getTracks().forEach((tr) => conn.addTrack(tr, local.current));
    conn.onicecandidate = (e) => { if (e.candidate) signal({ kind: 'ice', candidate: e.candidate.toJSON() }); };
    conn.ontrack = (e) => { if (audioRef.current) { audioRef.current.srcObject = e.streams[0]; audioRef.current.play?.().catch(() => {}); } };
    conn.onconnectionstatechange = () => {
      const s = conn.connectionState;
      if (s === 'connected') { setState('connected'); setSince((x) => x || Date.now()); }
      if (s === 'failed') { setError(new Error('The call could not connect. Check your network and try again.')); setState('failed'); cleanup(); }
      if (s === 'disconnected') setState('connecting');
    };
    return conn;
  };

  const fail = (e) => { setError(e); setState('failed'); cleanup(); signal({ kind: 'hangup' }); };

  const call = async () => {
    setError(null);
    try { await mic(); setState('calling'); signal({ kind: 'ring' }); } catch (e) { fail(e); }
  };
  const accept = async () => {
    setError(null);
    try { await mic(); setState('connecting'); signal({ kind: 'accept' }); } catch (e) { fail(e); }
  };
  const decline = () => { signal({ kind: 'decline' }); setState('idle'); };
  const hangup = () => { signal({ kind: 'hangup' }); cleanup(); setState('ended'); };
  const toggleMute = () => {
    const next = !muted;
    local.current?.getAudioTracks().forEach((tr) => { tr.enabled = !next; });
    setMuted(next); signal({ kind: 'mute', muted: next });
  };

  const flushIce = async () => { for (const c of pendingIce.current.splice(0)) await pc.current?.addIceCandidate(c).catch(() => {}); };

  useRealtimeEvent(async (ev) => {
    if (!enabled || ev.type !== 'call' || ev.consultationId !== consultationId) return;
    const s = ev.signal;
    try {
      if (s.kind === 'ring') { if (!pc.current) setState('incoming'); }
      else if (s.kind === 'accept') {
        // We rang; the other side picked up. We make the offer.
        setState('connecting');
        const conn = await peer();
        const offer = await conn.createOffer();
        await conn.setLocalDescription(offer);
        signal({ kind: 'offer', sdp: offer.sdp });
      } else if (s.kind === 'offer') {
        setState('connecting');
        const conn = await peer();
        await conn.setRemoteDescription({ type: 'offer', sdp: s.sdp });
        await flushIce();
        const answer = await conn.createAnswer();
        await conn.setLocalDescription(answer);
        signal({ kind: 'answer', sdp: answer.sdp });
      } else if (s.kind === 'answer') {
        await pc.current?.setRemoteDescription({ type: 'answer', sdp: s.sdp });
        await flushIce();
      } else if (s.kind === 'ice') {
        if (pc.current?.remoteDescription) await pc.current.addIceCandidate(s.candidate).catch(() => {});
        else pendingIce.current.push(s.candidate);
      } else if (s.kind === 'decline') { cleanup(); setState('declined'); }
      else if (s.kind === 'hangup') { cleanup(); setState((x) => (x === 'idle' ? 'idle' : 'ended')); }
      else if (s.kind === 'mute') setPeerMuted(Boolean(s.muted));
    } catch (e) { fail(e); }
  });

  return { state, muted, peerMuted, error, duration: since ? Math.floor((now - since) / 1000) : 0, call, accept, decline, hangup, toggleMute, audioRef };
}

/** Call controls for a voice consultation. `live` = the consultation is in progress. */
export function CallPanel({ call, live, peerName }) {
  const t = useT();
  const { state } = call;
  const inCall = ['calling', 'connecting', 'connected'].includes(state);
  const label = {
    idle: t('call.ready', { name: peerName }), calling: t('call.calling', { name: peerName }), incoming: t('call.incoming', { name: peerName }),
    connecting: t('call.connecting'), connected: `${t('call.connected')} · ${mmss(call.duration)}`, ended: t('call.ended'), declined: t('call.declined', { name: peerName }), failed: t('call.failed'),
  }[state];
  return (
    <div className={`call-panel call-${state}`} role="region" aria-label={t('call.title')}>
      <audio ref={call.audioRef} autoPlay playsInline />
      <div className="call-status"><span className={`call-dot ${state === 'connected' ? 'on' : ''}`} />{label}{call.peerMuted && state === 'connected' ? ` · ${t('call.peerMuted')}` : ''}</div>
      {call.error && <div className="tiny bad">{call.error.message}</div>}
      <div className="row gap-s">
        {!live && <span className="tiny muted">{t('call.startFirst')}</span>}
        {live && state === 'incoming' && <><Button onClick={call.accept}>{t('call.accept')}</Button><Button variant="ghost" onClick={call.decline}>{t('call.decline')}</Button></>}
        {live && ['idle', 'ended', 'declined', 'failed'].includes(state) && <Button onClick={call.call}>📞 {t('call.start')}</Button>}
        {inCall && <Button variant="ghost" onClick={call.toggleMute} aria-pressed={call.muted}>{call.muted ? t('call.unmute') : t('call.mute')}</Button>}
        {inCall && <Button variant="danger" onClick={call.hangup}>{t('call.hangup')}</Button>}
      </div>
    </div>
  );
}
