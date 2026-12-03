import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTheme } from './theme.js';
import { useT } from './i18n.js';
import { useAuth } from './auth.js';
import { useRealtimeClient, useRealtimeEvent } from './realtime.js';
import { webrtc, webrtcUnavailableReason } from './webrtc';

let iceCache = null;
const loadIce = (api) => (iceCache ||= api.get('/config').then((c) => c.iceServers || []).catch(() => [{ urls: ['stun:stun.l.google.com:19302'] }]));

/**
 * Peer-to-peer voice call for a voice consultation. Signaling (ring/accept/offer/answer/ice/hangup/mute)
 * is relayed by the server over the consultation socket; audio flows directly between the devices
 * (or via TURN). Billing follows the consultation timer, so redialling after a drop costs nothing extra.
 */
export function useVoiceCall(consultationId, { enabled = true, initialState = 'idle' } = {}) {
  const { api } = useAuth();
  const rt = useRealtimeClient();
  const [state, setState] = useState(initialState); // idle | calling | incoming | connecting | connected | ended | declined | failed
  const [muted, setMuted] = useState(false);
  const [peerMuted, setPeerMuted] = useState(false);
  const [error, setError] = useState(null);
  const [since, setSince] = useState(null);
  const [now, setNow] = useState(Date.now());
  const pc = useRef(null);
  const local = useRef(null);
  const pendingIce = useRef([]);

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
    if (!webrtc) throw new Error(webrtcUnavailableReason);
    if (!local.current) local.current = await webrtc.mediaDevices.getUserMedia({ audio: true, video: false });
    return local.current;
  };
  const peer = async () => {
    if (pc.current) return pc.current;
    const conn = new webrtc.RTCPeerConnection({ iceServers: await loadIce(api) });
    pc.current = conn;
    const stream = await mic();
    stream.getTracks().forEach((tr) => conn.addTrack(tr, stream));
    conn.addEventListener('icecandidate', (e) => { if (e.candidate) signal({ kind: 'ice', candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate }); });
    conn.addEventListener('track', (e) => { if (e.streams?.[0]) webrtc.attachRemote(e.streams[0]); });
    conn.addEventListener('connectionstatechange', () => {
      const s = conn.connectionState;
      if (s === 'connected') { setState('connected'); setSince((x) => x || Date.now()); }
      if (s === 'failed') { setError(new Error('The call could not connect. Check your network and try again.')); setState('failed'); cleanup(); }
      if (s === 'disconnected') setState('connecting');
    });
    return conn;
  };
  const fail = (e) => { setError(e); setState('failed'); cleanup(); signal({ kind: 'hangup' }); };
  const flushIce = async () => { for (const c of pendingIce.current.splice(0)) await pc.current?.addIceCandidate(c).catch(() => {}); };

  const call = async () => { setError(null); try { await mic(); setState('calling'); signal({ kind: 'ring' }); } catch (e) { fail(e); } };
  const accept = async () => { setError(null); try { await mic(); setState('connecting'); signal({ kind: 'accept' }); } catch (e) { fail(e); } };
  const decline = () => { signal({ kind: 'decline' }); setState('idle'); };
  const hangup = () => { signal({ kind: 'hangup' }); cleanup(); setState('ended'); };
  const toggleMute = () => {
    const next = !muted;
    local.current?.getAudioTracks().forEach((tr) => { tr.enabled = !next; });
    setMuted(next); signal({ kind: 'mute', muted: next });
  };

  useRealtimeEvent(async (ev) => {
    if (!enabled || ev.type !== 'call' || ev.consultationId !== consultationId) return;
    const s = ev.signal;
    try {
      if (s.kind === 'ring') { if (!pc.current) setState('incoming'); }
      else if (s.kind === 'accept') {
        setState('connecting');
        const conn = await peer();
        const offer = await conn.createOffer({ offerToReceiveAudio: true });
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

  return { supported: Boolean(webrtc), unsupportedReason: webrtc ? null : webrtcUnavailableReason, state, muted, peerMuted, error, duration: since ? Math.floor((now - since) / 1000) : 0, call, accept, decline, hangup, toggleMute };
}

/** Compact call controls (used in the astrologer's consultation screen). */
export function CallBar({ call, live, peerName }) {
  const c = useTheme();
  const t = useT();
  const { state } = call;
  const inCall = ['calling', 'connecting', 'connected'].includes(state);
  const mm = `${String(Math.floor(call.duration / 60)).padStart(2, '0')}:${String(call.duration % 60).padStart(2, '0')}`;
  const label = {
    idle: t('call.ready', { name: peerName }), calling: t('call.calling', { name: peerName }), incoming: t('call.incoming', { name: peerName }), connecting: t('call.connecting'),
    connected: `${t('call.connected')} · ${mm}`, ended: t('call.ended'), declined: t('call.declined', { name: peerName }), failed: t('call.failed'),
  }[state];
  const Btn = ({ title, onPress, tone }) => (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: tone === 'bad' ? c.bad : tone === 'ghost' ? c.surface : c.primary, borderWidth: tone === 'ghost' ? 1 : 0, borderColor: c.border }}>
      <Text style={{ color: tone === 'ghost' ? c.text : '#fff', fontWeight: '600' }}>{title}</Text>
    </Pressable>
  );
  return (
    <View style={{ padding: 10, gap: 6, borderBottomWidth: 1, borderColor: c.border, backgroundColor: state === 'incoming' ? c.warnSoft : c.surface }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: state === 'connected' ? c.ok : c.muted }} />
        <Text style={{ flex: 1, fontWeight: '600', color: c.text }}>{label}{call.peerMuted && state === 'connected' ? ` · ${t('call.peerMuted')}` : ''}</Text>
        {!call.supported ? null : !live ? null
          : state === 'incoming' ? <><Btn title={t('call.accept')} onPress={call.accept} /><Btn title={t('call.decline')} tone="ghost" onPress={call.decline} /></>
            : inCall ? <><Btn title={call.muted ? t('call.unmute') : t('call.mute')} tone="ghost" onPress={call.toggleMute} /><Btn title={t('call.hangup')} tone="bad" onPress={call.hangup} /></>
              : <Btn title={`📞 ${t('call.start')}`} onPress={call.call} />}
      </View>
      {!call.supported ? <Text style={{ fontSize: 12, color: c.muted }}>{call.unsupportedReason}</Text> : !live ? <Text style={{ fontSize: 12, color: c.muted }}>{t('call.startFirst')}</Text> : null}
      {call.error ? <Text style={{ fontSize: 12, color: c.bad }}>{call.error.message}</Text> : null}
    </View>
  );
}
