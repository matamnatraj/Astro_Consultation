import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useAuth, useAsync, useRealtimeEvent, useToast, Loading, ErrorBox, Sheet, mmss, rupees } from '@astro/mobile-core';
import { astrovedas as c } from '../lib/theme.js';
import { useWallet, setHandoffTopic } from '../lib/stores.js';
import { Txt, GradientButton, ChipToggle } from '../components/brand.js';
import { BackButton } from '../components/Header.js';
import { useT, useI18n, LANGS } from '../lib/i18n.js';
import { speak, stopSpeaking, listen, canListen, canSpeak } from '../lib/speech';

const MINUTES = [5, 10, 15, 30];
const Badge = ({ size = 52 }) => (
  <LinearGradient colors={[c.primary, c.gold]} style={{ width: size, height: size, borderRadius: size * 0.3, alignItems: 'center', justifyContent: 'center' }}>
    <MCI name="robot-happy-outline" size={size * 0.55} color="#fff" />
  </LinearGradient>
);

export default function AiAstrologer() {
  const { api } = useAuth();
  const t = useT();
  const { lang: appLang } = useI18n();
  const [balance, refreshWallet] = useWallet();
  const status = useAsync(() => api.get('/ai/status'), []);
  const profiles = useAsync(() => api.get('/clients/me/birth-profiles'), []);
  const history = useAsync(() => api.get('/ai/sessions'), []);
  const [session, setSession] = useState(null);
  const [setup, setSetup] = useState({ birthProfileId: '', mode: 'chat', minutes: 10, language: appLang });
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const [toast, show] = useToast();

  useEffect(() => { if (status.data?.activeSession && !session) api.get(`/ai/sessions/${status.data.activeSession.id}`).then(setSession).catch(setErr); }, [status.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (profiles.data?.length && !setup.birthProfileId) setSetup((s) => ({ ...s, birthProfileId: profiles.data[0].birthProfileId })); }, [profiles.data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (status.loading || profiles.loading) return <Loading />;
  if (status.error) return <SafeAreaView style={{ flex: 1, padding: 16, backgroundColor: c.bg }}><ErrorBox error={status.error} onRetry={status.reload} /></SafeAreaView>;
  if (session) return <Conversation session={session} setSession={setSession} onClose={() => { setSession(null); status.reload(); history.reload(); refreshWallet(); }} show={show} toast={toast} />;

  const st = status.data;
  const consent = async () => { setBusy('consent'); try { await api.post('/ai/consent'); await status.reload(); } catch (e) { setErr(e); } finally { setBusy(null); } };
  const start = async (free) => {
    setBusy(free ? 'free' : 'paid'); setErr(null);
    try { setSession(await api.post('/ai/sessions', { ...setup, free })); refreshWallet(); status.reload(); }
    catch (e) {
      if (e.details?.code === 'insufficient_balance') router.push(`/wallet?add=${Math.ceil((e.details.requiredPaise - e.details.balancePaise) / 100)}`);
      else if (e.details?.code === 'ai_session_active') setSession(await api.get(`/ai/sessions/${e.details.sessionId}`));
      else setErr(e);
    } finally { setBusy(null); }
  };
  const rate = st.rates[setup.mode];
  const cost = rate * setup.minutes;
  const card = { backgroundColor: c.surface, borderRadius: 20, padding: 16, gap: 12, ...c.shadow };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <BackButton fallback="/" />
          <Badge />
          <View style={{ flex: 1 }}><Txt w="b" size={22}>{t('ai.title')}</Txt><Txt size={13} color={c.text2}>{t('ai.subtitle')}</Txt></View>
        </View>
        <ErrorBox error={err} />
        {!st.consented ? (
          <View style={card}>
            <Txt w="s" size={17}>{t('ai.beforeTitle')}</Txt>
            {['ai.point1', 'ai.point2', 'ai.point3', 'ai.point4'].map((k) => <View key={k} style={{ flexDirection: 'row', gap: 8 }}><Txt color={c.primary}>•</Txt><Txt size={14} style={{ flex: 1 }}>{t(k)}</Txt></View>)}
            <GradientButton title={t('ai.understand')} onPress={consent} loading={busy === 'consent'} />
          </View>
        ) : !profiles.data.length ? (
          <View style={card}><Txt>{t('ai.needKundli')}</Txt><GradientButton title={t('ai.addKundli')} onPress={() => router.push('/birth-profile/new')} /></View>
        ) : (
          <View style={card}>
            <Txt w="s">{t('ai.whose')}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{profiles.data.map((p) => <ChipToggle key={p.birthProfileId} label={p.fullName} active={setup.birthProfileId === p.birthProfileId} onPress={() => setSetup({ ...setup, birthProfileId: p.birthProfileId })} />)}</View>
            <Txt w="s">{t('ai.how')}</Txt>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {['chat', 'voice'].map((m) => (
                <Pressable key={m} onPress={() => setSetup({ ...setup, mode: m })} accessibilityRole="radio" accessibilityState={{ checked: setup.mode === m }}
                  style={{ flex: 1, borderRadius: 18, borderWidth: 2, borderColor: setup.mode === m ? c.primary : c.border, backgroundColor: setup.mode === m ? '#FFF8F1' : c.surface, padding: 14, gap: 4 }}>
                  <MCI name={m === 'chat' ? 'message-text-outline' : 'microphone-outline'} size={24} color={c.primary} />
                  <Txt w="s">{t(m === 'chat' ? 'ai.modeChat' : 'ai.modeVoice')}</Txt>
                  <Txt size={12.5} color={c.text2}>{rupees(st.rates[m])}/min</Txt>
                </Pressable>
              ))}
            </View>
            {setup.mode === 'voice' && !canListen ? <Txt size={12} color={c.text2}>{t('ai.noMicApp')}</Txt> : null}
            <Txt w="s">{t('ai.replyIn')}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{LANGS.map((l) => <ChipToggle key={l.code} label={l.native} active={setup.language === l.code} onPress={() => setSetup({ ...setup, language: l.code })} />)}</View>
            {st.freeQuestionsLeft > 0 ? (
              <View style={{ backgroundColor: c.accentSoft, borderRadius: 16, padding: 14, gap: 8 }}>
                <Txt w="s">{t('ai.freeLeft', { n: st.freeQuestionsLeft })}</Txt><Txt size={12.5} color={c.text2}>{t('ai.freeNote')}</Txt>
                <GradientButton size="sm" title={t('ai.askFree')} onPress={() => start(true)} loading={busy === 'free'} trailing="" />
              </View>
            ) : null}
            <Txt w="s">{t('ai.paidSession')}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{MINUTES.map((m) => <ChipToggle key={m} label={t('common.minutes', { n: m })} active={setup.minutes === m} onPress={() => setSetup({ ...setup, minutes: m })} />)}</View>
            <Txt size={12.5} color={c.text2}>{t('ai.billing', { rate: rupees(rate) })}</Txt>
            <GradientButton title={balance !== null && balance < cost ? t('consult.addToWallet', { amt: rupees(cost - balance) }) : t('ai.startPaid', { amt: rupees(cost) })} onPress={() => start(false)} loading={busy === 'paid'} trailing="" />
            <Txt size={11.5} color={c.muted}>{st.disclosure}{st.provider === 'demo' ? ` ${t('ai.demo')}` : ''}</Txt>
          </View>
        )}
        {history.data?.some((h) => h.status === 'ended') ? (
          <View style={card}>
            <Txt w="s" size={16}>{t('ai.past')}</Txt>
            {history.data.filter((h) => h.status === 'ended').slice(0, 8).map((h) => (
              <Pressable key={h.id} onPress={() => api.get(`/ai/sessions/${h.id}`).then(setSession)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }} accessibilityRole="button">
                <MCI name={h.mode === 'voice' ? 'microphone-outline' : 'message-text-outline'} size={20} color={c.primary} />
                <View style={{ flex: 1 }}><Txt w="m" size={14}>{h.personName} · {t('ai.questions', { n: h.questions })}</Txt><Txt size={12} color={c.muted}>{new Date(h.startedAt).toLocaleString()}</Txt></View>
                <Txt size={13}>{h.isFree ? t('ai.free') : rupees(h.chargedPaise || 0)}</Txt>
              </Pressable>
            ))}
          </View>
        ) : null}
      </ScrollView>
      {toast}
    </SafeAreaView>
  );
}

