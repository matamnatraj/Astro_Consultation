import { useEffect, useState } from 'react';
import { useAuth, useAsync, useT, Spinner, ErrorBox, Button } from '@astro/shared';
import { Icon } from '../brand.jsx';

const DELHI = { name: 'New Delhi', latitude: 28.6139, longitude: 77.209, tz: 'Asia/Kolkata' };
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const PURPOSES = ['marriage', 'griha_pravesh', 'vehicle', 'business', 'property'];

export default function Panchang() {
  const { api } = useAuth();
  const t = useT();
  const profiles = useAsync(() => api.get('/clients/me/birth-profiles'), []);
  const [place, setPlace] = useState(null);
  const [date, setDate] = useState(today());
  const [purpose, setPurpose] = useState('marriage');
  const [locErr, setLocErr] = useState(null);
  useEffect(() => {
    if (place || profiles.loading) return;
    const p = profiles.data?.[0];
    setPlace(p ? { name: p.placeName, latitude: p.latitude, longitude: p.longitude, tz: p.tzName } : DELHI);
  }, [profiles.loading]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = place ? `latitude=${place.latitude}&longitude=${place.longitude}&tz=${encodeURIComponent(place.tz)}` : '';
  const day = useAsync(() => (place ? api.get(`/astro/panchang?date=${date}&${q}`) : Promise.resolve(null)), [q, date]);
  const mu = useAsync(() => (place ? api.get(`/astro/muhurat?purpose=${purpose}&from=${today()}&days=45&${q}`) : Promise.resolve(null)), [q, purpose]);

  const useMyLocation = () => {
    setLocErr(null);
    if (!navigator.geolocation) { setLocErr(t('pan.noLocation')); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => setPlace({ name: t('pan.myLocation'), latitude: +pos.coords.latitude.toFixed(4), longitude: +pos.coords.longitude.toFixed(4), tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata' }),
      () => setLocErr(t('pan.noLocation')), { timeout: 10000 },
    );
  };

  if (!place) return <Spinner />;
  const p = day.data;
  return (
    <div className="stack">
      <div className="page-head"><div><h1>{t('pan.title')}</h1><p className="muted">{t('pan.subtitle')}</p></div></div>
      <div className="card"><div className="card-body row wrap" style={{ gap: 12, alignItems: 'flex-end' }}>
        <label className="field" style={{ minWidth: 160 }}><span className="field-label">{t('pan.date')}</span><input type="date" value={date} onChange={(e) => setDate(e.target.value || today())} /></label>
        <label className="field" style={{ minWidth: 200, flex: 1 }}><span className="field-label">{t('pan.place')}</span>
          <select value={`${place.latitude},${place.longitude}`} onChange={(e) => {
            const all = [DELHI, ...(profiles.data || []).map((x) => ({ name: x.placeName, latitude: x.latitude, longitude: x.longitude, tz: x.tzName }))];
            const hit = all.find((x) => `${x.latitude},${x.longitude}` === e.target.value); if (hit) setPlace(hit);
          }}>
            {![DELHI, ...(profiles.data || []).map((x) => ({ latitude: x.latitude, longitude: x.longitude }))].some((x) => x.latitude === place.latitude && x.longitude === place.longitude) && <option value={`${place.latitude},${place.longitude}`}>{place.name}</option>}
            <option value={`${DELHI.latitude},${DELHI.longitude}`}>{DELHI.name}</option>
            {(profiles.data || []).filter((x) => !(x.latitude === DELHI.latitude && x.longitude === DELHI.longitude)).map((x) => <option key={x.birthProfileId} value={`${x.latitude},${x.longitude}`}>{x.placeName}</option>)}
          </select></label>
        <Button variant="ghost" onClick={useMyLocation}><Icon name="globe" size={18} /> {t('pan.useLocation')}</Button>
        {locErr && <span className="small bad">{locErr}</span>}
      </div></div>
      {day.loading ? <Spinner /> : day.error ? <ErrorBox error={day.error} onRetry={day.reload} /> : p && (
        <div className="card"><header className="card-head"><h3>{p.vara} · {place.name}</h3></header><div className="card-body av-panchang-grid">
          <div><div className="k">{t('pan.tithi')}</div><strong>{p.tithi.paksha} {p.tithi.name}</strong></div>
          <div><div className="k">{t('pan.nakshatra')}</div><strong>{p.nakshatra.name}</strong> <span className="tiny muted">{t('pan.pada', { n: p.nakshatra.pada })}</span></div>
          <div><div className="k">{t('pan.yoga')}</div><strong>{p.yoga}</strong></div>
          <div><div className="k">{t('pan.karana')}</div><strong>{p.karana}</strong></div>
          <div><div className="k">{t('pan.sunrise')}</div><strong>{p.sunriseLocal}</strong></div>
          <div><div className="k">{t('pan.sunset')}</div><strong>{p.sunsetLocal}</strong></div>
          <div><div className="k">{t('pan.moonSign')}</div><strong>{p.moonSign}</strong></div>
          <div><div className="k">{t('pan.abhijit')}</div><strong className="av-pill-ok">{p.abhijitMuhurat?.label || '—'}</strong></div>
          <div><div className="k">{t('pan.rahu')}</div><strong className="av-pill-bad">{p.rahuKaal.label}</strong></div>
          <div><div className="k">{t('pan.yamaganda')}</div><strong className="av-pill-bad">{p.yamaganda.label}</strong></div>
          <div><div className="k">{t('pan.gulika')}</div><strong>{p.gulikaKaal.label}</strong></div>
        </div></div>
      )}
      <div className="card"><header className="card-head"><h3>{t('pan.muhurat')}</h3></header><div className="card-body stack-s">
        <div className="chips">{PURPOSES.map((k) => <button key={k} type="button" className={`chip ${purpose === k ? 'active' : ''}`} onClick={() => setPurpose(k)}>{t(`pan.p.${k}`)}</button>)}</div>
        {mu.loading ? <Spinner /> : mu.error ? <ErrorBox error={mu.error} /> : !mu.data?.dates.length ? <p className="muted">{t('pan.noDates')}</p> : (
          <div className="list">{mu.data.dates.slice(0, 12).map((d) => (
            <div key={d.date} className="list-item">
              <div className="av-ai-badge sm" style={{ fontWeight: 700 }}>{d.date.slice(8)}</div>
              <div className="grow"><strong>{new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</strong> · <span className="small">{d.tithi} · {d.nakshatra}</span>
                <div className="tiny muted">{d.abhijit ? `${t('pan.abhijit')}: ${d.abhijit} · ` : ''}{t('pan.rahu')}: {d.avoid.rahuKaal}</div></div>
            </div>
          ))}</div>
        )}
        <p className="tiny muted">{t('pan.note')}</p>
      </div></div>
    </div>
  );
}
