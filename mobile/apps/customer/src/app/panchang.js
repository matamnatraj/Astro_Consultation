import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useAuth, useAsync, Loading, ErrorBox } from '@astro/mobile-core';
import { astrovedas as c } from '../lib/theme.js';
import { Txt, ChipToggle } from '../components/brand.js';
import { useT } from '../lib/i18n.js';

const DELHI = { name: 'New Delhi', latitude: 28.6139, longitude: 77.209, tz: 'Asia/Kolkata' };
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const shift = (s, n) => { const d = new Date(`${s}T12:00:00`); d.setDate(d.getDate() + n); return iso(d); };
const PURPOSES = ['marriage', 'griha_pravesh', 'vehicle', 'business', 'property'];

export default function PanchangScreen() {
  const { api } = useAuth();
  const t = useT();
  const profiles = useAsync(() => api.get('/clients/me/birth-profiles'), []);
  const [place, setPlace] = useState(null);
  const [date, setDate] = useState(iso(new Date()));
  const [purpose, setPurpose] = useState('marriage');
  useEffect(() => {
    if (place || profiles.loading) return;
    const p = profiles.data?.[0];
    setPlace(p ? { name: p.placeName, latitude: p.latitude, longitude: p.longitude, tz: p.tzName } : DELHI);
  }, [profiles.loading]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = place ? `latitude=${place.latitude}&longitude=${place.longitude}&tz=${encodeURIComponent(place.tz)}` : '';
  const day = useAsync(() => (place ? api.get(`/astro/panchang?date=${date}&${q}`) : Promise.resolve(null)), [q, date]);
  const mu = useAsync(() => (place ? api.get(`/astro/muhurat?purpose=${purpose}&from=${iso(new Date())}&days=45&${q}`) : Promise.resolve(null)), [q, purpose]);
  if (!place) return <Loading />;
  const p = day.data;
  const places = [DELHI, ...(profiles.data || []).map((x) => ({ name: x.placeName.split(',')[0], latitude: x.latitude, longitude: x.longitude, tz: x.tzName }))]
    .filter((x, i, a) => a.findIndex((y) => y.latitude === x.latitude && y.longitude === x.longitude) === i);
  const Cell = ({ k, v, tone }) => (
    <View style={{ width: '48%', backgroundColor: c.surface, borderRadius: 14, borderWidth: 1, borderColor: c.border, padding: 12, gap: 2 }}>
      <Txt size={11} color={c.muted} style={{ letterSpacing: 0.5 }}>{k.toUpperCase()}</Txt>
      <Txt w="s" size={14.5} color={tone === 'bad' ? c.bad : tone === 'ok' ? c.ok : c.text}>{v}</Txt>
    </View>
  );
  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
      <Txt size={13.5} color={c.text2}>{t('pan.subtitle')}</Txt>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.surface, borderRadius: 16, padding: 10, ...c.shadow }}>
        <Pressable onPress={() => setDate(shift(date, -1))} accessibilityRole="button" accessibilityLabel="Previous day" hitSlop={8}><MCI name="chevron-left" size={28} color={c.primary} /></Pressable>
        {Platform.OS === 'web'
          ? <TextInput value={date} onChangeText={(v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && setDate(v)} style={{ flex: 1, textAlign: 'center', fontSize: 16, color: c.text }} accessibilityLabel={t('pan.date')} />
          : <Txt w="s" size={16} style={{ flex: 1, textAlign: 'center' }}>{new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</Txt>}
        <Pressable onPress={() => setDate(shift(date, 1))} accessibilityRole="button" accessibilityLabel="Next day" hitSlop={8}><MCI name="chevron-right" size={28} color={c.primary} /></Pressable>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{places.map((x) => <ChipToggle key={`${x.latitude},${x.longitude}`} label={x.name} active={x.latitude === place.latitude && x.longitude === place.longitude} onPress={() => setPlace(x)} />)}</View>
      {day.loading ? <Loading /> : day.error ? <ErrorBox error={day.error} onRetry={day.reload} /> : p ? (
        <>
          <Txt w="s" size={17}>{p.vara}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' }}>
            <Cell k={t('pan.tithi')} v={`${p.tithi.paksha} ${p.tithi.name}`} />
            <Cell k={t('pan.nakshatra')} v={`${p.nakshatra.name} (${p.nakshatra.pada})`} />
            <Cell k={t('pan.yoga')} v={p.yoga} />
            <Cell k={t('pan.karana')} v={p.karana} />
            <Cell k={t('pan.sunrise')} v={p.sunriseLocal} />
            <Cell k={t('pan.sunset')} v={p.sunsetLocal} />
            <Cell k={t('pan.moonSign')} v={p.moonSign} />
            <Cell k={t('pan.abhijit')} v={p.abhijitMuhurat?.label || '—'} tone="ok" />
            <Cell k={t('pan.rahu')} v={p.rahuKaal.label} tone="bad" />
            <Cell k={t('pan.yamaganda')} v={p.yamaganda.label} tone="bad" />
            <Cell k={t('pan.gulika')} v={p.gulikaKaal.label} />
          </View>
        </>
      ) : null}
      <Txt w="s" size={17} style={{ marginTop: 6 }}>{t('pan.muhurat')}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{PURPOSES.map((k) => <ChipToggle key={k} label={t(`pan.p.${k}`)} active={purpose === k} onPress={() => setPurpose(k)} />)}</View>
      {mu.loading ? <Loading /> : mu.error ? <ErrorBox error={mu.error} /> : !mu.data?.dates.length ? <Txt color={c.muted}>{t('pan.noDates')}</Txt> : mu.data.dates.slice(0, 12).map((d) => (
        <View key={d.date} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: c.surface, borderRadius: 16, padding: 12, ...c.shadow }}>
          <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}><Txt w="b" size={17} color="#fff">{d.date.slice(8)}</Txt></View>
          <View style={{ flex: 1 }}>
            <Txt w="s" size={14.5}>{new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · {d.tithi}</Txt>
            <Txt size={12.5} color={c.text2}>{d.nakshatra}{d.abhijit ? ` · ${t('pan.abhijit')} ${d.abhijit}` : ''}</Txt>
            <Txt size={12} color={c.bad}>{t('pan.rahu')}: {d.avoid.rahuKaal}</Txt>
          </View>
        </View>
      ))}
      <Txt size={11.5} color={c.muted}>{t('pan.note')}</Txt>
    </ScrollView>
  );
}
