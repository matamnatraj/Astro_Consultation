import { useEffect, useRef } from 'react';
import { Animated, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons, MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useAuth, useConsultation, useVoiceCall, Loading, mmss, rupees } from '@astro/mobile-core';
import { useT } from '../../lib/i18n.js';
import { astrovedas as c } from '../../lib/theme.js';
import { useWallet, callScreen } from '../../lib/stores.js';
import { Txt, AstroAvatar } from '../../components/brand.js';
import { goBack } from '../../components/Header.js';

/**
 * Audio-call screen (Figma). Audio is a peer-to-peer WebRTC call with the astrologer, signalled over
 * the consultation socket. Session state, timer and billing come from the consultation record, so a
 * dropped call can be redialled without extra charges. Needs the full app build (not Expo Go) on phones.
 */
function Wave({ active }) {
  const bars = useRef([0, 1, 2, 3, 4, 5, 6, 7].map(() => new Animated.Value(0.4))).current;
  useEffect(() => {
    if (!active) return undefined;
    const loops = bars.map((v, i) => Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 300 + i * 60, useNativeDriver: false }),
      Animated.timing(v, { toValue: 0.3, duration: 300 + i * 60, useNativeDriver: false }),
    ])));
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [active, bars]);
  const colors = ['#F59E2B', '#E8711A', '#2563EB', '#E8711A', '#fff', '#2563EB', '#E8711A', '#F59E2B'];
  return <View style={{ flexDirection: 'row', gap: 4, height: 30, alignItems: 'center' }}>{bars.map((v, i) => <Animated.View key={i} style={{ width: 4, borderRadius: 2, backgroundColor: colors[i], height: v.interpolate({ inputRange: [0, 1], outputRange: [6, 30] }) }} />)}</View>;
}

const RoundButton = ({ icon, label, active, onPress }) => (
  <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} disabled={!onPress} accessibilityState={{ selected: active, disabled: !onPress }} style={{ alignItems: 'center', gap: 8, opacity: onPress ? 1 : 0.45 }}>
    <View style={{ width: 68, height: 68, borderRadius: 34, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.7)', backgroundColor: active ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={28} color="#fff" />
    </View>
    <Txt size={14} color="rgba(255,255,255,0.9)">{label}</Txt>
  </Pressable>
);

