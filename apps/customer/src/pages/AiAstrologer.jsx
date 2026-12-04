import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth, useAsync, useT, useI18n, useToast, useRealtimeEvent, Modal, Spinner, ErrorBox, Button, LANGS, rupees, mmss } from '@astro/shared';
import { Icon, useWallet } from '../brand.jsx';

const SPEECH_LANG = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN', ta: 'ta-IN', kn: 'kn-IN', mr: 'mr-IN', bn: 'bn-IN', gu: 'gu-IN' };
const Recognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
const MINUTES = [5, 10, 15, 30];

/** Speak text in the session language with the best available voice. Returns a promise that resolves when done. */
function speak(text, lang) {
  if (!canSpeak || !text) return Promise.resolve();
  return new Promise((resolve) => {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/[*_#>`]/g, ''));
    u.lang = SPEECH_LANG[lang] || 'en-IN';
    const voice = window.speechSynthesis.getVoices().find((v) => v.lang === u.lang) || window.speechSynthesis.getVoices().find((v) => v.lang?.startsWith(u.lang.slice(0, 2)));
    if (voice) u.voice = voice;
    u.rate = 1; u.onend = resolve; u.onerror = resolve;
    window.speechSynthesis.speak(u);
  });
}

export default function AiAstrologer() {
  const { api } = useAuth();
  const t = useT();
  const { lang: appLang } = useI18n();
  const navigate = useNavigate();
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

  if (status.loading || profiles.loading) return <Spinner />;
  if (status.error) return <ErrorBox error={status.error} onRetry={status.reload} />;
  const st = status.data;

  const consent = async () => {
    setBusy('consent');
    try { await api.post('/ai/consent'); await status.reload(); } catch (e) { setErr(e); } finally { setBusy(null); }
  };
  const start = async (free, usePlan = false) => {
    setBusy(usePlan ? 'plan' : free ? 'free' : 'paid'); setErr(null);
    try {
      const s = await api.post('/ai/sessions', { ...setup, free, usePlan });
      setSession(s); refreshWallet(); status.reload();
    } catch (e) {
      if (e.details?.code === 'insufficient_balance') navigate(`/wallet?add=${Math.ceil((e.details.requiredPaise - e.details.balancePaise) / 100)}&back=/ai`);
      else if (e.details?.code === 'ai_session_active') setSession(await api.get(`/ai/sessions/${e.details.sessionId}`));
      else setErr(e);
    } finally { setBusy(null); }
  };

  if (session) {
    return <AiConversation session={session} setSession={setSession} onClose={() => { setSession(null); status.reload(); history.reload(); refreshWallet(); }} show={show} toast={toast} />;
  }

  const rate = st.rates[setup.mode];
  const cost = rate * setup.minutes;
  return (
    <div className="stack av-ai">
      <div className="av-ai-hero">
        <div className="av-ai-badge"><Icon name="bot" size={28} /></div>
        <div><h1>{t('ai.title')}</h1><p className="muted">{t('ai.subtitle')}</p></div>
      </div>
      <ErrorBox error={err} />
      {!st.consented ? (
        <div className="card"><div className="card-body stack-s">
          <h3>{t('ai.beforeTitle')}</h3>
          <ul className="av-ai-points">
            <li>{t('ai.point1')}</li><li>{t('ai.point2')}</li><li>{t('ai.point3')}</li><li>{t('ai.point4')}</li>
          </ul>
          <Button onClick={consent} loading={busy === 'consent'}>{t('ai.understand')}</Button>
        </div></div>
      ) : !profiles.data.length ? (
        <div className="card"><div className="card-body stack-s"><p>{t('ai.needKundli')}</p><Link className="btn btn-primary" to="/kundli">{t('ai.addKundli')}</Link></div></div>
      ) : (
        <div className="card"><div className="card-body stack">
          <label className="field"><span className="field-label">{t('ai.whose')}</span>
            <select value={setup.birthProfileId} onChange={(e) => setSetup({ ...setup, birthProfileId: e.target.value })}>
              {profiles.data.map((p) => <option key={p.birthProfileId} value={p.birthProfileId}>{p.fullName} · {p.birthDate}</option>)}
            </select></label>
          <div className="field"><span className="field-label">{t('ai.how')}</span>
            <div className="av-modes">
              {['chat', 'voice'].map((m) => (
                <button key={m} type="button" className={`av-mode ${setup.mode === m ? 'active' : ''}`} aria-pressed={setup.mode === m} onClick={() => setSetup({ ...setup, mode: m })}>
                  <span className="ico"><Icon name={m === 'chat' ? 'chat' : 'phone'} /></span><strong>{t(m === 'chat' ? 'ai.modeChat' : 'ai.modeVoice')}</strong>
                  <span className="small muted">{rupees(st.rates[m])}/min</span>
                </button>
              ))}
            </div>
            {setup.mode === 'voice' && !Recognition && <span className="field-hint">{t('ai.noMic')}</span>}
          </div>
          <label className="field"><span className="field-label">{t('ai.replyIn')}</span>
            <select value={setup.language} onChange={(e) => setSetup({ ...setup, language: e.target.value })}>
              {LANGS.map((l) => <option key={l.code} value={l.code}>{l.native} · {l.label}</option>)}
            </select></label>
          <PlanCard st={st} balance={balance} birthProfileId={setup.birthProfileId} language={setup.language}
            onStart={() => start(false, true)} starting={busy === 'plan'} onChange={() => { status.reload(); refreshWallet(); }} show={show} />
          {st.freeQuestionsLeft > 0 && (
            <div className="av-ai-free">
              <div><strong>{t('ai.freeLeft', { n: st.freeQuestionsLeft })}</strong><div className="small muted">{t('ai.freeNote')}</div></div>
              <Button onClick={() => start(true)} loading={busy === 'free'}>{t('ai.askFree')}</Button>
            </div>
          )}
          <div className="field"><span className="field-label">{t('ai.paidSession')}</span>
            <div className="chips">{MINUTES.map((m) => <button key={m} type="button" className={`chip ${setup.minutes === m ? 'active' : ''}`} onClick={() => setSetup({ ...setup, minutes: m })}>{t('common.min', { n: m })}</button>)}</div>
            <span className="field-hint">{t('ai.billing', { rate: rupees(rate) })}</span>
          </div>
          <Button variant={st.freeQuestionsLeft > 0 ? 'ghost' : 'primary'} onClick={() => start(false)} loading={busy === 'paid'}>
            {balance !== null && balance < cost ? t('consult.addToWallet', { amt: rupees(cost - balance) }) : t('ai.startPaid', { amt: rupees(cost) })}
          </Button>
          <p className="tiny muted">{st.disclosure}{st.provider === 'demo' ? ` ${t('ai.demo')}` : ''}</p>
        </div></div>
      )}
      {history.data?.filter((h) => h.status === 'ended').length > 0 && (
        <div className="card"><header className="card-head"><h3>{t('ai.past')}</h3></header><div className="card-body list">
          {history.data.filter((h) => h.status === 'ended').slice(0, 8).map((h) => (
            <button key={h.id} type="button" className="list-item link" style={{ width: '100%', textAlign: 'left', color: 'inherit' }} onClick={() => api.get(`/ai/sessions/${h.id}`).then(setSession)}>
              <Icon name={h.mode === 'voice' ? 'phone' : 'chat'} size={18} />
              <div className="grow"><div className="small"><strong>{h.personName}</strong> · {t('ai.questions', { n: h.questions })}</div><div className="tiny muted">{new Date(h.startedAt).toLocaleString()}</div></div>
              <span className="small">{h.onPlan ? t('plan.usedMin', { n: h.planMinutesUsed ?? 0 }) : h.isFree ? t('ai.free') : rupees(h.chargedPaise || 0)}</span>
            </button>
          ))}
        </div></div>
      )}
      {toast}
    </div>
  );
}

const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** AI Plus: subscribe from the wallet, see minutes left, manage renewal, start a session on plan minutes, today's reading. */
function PlanCard({ st, balance, birthProfileId, language, onStart, starting, onChange, show }) {
  const { api } = useAuth();
  const t = useT();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(null);
  const [daily, setDaily] = useState(null);
  const plan = st.plan;
  const offer = st.planOffer;

  useEffect(() => {
    if (!plan || !birthProfileId) { setDaily(null); return undefined; }
    let live = true;
    setDaily({ loading: true });
    api.get(`/ai/plan/daily?birthProfileId=${birthProfileId}&language=${language}`).then((d) => live && setDaily(d)).catch((e) => live && setDaily({ error: e }));
    return () => { live = false; };
  }, [plan?.id, birthProfileId, language]); // eslint-disable-line react-hooks/exhaustive-deps

  const subscribe = async () => {
    if (balance !== null && balance < offer.pricePaise) { navigate(`/wallet?add=${Math.ceil((offer.pricePaise - balance) / 100)}&back=/ai`); return; }
    setBusy('sub');
    try { await api.post('/ai/plan'); setConfirm(false); show(t('plan.subscribed')); onChange(); }
    catch (e) {
      if (e.details?.code === 'insufficient_balance') navigate(`/wallet?add=${Math.ceil((e.details.requiredPaise - e.details.balancePaise) / 100)}&back=/ai`);
      else show(e.message, 'bad');
    } finally { setBusy(null); }
  };
  const renew = async (autoRenew) => {
    setBusy('renew');
    try { await api.put('/ai/plan/auto-renew', { autoRenew }); show(autoRenew ? t('plan.resumed') : t('plan.cancelled', { date: fmtDate(plan.periodEnd) })); onChange(); }
    catch (e) { show(e.message, 'bad'); } finally { setBusy(null); }
  };

  if (!plan) {
    return (
      <div className="av-plan">
        <div className="grow">
          <div className="av-plan-title"><Icon name="star" size={18} /> <strong>{t('plan.name')}</strong> <span className="av-plan-price">{t('plan.price', { amt: rupees(offer.pricePaise) })}</span></div>
          <div className="small">{t('plan.pitch', { min: offer.minutes })}</div>
          <div className="tiny muted">{t('plan.terms', { days: offer.days })}</div>
        </div>
        <Button onClick={() => setConfirm(true)}>{t('plan.get', { amt: rupees(offer.pricePaise) })}</Button>
        <Modal open={confirm} onClose={() => setConfirm(false)} title={t('plan.confirmTitle')}
          footer={<><Button variant="ghost" onClick={() => setConfirm(false)}>{t('core.cancel')}</Button><Button onClick={subscribe} loading={busy === 'sub'}>{balance !== null && balance < offer.pricePaise ? t('consult.addToWallet', { amt: rupees(offer.pricePaise - balance) }) : t('plan.confirm', { amt: rupees(offer.pricePaise) })}</Button></>}>
          <p>{t('plan.pitch', { min: offer.minutes })}</p>
          <p className="small muted">{t('plan.confirmBody', { amt: rupees(offer.pricePaise), days: offer.days })}</p>
          {balance !== null && <p className="small">{t('plan.balance', { amt: rupees(balance) })}</p>}
        </Modal>
      </div>
    );
  }
  return (
    <div className="stack-s">
      <div className="av-plan on">
        <div className="grow">
          <div className="av-plan-title"><Icon name="star" size={18} /> <strong>{t('plan.name')}</strong> <span className="badge tone-ok">{t('plan.activeBadge')}</span></div>
          <div className="small"><strong>{t('plan.left', { n: plan.minutesLeft, total: plan.minutesIncluded })}</strong></div>
          <div className="av-plan-meter" role="progressbar" aria-valuemin={0} aria-valuemax={plan.minutesIncluded} aria-valuenow={plan.minutesLeft}><span style={{ width: `${(100 * plan.minutesLeft) / Math.max(1, plan.minutesIncluded)}%` }} /></div>
          <div className="tiny muted">
            {plan.autoRenew ? t('plan.renews', { date: fmtDate(plan.periodEnd), amt: rupees(plan.pricePaise) }) : t('plan.ends', { date: fmtDate(plan.periodEnd) })}
            {' · '}<button type="button" className="link tiny" onClick={() => renew(!plan.autoRenew)} disabled={busy === 'renew'}>{plan.autoRenew ? t('plan.cancel') : t('plan.resume')}</button>
          </div>
        </div>
        {plan.minutesLeft > 0
          ? <Button onClick={onStart} loading={starting}>{t('plan.startPlan')}</Button>
          : <span className="small muted" style={{ maxWidth: 220 }}>{t('plan.usedUp')}</span>}
      </div>
      <div className="av-daily">
        <div className="row gap-s"><Icon name="sun" size={18} /><strong>{t('plan.daily')}</strong>{daily?.personName && <span className="small muted">{t('plan.dailyFor', { name: daily.personName })}</span>}</div>
        {daily?.loading ? <div className="small muted">{t('ai.thinking')}</div>
          : daily?.error ? <div className="small bad">{daily.error.message}</div>
          : daily?.content ? <p className="av-daily-text">{daily.content}</p> : null}
      </div>
    </div>
  );
}

function AiConversation({ session: s, setSession, onClose, show, toast }) {
  const { api } = useAuth();
  const t = useT();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [draft, setDraft] = useState(null); // streaming answer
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
  const recog = useRef(null);
  const active = s.status === 'active';
  const voice = s.mode === 'voice';

  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  useEffect(() => { listRef.current?.scrollTo(0, listRef.current.scrollHeight); }, [s.messages.length, draft]);
  useEffect(() => () => { recog.current?.abort?.(); if (canSpeak) window.speechSynthesis.cancel(); }, []);

  useRealtimeEvent((ev) => {
    if (ev.sessionId !== s.id) return;
    if (ev.type === 'ai.start') setDraft('');
    if (ev.type === 'ai.delta') setDraft((d) => (d || '') + ev.text);
    if (ev.type === 'ai.ended') api.get(`/ai/sessions/${s.id}`).then(setSession).catch(() => {});
  });

  const remaining = s.expiresAt ? Math.max(0, Math.floor((new Date(s.expiresAt) - now) / 1000)) : 0;
  const elapsedMin = Math.max(1, Math.ceil((now - new Date(s.startedAt)) / 60000));

  const ask = useCallback(async (q) => {
    const content = q.trim();
    if (!content || thinking) return;
    setThinking(true); setText('');
    setSession((x) => ({ ...x, messages: [...x.messages, { id: `tmp-${Date.now()}`, role: 'user', content, createdAt: new Date().toISOString(), basis: [] }] }));
    try {
      const r = await api.post(`/ai/sessions/${s.id}/messages`, { content });
      setSession((x) => ({ ...x, questions: x.questions + 1, messages: [...x.messages.filter((m) => !String(m.id).startsWith('tmp-')), r.user, r.reply] }));
      if (r.freeQuestionsLeft !== undefined && r.freeQuestionsLeft !== null) setFreeLeft(r.freeQuestionsLeft);
      if (r.safety === 'distress') show(t('ai.helpShown'), 'info');
      if (autoSpeak) { setSpeaking(true); await speak(r.reply.content, s.language); setSpeaking(false); }
      if (r.freeQuestionsLeft === 0) setSession(await api.get(`/ai/sessions/${s.id}`));
    } catch (e) {
      setSession((x) => ({ ...x, messages: x.messages.filter((m) => !String(m.id).startsWith('tmp-')) }));
      show(e.message, 'bad');
      if (e.details?.code === 'ai_time_up' || e.details?.code === 'ai_free_used') setSession(await api.get(`/ai/sessions/${s.id}`));
    } finally { setDraft(null); setThinking(false); }
  }, [api, s.id, s.language, thinking, autoSpeak, setSession, show, t]);

  const listen = () => {
    if (!Recognition) { show(t('ai.noMic'), 'info'); return; }
    if (listening) { recog.current?.stop(); return; }
    if (canSpeak) window.speechSynthesis.cancel();
    const r = new Recognition();
    r.lang = SPEECH_LANG[s.language] || 'en-IN'; r.interimResults = true; r.maxAlternatives = 1; r.continuous = false;
    let finalText = '';
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) finalText += e.results[i][0].transcript; else interim += e.results[i][0].transcript; }
      setText(finalText + interim);
    };
    r.onerror = (e) => { setListening(false); if (e.error === 'not-allowed') show(t('ai.micBlocked'), 'bad'); };
    r.onend = () => { setListening(false); if (finalText.trim()) ask(finalText); };
    recog.current = r; setListening(true); r.start();
  };

  const end = async () => {
    setBusy('end');
    try { const x = await api.post(`/ai/sessions/${s.id}/end`); setSession((y) => ({ ...y, ...x, messages: x.messages || y.messages })); } catch (e) { show(e.message, 'bad'); } finally { setBusy(null); }
  };
  const extend = async () => {
    setBusy('extend');
    try { const x = await api.post(`/ai/sessions/${s.id}/extend`, { minutes: 5 }); setSession((y) => ({ ...y, ...x })); show(t('x.extended', { n: 5 })); }
    catch (e) { if (e.details?.code === 'insufficient_balance') navigate('/wallet?back=/ai'); else show(e.message, 'bad'); } finally { setBusy(null); }
  };
  const doHandoff = async () => {
    setBusy('handoff');
    try { const h = await api.post(`/ai/sessions/${s.id}/handoff`); setHandoff(h); setSession((y) => ({ ...y, ...h.session })); } catch (e) { show(e.message, 'bad'); } finally { setBusy(null); }
  };
  const sendReport = async () => {
    try { await api.post(`/ai/messages/${report}/report`, { reason }); setSession((x) => ({ ...x, messages: x.messages.map((m) => (m.id === report ? { ...m, reported: true } : m)) })); show(t('ai.reported')); setReport(null); setReason(''); }
    catch (e) { show(e.message, 'bad'); }
  };

  return (
    <div className="workspace av-ai-room">
      <div className="ws-head av-room-head">
        <button type="button" className="icon-btn" aria-label={t('ai.back')} onClick={onClose}><Icon name="left" /></button>
        <div className="av-ai-badge sm"><Icon name="bot" size={22} /></div>
        <div className="grow" style={{ minWidth: 0 }}>
          <strong className="ellipsis">{t('ai.title')} · {s.personName}</strong>
          <div className="tiny muted">{t('ai.isAi')} · {voice ? t('ai.modeVoice') : t('ai.modeChat')}</div>
        </div>
        {active && <Button variant="ghost" size="sm" onClick={doHandoff} loading={busy === 'handoff'}>{t('ai.handoff')}</Button>}
        {active && <Button variant="danger" size="sm" onClick={end} loading={busy === 'end'}>{t('ai.end')}</Button>}
      </div>
      <div className="av-amountbar">
        {active ? (s.isFree
          ? <span>{t('ai.freeLeft', { n: freeLeft ?? '…' })}</span>
          : <><span>{t('x.left', { t: mmss(remaining) })} <button type="button" className="link small" onClick={extend} disabled={busy === 'extend'}>+5 {t('common.min', { n: '' }).trim()}</button></span><span>{s.onPlan ? t('plan.name') : rupees(Math.min(s.heldPaise, elapsedMin * s.ratePaise))}</span></>)
          : <><span>{t('ai.ended')}</span><span>{s.onPlan ? t('plan.usedMin', { n: s.planMinutesUsed ?? 0 }) : s.isFree ? t('ai.free') : t('x.charged', { amt: rupees(s.chargedPaise || 0) })}</span></>}
      </div>
      <div className="chat" style={{ flex: 1, minHeight: 0 }}>
        <div className="chat-list" ref={listRef}>
          {s.messages.map((m) => (m.role === 'notice'
            ? <div key={m.id} className="msg-system">{m.content}</div>
            : (
              <div key={m.id} className={`msg ${m.role === 'user' ? 'mine' : 'theirs'}`}>
                <div className="bubble">{m.content}</div>
                {m.role === 'assistant' && (
                  <div className="msg-meta row gap-s">
                    {m.basis?.length > 0 && <span title={m.basis.join(', ')}>{t('ai.basedOn')}</span>}
                    {canSpeak && <button type="button" className="link tiny" onClick={() => speak(m.content, s.language)} aria-label={t('ai.listen')}>🔊</button>}
                    {m.reported ? <span className="tiny"> · {t('ai.reported')}</span> : <button type="button" className="link tiny" onClick={() => setReport(m.id)}>{t('ai.report')}</button>}
                  </div>
                )}
              </div>
            )))}
          {draft !== null && <div className="msg theirs"><div className="bubble">{draft || <span className="typing"><span /><span /><span /></span>}</div></div>}
        </div>
        {active && (voice ? (
          <div className="av-voice-bar">
            <button type="button" className={`av-mic ${listening ? 'on' : ''}`} onClick={listen} disabled={thinking} aria-label={listening ? t('ai.stop') : t('ai.tapSpeak')}>
              <Icon name="phone" size={30} />
            </button>
            <div className="small">{listening ? t('ai.listening') : thinking ? t('ai.thinking') : speaking ? t('ai.speaking') : t('ai.tapSpeak')}</div>
            {text && <div className="tiny muted">“{text}”</div>}
            <form className="row gap-s" style={{ width: '100%' }} onSubmit={(e) => { e.preventDefault(); ask(text); }}>
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('ai.orType')} maxLength={1500} style={{ flex: 1 }} aria-label={t('ai.orType')} />
              <Button type="submit" disabled={!text.trim() || thinking}>{t('core.send')}</Button>
            </form>
          </div>
        ) : (
          <form className="composer" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
            {Recognition && <button type="button" className={`av-icon-btn ${listening ? 'on' : ''}`} aria-label={t('ai.tapSpeak')} onClick={listen} style={{ flex: 'none' }}>🎤</button>}
            <textarea rows={1} value={text} placeholder={thinking ? t('ai.thinking') : t('ai.askPh')} disabled={thinking} maxLength={1500}
              onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(text); } }} aria-label={t('ai.askPh')} />
            <Button type="submit" disabled={!text.trim() || thinking}>{t('core.send')}</Button>
          </form>
        ))}
        {active && canSpeak && <label className="translate-toggle" style={{ padding: '4px 14px 10px' }}><input type="checkbox" checked={autoSpeak} onChange={(e) => setAutoSpeak(e.target.checked)} /> {t('ai.readAloud')}</label>}
        {!active && (
          <div className="av-done">
            <strong>{t('ai.ended')}</strong>
            <div className="row gap-s"><Button onClick={onClose}>{t('ai.newSession')}</Button><Link className="btn btn-ghost" to="/astrologers">{t('ai.talkHuman')}</Link></div>
          </div>
        )}
      </div>
      <Modal open={Boolean(report)} onClose={() => setReport(null)} title={t('ai.reportTitle')}
        footer={<Button onClick={sendReport} disabled={!reason.trim()}>{t('ai.reportSend')}</Button>}>
        <p className="small muted">{t('ai.reportNote')}</p>
        <div className="chips">{['ai.r.wrong', 'ai.r.scary', 'ai.r.unsafe', 'ai.r.other'].map((k) => <button key={k} type="button" className={`chip ${reason === t(k) ? 'active' : ''}`} onClick={() => setReason(t(k))}>{t(k)}</button>)}</div>
        <textarea className="mt" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} aria-label={t('ai.reportTitle')} />
      </Modal>
      <Modal open={Boolean(handoff)} onClose={() => setHandoff(null)} title={t('ai.handoffTitle')}
        footer={<Button onClick={() => { try { sessionStorage.setItem('astro.handoffTopic', handoff.summary); } catch { /* storage unavailable */ } navigate('/astrologers'); }}>{t('ai.findAstrologer')}</Button>}>
        <p className="small muted">{t('ai.handoffNote')}</p>
        <blockquote className="av-quote">{handoff?.summary}</blockquote>
      </Modal>
      {toast}
    </div>
  );
}
