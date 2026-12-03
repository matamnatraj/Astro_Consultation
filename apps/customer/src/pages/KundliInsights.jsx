import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth, useAsync, useT, Spinner, ErrorBox, Button, fmtDate, API_URL } from '@astro/shared';
import { Icon } from '../brand.jsx';

/** Yogas, doshas, Navamsa (D9), current dasha and Sade Sati for one kundli, plus the PDF report. */
export default function KundliInsights({ birthProfileId }) {
  const { api } = useAuth();
  const t = useT();
  const x = useAsync(() => api.get(`/clients/me/birth-profiles/${birthProfileId}/insights`), [birthProfileId]);
  const [pdf, setPdf] = useState(false);
  const [err, setErr] = useState(null);
  const [showAll, setShowAll] = useState(false);

  const download = async () => {
    setPdf(true); setErr(null);
    try {
      const r = await api.post(`/clients/me/birth-profiles/${birthProfileId}/report`);
      const res = await fetch(/^https?:/.test(r.url) ? r.url : `${API_URL}${r.url}`);
      if (!res.ok) throw new Error(t('ins.pdfFailed'));
      const href = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = href; a.download = r.fileName; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 30000);
    } catch (e) { setErr(e); } finally { setPdf(false); }
  };

  if (x.loading) return <Spinner />;
  if (x.error) return <ErrorBox error={x.error} onRetry={x.reload} />;
  const d = x.data;
  const present = d.yogas.filter((y) => y.present);
  const ss = d.sadeSati;
  return (
    <div className="stack">
      <div className="card"><header className="card-head"><h3>{t('ins.title')}</h3>
        <div className="row gap-s"><Link className="btn btn-ghost btn-sm" to="/ai"><Icon name="bot" size={16} /> {t('ins.askAi')}</Link><Button size="sm" onClick={download} loading={pdf}>⬇ {t('ins.pdf')}</Button></div></header>
        <div className="card-body stack-s">
          <ErrorBox error={err} />
          {!d.lagnaReliable && <div className="alert alert-warn">{t('ins.timeWarn')}</div>}
          <div className="av-insight-grid">
            {d.dasha && <div className="av-card"><span className="tiny muted">{t('ins.dasha')}</span>
              <strong>{d.dasha.mahadasha.lord} / {d.dasha.antardasha.lord}</strong>
              <span className="small muted">{t('ins.until', { date: fmtDate(d.dasha.antardasha.end) })} · {t('ins.mdUntil', { date: fmtDate(d.dasha.mahadasha.end) })}</span></div>}
            <div className="av-card"><span className="tiny muted">{t('ins.sadeSati')}</span>
              <strong className={ss.active ? 'av-pill-bad' : 'av-pill-ok'}>{ss.active ? t('ins.ssActive', { phase: ss.phase }) : t('ins.ssInactive')}</strong>
              <span className="small muted">{ss.active ? `${ss.start} → ${ss.end}` : ss.start ? t('ins.ssNext', { date: ss.start }) : ''}{ss.smallPanoti ? ` · ${ss.smallPanoti}` : ''}</span></div>
            <div className="av-card"><span className="tiny muted">{t('ins.navamsa')}</span>
              <strong>{t('ins.d9Lagna', { sign: d.navamsa.ascendant.sign })}</strong>
              <span className="small muted">{t('ins.vargottama')}: {d.navamsa.planets.filter((p) => p.vargottama).map((p) => p.name).join(', ') || '—'}</span></div>
          </div>
        </div></div>
      <div className="card"><header className="card-head"><h3>{t('ins.doshas')}</h3></header><div className="card-body list">
        {d.doshas.map((o) => (
          <div key={o.key} className="list-item" style={{ alignItems: 'flex-start' }}>
            <span className={o.present ? 'av-pill-bad' : 'av-pill-ok'} style={{ fontSize: 18 }}>{o.present ? '●' : '✓'}</span>
            <div className="grow"><strong>{o.name}</strong> <span className={`small ${o.present ? 'av-pill-bad' : 'av-pill-ok'}`}>{o.present ? t('ins.present') : t('ins.absent')}</span><div className="small muted">{o.basis}</div></div>
          </div>
        ))}
      </div></div>
      <div className="card"><header className="card-head"><h3>{t('ins.yogas', { n: present.length })}</h3>
        <button type="button" className="link small" onClick={() => setShowAll(!showAll)}>{showAll ? t('ins.onlyPresent') : t('ins.showAll')}</button></header>
        <div className="card-body list">
          {(showAll ? d.yogas : present).map((y) => (
            <div key={y.key} className="list-item" style={{ alignItems: 'flex-start', opacity: y.present ? 1 : 0.6 }}>
              <span className={y.present ? 'av-pill-ok' : ''} style={{ fontSize: 18 }}>{y.present ? '✦' : '○'}</span>
              <div className="grow"><strong>{y.name}</strong><div className="small muted">{y.basis}</div></div>
            </div>
          ))}
          {!present.length && !showAll && <p className="muted small">{t('ins.noYogas')}</p>}
        </div></div>
      <div className="card"><header className="card-head"><h3>{t('ins.d9Table')}</h3></header><div className="card-body" style={{ overflowX: 'auto' }}>
        <table className="table"><thead><tr><th>{t('ins.planet')}</th><th>{t('ins.d9Sign')}</th><th>{t('ins.house')}</th><th /></tr></thead>
          <tbody>{d.navamsa.planets.map((p) => <tr key={p.name}><td>{p.name}</td><td>{p.sign}</td><td>{p.house}</td><td>{p.vargottama ? t('ins.vargottama') : ''}</td></tr>)}</tbody></table>
      </div></div>
      <p className="tiny muted">{d.note}</p>
    </div>
  );
}
