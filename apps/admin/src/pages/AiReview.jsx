import { useState } from 'react';
import { useT, useAuth, useAsync, Card, Button, Badge, Spinner, ErrorBox, Modal, Field, Stat, fmtDateTime, rupees, useToast } from '@astro/shared';

const FILTERS = ['to_review', 'reported', 'flagged', 'all'];

/** Safety review of AI Astrologer conversations: flagged (distress), reported answers, or everything. */
export function AiReview() {
  const t = useT();
  const { api } = useAuth();
  const [filter, setFilter] = useState('to_review');
  const summary = useAsync(() => api.get('/admin/ai/summary'), []);
  const list = useAsync(() => api.get(`/admin/ai/sessions?filter=${filter}`), [filter]);
  const [open, setOpen] = useState(null);
  const k = summary.data;
  return (
    <div className="stack">
      <div className="page-head"><div><h1>{t('ai.reviewTitle')}</h1><p>{t('ai.reviewSub')}</p></div></div>
      {k && (
        <div className="grid-stats">
          <Stat label={t('ai.k.sessions')} value={k.sessions_24h} />
          <Stat label={t('ai.k.active')} value={k.active} />
          <Stat label={t('ai.k.toReview')} value={k.to_review} tone={k.to_review ? 'warn' : undefined} />
          <Stat label={t('ai.k.reported')} value={k.reported_answers} />
          <Stat label={t('ai.k.revenue')} value={rupees(k.revenue_30d)} />
          <Stat label={t('ai.k.subscribers')} value={k.plan_subscribers} />
          <Stat label={t('ai.k.planRevenue')} value={rupees(k.plan_revenue_30d)} />
        </div>
      )}
      <div className="chips">{FILTERS.map((f) => <button key={f} type="button" className={`chip ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>{t(`ai.f.${f}`)}</button>)}</div>
      <Card pad={false}>{list.loading ? <Spinner /> : list.error ? <ErrorBox error={list.error} /> : !list.data.length ? <p className="muted pad-l center">{t('ai.none')}</p> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>{t('ai.c.started')}</th><th>{t('ai.c.customer')}</th><th>{t('ai.c.mode')}</th><th>{t('ai.c.questions')}</th><th>{t('ai.c.charged')}</th><th>{t('ai.c.flag')}</th><th>{t('ai.c.review')}</th><th /></tr></thead>
          <tbody>{list.data.map((s) => (
            <tr key={s.id}>
              <td className="small">{fmtDateTime(s.startedAt)}</td>
              <td>{s.personName} <span className="tiny muted">{s.customerPhone}</span></td>
              <td>{s.mode}{s.isFree ? ` · ${t('ai.free')}` : ''} · {s.language}</td>
              <td>{s.questions}</td>
              <td>{s.isFree ? '—' : rupees(s.chargedPaise || 0)}</td>
              <td>{s.flagged ? <Badge tone="bad">{s.flagReason}</Badge> : ''}{s.reportedCount ? <Badge tone="warn">{t('ai.reportedN', { n: s.reportedCount })}</Badge> : ''}</td>
              <td>{s.reviewedAt ? <Badge tone="ok">{t('ai.reviewed')}</Badge> : s.flagged ? <Badge tone="warn">{t('ai.pending')}</Badge> : ''}</td>
              <td><Button size="sm" variant="ghost" onClick={() => setOpen(s.id)}>{t('ai.open')}</Button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}</Card>
      {open && <Transcript id={open} onClose={() => setOpen(null)} onReviewed={() => { list.reload(); summary.reload(); }} />}
    </div>
  );
}

function Transcript({ id, onClose, onReviewed }) {
  const t = useT();
  const { api, can } = useAuth();
  const x = useAsync(() => api.get(`/admin/ai/sessions/${id}`), [id]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const review = async () => {
    setBusy(true);
    try { await api.post(`/admin/ai/sessions/${id}/review`, { note: note || undefined }); onReviewed(); onClose(); } finally { setBusy(false); }
  };
  return (
    <Modal open wide onClose={onClose} title={t('ai.transcript')}
      footer={can('ai.review') && x.data && !x.data.reviewedAt ? <><input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('ai.notePh')} style={{ flex: 1 }} maxLength={1000} /><Button onClick={review} loading={busy}>{t('ai.markReviewed')}</Button></> : null}>
      {x.loading ? <Spinner /> : x.error ? <ErrorBox error={x.error} /> : (
        <div className="stack-s">
          <p className="tiny muted">{t('ai.auditNote')}</p>
          {x.data.handoffSummary && <div className="summary-box small"><strong>{t('ai.handoff')}:</strong> {x.data.handoffSummary}</div>}
          {x.data.messages.map((m) => (
            <div key={m.id} className={`summary-box small ${m.reported ? 'alert-warn' : ''}`} style={{ borderLeft: `4px solid ${m.role === 'user' ? '#4B5BC4' : m.role === 'assistant' ? '#E8711A' : '#999'}` }}>
              <div className="row between"><strong>{t(`ai.role.${m.role}`)}</strong><span className="tiny muted">{fmtDateTime(m.createdAt)}{m.model ? ` · ${m.model}` : ''}</span></div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{m.content}</div>
              {m.toolTrace?.length > 0 && <div className="tiny muted">{t('ai.tools')}: {m.toolTrace.map((tr) => tr.name).join(', ')}</div>}
              {m.safety && <div className="tiny bad">{t('ai.safety')}: {JSON.stringify(m.safety)}</div>}
              {m.reported && <div className="tiny bad">{t('ai.reportReason')}: {m.reportReason}</div>}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

const EMPTY = { topic: '', title: '', body: '', status: 'draft', approvedBy: '' };

/** Interpretation rules the AI must follow. Only approved rules reach the model. */
export function AiRules() {
  const t = useT();
  const { api, can } = useAuth();
  const list = useAsync(() => api.get('/admin/ai/rules'), []);
  const [edit, setEdit] = useState(null);
  const [err, setErr] = useState(null);
  const [toast, show] = useToast();
  const save = async () => {
    setErr(null);
    try {
      const body = { ...edit, approvedBy: edit.approvedBy || undefined };
      delete body.id; delete body.updatedAt;
      if (edit.id) await api.put(`/admin/ai/rules/${edit.id}`, body); else await api.post('/admin/ai/rules', body);
      setEdit(null); list.reload(); show(t('ai.saved'));
    } catch (e) { setErr(e); }
  };
  return (
    <div className="stack">
      <div className="page-head"><div><h1>{t('ai.rulesTitle')}</h1><p>{t('ai.rulesSub')}</p></div>
        {can('ai.rules') && <Button onClick={() => setEdit({ ...EMPTY })}>+ {t('ai.newRule')}</Button>}</div>
      <Card pad={false}>{list.loading ? <Spinner /> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>{t('ai.r.topic')}</th><th>{t('ai.r.title')}</th><th>{t('ai.r.status')}</th><th>{t('ai.r.approvedBy')}</th><th>{t('ai.r.updated')}</th><th /></tr></thead>
          <tbody>{list.data.map((r) => (
            <tr key={r.id}><td>{r.topic}</td><td><strong>{r.title}</strong><div className="tiny muted ellipsis" style={{ maxWidth: 480 }}>{r.body}</div></td>
              <td><Badge tone={r.status === 'approved' ? 'ok' : r.status === 'draft' ? 'warn' : 'muted'}>{t(`ai.s.${r.status}`)}</Badge></td><td className="small">{r.approvedBy || '—'}</td>
              <td className="small">{fmtDateTime(r.updatedAt)}</td><td>{can('ai.rules') && <Button size="sm" variant="ghost" onClick={() => setEdit({ ...r, approvedBy: r.approvedBy || '' })}>{t('ai.edit')}</Button>}</td></tr>
          ))}</tbody>
        </table></div>
      )}</Card>
      <Modal open={Boolean(edit)} wide onClose={() => setEdit(null)} title={edit?.id ? t('ai.editRule') : t('ai.newRule')}
        footer={<><Button variant="ghost" onClick={() => setEdit(null)}>{t('core.cancel')}</Button><Button onClick={save}>{t('ai.save')}</Button></>}>
        {edit && (
          <div className="stack-s">
            <ErrorBox error={err} />
            <div className="grid-2">
              <Field label={t('ai.r.topic')} hint="career, marriage, health…"><input value={edit.topic} onChange={(e) => setEdit({ ...edit, topic: e.target.value })} maxLength={40} /></Field>
              <Field label={t('ai.r.status')}><select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>{['draft', 'approved', 'retired'].map((s) => <option key={s} value={s}>{t(`ai.s.${s}`)}</option>)}</select></Field>
            </div>
            <Field label={t('ai.r.title')}><input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} maxLength={120} /></Field>
            <Field label={t('ai.r.body')} hint={t('ai.r.bodyHint')}><textarea rows={8} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} maxLength={4000} /></Field>
            {edit.status === 'approved' && <Field label={t('ai.r.approvedBy')} hint={t('ai.r.approvedHint')}><input value={edit.approvedBy} onChange={(e) => setEdit({ ...edit, approvedBy: e.target.value })} maxLength={120} /></Field>}
          </div>
        )}
      </Modal>
      {toast}
    </div>
  );
}