function Conversation({ session: s, setSession, onClose, show, toast }) {
  const { api } = useAuth();
  const t = useT();
  const [text, setText] = useState('');
  const [draft, setDraft] = useState(null);
  const [thinking, setThinking] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(s.mode === 'voice');
  const [report, setReport] = useState(null);
  const [reason, setReason] = useState('');
  const [handoff, setHandoff] = useState(null);
  const [busy, setBusy] = useState(null);
  const [freeLeft, setFreeLeft] = useState(s.freeQuestionsLeft);
  const [now, setNow] = useState(Date.now());
  const listRef = useRef();
  const stopRef = useRef(null);
  const active = s.status === 'active';
  const voice = s.mode === 'voice';

  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  useEffect(() => () => { stopRef.current?.(); stopSpeaking(); }, []);
  useRealtimeEvent((ev) => {
    if (ev.sessionId !== s.id) return;
    if (ev.type === 'ai.start') setDraft('');
    if (ev.type === 'ai.delta') setDraft((d) => (d || '') + ev.text);
    if (ev.type === 'ai.ended') api.get(`/ai/sessions/${s.id}`).then(setSession).catch(() => {});
  });

  const remaining = s.expiresAt ? Math.max(0, Math.floor((new Date(s.expiresAt) - now) / 1000)) : 0;
  const elapsedMin = Math.max(1, Math.ceil((now - new Date(s.startedAt)) / 60000));

  const ask = useCallback(async (q) => {
    const content = String(q || '').trim();
    if (!content || thinking) return;
    setThinking(true); setText('');
    setSession((x) => ({ ...x, messages: [...x.messages, { id: `tmp-${Date.now()}`, role: 'user', content, basis: [] }] }));
    try {
      const r = await api.post(`/ai/sessions/${s.id}/messages`, { content });
      setSession((x) => ({ ...x, questions: x.questions + 1, messages: [...x.messages.filter((m) => !String(m.id).startsWith('tmp-')), r.user, r.reply] }));
      if (r.freeQuestionsLeft !== undefined && r.freeQuestionsLeft !== null) setFreeLeft(r.freeQuestionsLeft);
      if (r.safety === 'distress') show(t('ai.helpShown'), 'info');
      if (autoSpeak && canSpeak) { setSpeaking(true); await speak(r.reply.content, s.language); setSpeaking(false); }
      if (r.freeQuestionsLeft === 0) setSession(await api.get(`/ai/sessions/${s.id}`));
    } catch (e) {
      setSession((x) => ({ ...x, messages: x.messages.filter((m) => !String(m.id).startsWith('tmp-')) }));
      show(e.message, 'bad');
      if (e.details?.code === 'ai_time_up' || e.details?.code === 'ai_free_used') setSession(await api.get(`/ai/sessions/${s.id}`));
    } finally { setDraft(null); setThinking(false); }
  }, [api, s.id, s.language, thinking, autoSpeak, setSession, show, t]);

  const mic = async () => {
    if (!canListen) { show(t('ai.noMicApp'), 'info'); return; }
    if (listening) { stopRef.current?.(); return; }
    stopSpeaking();
    setListening(true);
    stopRef.current = await listen({
      lang: s.language,
      onText: (tr) => setText(tr),
      onEnd: (finalText) => { setListening(false); if (finalText.trim()) ask(finalText); },
      onError: (e) => { setListening(false); if (e.message === 'not-allowed') show(t('ai.micBlocked'), 'bad'); },
    });
  };
  const end = async () => { setBusy('end'); try { setSession(await api.post(`/ai/sessions/${s.id}/end`)); } catch (e) { show(e.message, 'bad'); } finally { setBusy(null); } };
  const extend = async () => {
    setBusy('extend');
    try { const x = await api.post(`/ai/sessions/${s.id}/extend`, { minutes: 5 }); setSession((y) => ({ ...y, ...x })); show(t('ai.extended')); }
    catch (e) { if (e.details?.code === 'insufficient_balance') router.push('/wallet'); else show(e.message, 'bad'); } finally { setBusy(null); }
  };
  const doHandoff = async () => {
    setBusy('handoff');
    try { const h = await api.post(`/ai/sessions/${s.id}/handoff`); setHandoff(h); setSession((y) => ({ ...y, ...h.session })); } catch (e) { show(e.message, 'bad'); } finally { setBusy(null); }
  };
  const sendReport = async () => {
    try { await api.post(`/ai/messages/${report}/report`, { reason }); setSession((x) => ({ ...x, messages: x.messages.map((m) => (m.id === report ? { ...m, reported: true } : m)) })); show(t('ai.reported')); setReport(null); setReason(''); }
    catch (e) { show(e.message, 'bad'); }
  };
  const items = draft !== null ? [...s.messages, { id: 'draft', role: 'assistant', content: draft || '…', draft: true }] : s.messages;

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, paddingVertical: 8, borderBottomWidth: 1, borderColor: c.border }}>
        <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('ai.back')} style={{ padding: 6 }}><Ionicons name="chevron-back" size={24} color={c.text} /></Pressable>
        <Badge size={40} />
        <View style={{ flex: 1 }}><Txt w="s" size={15.5} numberOfLines={1}>{t('ai.title')} · {s.personName}</Txt><Txt size={12} color={c.muted}>{t('ai.isAi')} · {voice ? t('ai.modeVoice') : t('ai.modeChat')}</Txt></View>
        {active ? <Pressable onPress={doHandoff} disabled={busy === 'handoff'} accessibilityRole="button" style={{ padding: 6 }}><MCI name="account-voice" size={24} color={c.primary} accessibilityLabel={t('ai.handoff')} /></Pressable> : null}
        {active ? <Pressable onPress={end} disabled={busy === 'end'} accessibilityRole="button" accessibilityLabel={t('ai.end')} style={{ backgroundColor: c.bad, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 }}><Txt w="s" size={13} color="#fff">{t('ai.end')}</Txt></Pressable> : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 9, backgroundColor: '#FFF8F1', borderBottomWidth: 1, borderColor: '#F0D9C4' }}>
        {active ? (s.isFree ? <Txt w="m">{t('ai.freeLeft', { n: freeLeft ?? '…' })}</Txt> : (
          <>
            <Txt w="m">{t('ai.left', { t: mmss(remaining) })} <Txt w="s" color={c.primary} onPress={extend}>  +5 min</Txt></Txt>
            <Txt w="b">{rupees(Math.min(s.heldPaise, elapsedMin * s.ratePaise))}</Txt>
          </>
        )) : <><Txt w="m">{t('ai.ended')}</Txt><Txt w="b">{s.isFree ? t('ai.free') : rupees(s.chargedPaise || 0)}</Txt></>}
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList ref={listRef} data={items} keyExtractor={(m) => String(m.id)} contentContainerStyle={{ padding: 14, gap: 12 }}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
          renderItem={({ item: m }) => (m.role === 'notice'
            ? <View style={{ alignSelf: 'center', backgroundColor: c.accentSoft, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, maxWidth: '92%' }}><Txt size={12} color={c.text2} style={{ textAlign: 'center' }}>{m.content}</Txt></View>
            : (
              <View style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '88%', gap: 4 }}>
                <View style={{ backgroundColor: m.role === 'user' ? c.bubbleMine : '#FFF4E8', borderRadius: 20, borderBottomRightRadius: m.role === 'user' ? 6 : 20, borderBottomLeftRadius: m.role === 'user' ? 20 : 6, paddingHorizontal: 15, paddingVertical: 11 }}>
                  <Txt size={15} color={m.role === 'user' ? '#fff' : c.text} style={{ lineHeight: 22 }}>{m.content}</Txt>
                </View>
                {m.role === 'assistant' && !m.draft ? (
                  <View style={{ flexDirection: 'row', gap: 14, paddingHorizontal: 4, alignItems: 'center' }}>
                    {m.basis?.length ? <Txt size={11.5} color={c.muted}>{t('ai.basedOn')}</Txt> : null}
                    {canSpeak ? <Pressable onPress={() => speak(m.content, s.language)} hitSlop={8} accessibilityLabel={t('ai.listen')}><Ionicons name="volume-high-outline" size={17} color={c.primary} /></Pressable> : null}
                    {m.reported ? <Txt size={11.5} color={c.muted}>{t('ai.reported')}</Txt> : <Txt size={11.5} color={c.primary} onPress={() => setReport(m.id)}>{t('ai.report')}</Txt>}
                  </View>
                ) : null}
              </View>
            ))}
          ListFooterComponent={!active ? (
            <View style={{ backgroundColor: c.surface, borderRadius: 20, padding: 16, gap: 10, alignItems: 'center', marginTop: 10, ...c.shadow }}>
              <Txt w="s" size={16}>{t('ai.ended')}</Txt>
              <GradientButton size="sm" title={t('ai.newSession')} onPress={onClose} trailing="" />
              <Txt w="m" color={c.primary} onPress={() => router.push('/astrologers')}>{t('ai.talkHuman')}</Txt>
            </View>
          ) : null} />
        {active ? (
          <View style={{ padding: 12, gap: 8, borderTopWidth: 1, borderColor: c.border, backgroundColor: c.surface }}>
            {voice ? (
              <View style={{ alignItems: 'center', gap: 6 }}>
                <Pressable onPress={mic} disabled={thinking} accessibilityRole="button" accessibilityLabel={listening ? t('ai.stop') : t('ai.tapSpeak')}>
                  <LinearGradient colors={listening ? [c.bad, c.primary] : [c.primary, c.gold]} style={{ width: 74, height: 74, borderRadius: 37, alignItems: 'center', justifyContent: 'center', opacity: thinking ? 0.5 : 1 }}>
                    <MCI name={listening ? 'stop' : 'microphone'} size={34} color="#fff" />
                  </LinearGradient>
                </Pressable>
                <Txt size={13} color={c.text2}>{listening ? t('ai.listening') : thinking ? t('ai.thinking') : speaking ? t('ai.speaking') : canListen ? t('ai.tapSpeak') : t('ai.useKeyboardMic')}</Txt>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {!voice && canListen ? <Pressable onPress={mic} accessibilityRole="button" accessibilityLabel={t('ai.tapSpeak')} hitSlop={6}><MCI name={listening ? 'microphone' : 'microphone-outline'} size={26} color={listening ? c.bad : c.text2} /></Pressable> : null}
              <View style={{ flex: 1, backgroundColor: '#F4ECE4', borderRadius: 24, paddingHorizontal: 14, minHeight: 46, justifyContent: 'center' }}>
                <TextInput value={text} onChangeText={setText} editable={!thinking} multiline maxLength={1500} placeholder={thinking ? t('ai.thinking') : voice ? t('ai.orType') : t('ai.askPh')} placeholderTextColor={c.muted}
                  onSubmitEditing={Platform.OS === 'web' ? () => ask(text) : undefined} accessibilityLabel={t('ai.askPh')} style={{ fontSize: 15, color: c.text, maxHeight: 100, paddingVertical: 10 }} />
              </View>
              <Pressable onPress={() => ask(text)} disabled={!text.trim() || thinking} accessibilityRole="button" accessibilityLabel={t('ai.send')}
                style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', opacity: !text.trim() || thinking ? 0.5 : 1 }}>
                <Ionicons name="send" size={20} color="#fff" style={{ marginLeft: 3 }} />
              </Pressable>
            </View>
            {canSpeak ? <Pressable onPress={() => setAutoSpeak(!autoSpeak)} accessibilityRole="switch" accessibilityState={{ checked: autoSpeak }} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <MCI name={autoSpeak ? 'checkbox-marked' : 'checkbox-blank-outline'} size={20} color={c.primary} /><Txt size={13}>{t('ai.readAloud')}</Txt>
            </Pressable> : null}
          </View>
        ) : null}
      </KeyboardAvoidingView>
      <Sheet visible={Boolean(report)} onClose={() => setReport(null)} title={t('ai.reportTitle')}
        footer={<GradientButton title={t('ai.reportSend')} onPress={sendReport} disabled={!reason.trim()} trailing="" />}>
        <Txt size={13} color={c.text2}>{t('ai.reportNote')}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{['ai.r.wrong', 'ai.r.scary', 'ai.r.unsafe', 'ai.r.other'].map((k) => <ChipToggle key={k} label={t(k)} active={reason === t(k)} onPress={() => setReason(t(k))} />)}</View>
        <TextInput value={reason} onChangeText={setReason} multiline maxLength={500} accessibilityLabel={t('ai.reportTitle')} style={{ minHeight: 70, borderWidth: 1, borderColor: c.border, borderRadius: 12, padding: 10, fontSize: 15, color: c.text }} />
      </Sheet>
      <Sheet visible={Boolean(handoff)} onClose={() => setHandoff(null)} title={t('ai.handoffTitle')}
        footer={<GradientButton title={t('ai.findAstrologer')} onPress={() => { setHandoffTopic(handoff.summary); setHandoff(null); router.push('/astrologers'); }} trailing="" />}>
        <Txt size={13} color={c.text2}>{t('ai.handoffNote')}</Txt>
        <View style={{ borderLeftWidth: 4, borderColor: c.primary, backgroundColor: c.accentSoft, borderRadius: 8, padding: 12 }}><Txt size={14}>{handoff?.summary}</Txt></View>
      </Sheet>
      {toast}
    </SafeAreaView>
  );
}