export default function CallScreen() {
  const { id, incoming } = useLocalSearchParams();
  const { api } = useAuth();
  const t = useT();
  const s = useConsultation(id);
  const [balance, refreshWallet] = useWallet();
  const k = s.consultation;
  const call = useVoiceCall(id, { enabled: true, initialState: incoming ? 'incoming' : 'idle' });
  const live = k?.status === 'in_progress';
  const started = useRef(false);
  useEffect(() => { callScreen.open = true; return () => { callScreen.open = false; }; }, []);
  // Dial automatically when the customer opens the call screen during a live voice session.
  useEffect(() => {
    if (!started.current && live && call.supported && !incoming && call.state === 'idle') { started.current = true; call.call(); }
  }, [live, call.supported, call.state]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!k) return <Loading />;
  const hangup = () => { call.hangup(); goBack(`/consultation/${id}`); };
  const endSession = async () => { call.hangup(); if (live) { s.setConsultation(await api.post(`/consultations/${id}/end`)); refreshWallet(); } goBack(`/consultation/${id}`); };
  const label = !call.supported ? call.unsupportedReason
    : !live ? (k.status === 'completed' ? t('call.ended') : t('call.startFirst'))
      : { idle: t('call.ready', { name: k.astrologer.name }), calling: t('call.calling', { name: k.astrologer.name }), incoming: t('call.incoming', { name: k.astrologer.name }), connecting: t('call.connecting'),
        connected: t('call.connected'), ended: t('call.ended'), declined: t('call.declined', { name: k.astrologer.name }), failed: call.error?.message || t('call.failed') }[call.state];
  const inCall = ['calling', 'connecting', 'connected'].includes(call.state);
  return (
    <LinearGradient colors={['#FFF7F0', '#FBC9A0', '#F28C3A']} locations={[0, 0.45, 1]} style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1, alignItems: 'center', paddingHorizontal: 24 }}>
        <View style={{ alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8 }}>
          <Pressable onPress={hangup} hitSlop={12} accessibilityLabel={t('call.backToChat')}><Ionicons name="chevron-down" size={28} color={c.text} /></Pressable>
          <Pressable onPress={endSession} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('call.endSession')}><Txt w="m" size={13} color={c.bad}>{t('call.endSession')}</Txt></Pressable>
        </View>
        <View style={{ marginTop: 30, padding: 10, borderRadius: 200, backgroundColor: 'rgba(255,255,255,0.4)' }}><AstroAvatar name={k.astrologer.name} size={160} /></View>
        <Txt w="s" size={28} color="#fff" style={{ marginTop: 20, textShadowColor: 'rgba(0,0,0,0.12)', textShadowRadius: 6 }}>{k.astrologer.name}</Txt>
        <Txt size={15} color="rgba(255,255,255,0.95)" style={{ textAlign: 'center' }}>{label}{call.peerMuted && call.state === 'connected' ? ` · ${t('call.peerMuted')}` : ''}</Txt>
        <Txt w="b" size={40} color="#fff" style={{ marginTop: 12, letterSpacing: 4, fontVariant: ['tabular-nums'] }}>{mmss(s.timer?.elapsed || 0)}</Txt>
        <Wave active={call.state === 'connected' && !call.muted} />
        <View style={{ alignSelf: 'stretch', marginTop: 24, backgroundColor: 'rgba(80,45,25,0.78)', borderRadius: 22, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: 'rgba(249,178,51,0.25)', borderWidth: 1, borderColor: c.gold, alignItems: 'center', justifyContent: 'center' }}><MCI name="wallet" size={24} color={c.gold} /></View>
          <View style={{ flex: 1 }}><Txt size={12} color="rgba(255,255,255,0.75)" style={{ letterSpacing: 1 }}>{t('call.wallet')}</Txt><Txt w="s" size={20} color="#fff">{rupees(balance ?? 0)}</Txt></View>
          <View style={{ alignItems: 'flex-end' }}><Txt size={12} color="rgba(255,255,255,0.75)" style={{ letterSpacing: 1 }}>{t('call.rate')}</Txt><Txt w="s" size={20} color="#fff">{rupees(k.ratePaise)}<Txt size={13} color="#fff">/min</Txt></Txt></View>
        </View>
        {call.state === 'incoming' && live && call.supported ? (
          <View style={{ flexDirection: 'row', gap: 60, marginTop: 30 }}>
            <RoundButton icon="close" label={t('call.decline')} onPress={() => { call.decline(); goBack(`/consultation/${id}`); }} />
            <RoundButton icon="call" label={t('call.accept')} active onPress={call.accept} />
          </View>
        ) : (
          <View style={{ flexDirection: 'row', gap: 70, marginTop: 30 }}>
            <RoundButton icon={call.muted ? 'mic-off' : 'mic'} label={call.muted ? t('call.unmute') : t('call.mute')} active={call.muted} onPress={inCall ? call.toggleMute : undefined} />
            <RoundButton icon="call" label={t('call.redial')} onPress={live && call.supported && !inCall ? call.call : undefined} />
          </View>
        )}
        <Pressable onPress={hangup} accessibilityRole="button" accessibilityLabel={t('call.hangup')} style={{ marginTop: 30, width: 82, height: 82, borderRadius: 41, backgroundColor: '#E53935', alignItems: 'center', justifyContent: 'center', ...c.shadow, shadowColor: '#E53935', shadowOpacity: 0.4 }}>
          <MCI name="phone-hangup" size={36} color="#fff" />
        </Pressable>
        <Txt size={12} color="rgba(255,255,255,0.9)" style={{ marginTop: 10, textAlign: 'center' }}>{t('call.billingNote')}</Txt>
      </SafeAreaView>
    </LinearGradient>
  );
}
