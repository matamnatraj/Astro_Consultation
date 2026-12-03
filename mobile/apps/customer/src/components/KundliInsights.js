import { useState } from 'react';
import { Linking, Platform, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useAuth, useAsync, Loading, ErrorBox, absoluteUrl, fmtDate } from '@astro/mobile-core';
import { astrovedas as c } from '../lib/theme.js';
import { Txt, GradientButton } from './brand.js';
import { useT } from '../lib/i18n.js';

/** Yogas, doshas, Navamsa (D9), running dasha and Sade Sati for one kundli, plus the PDF report. */
export function KundliInsights({ birthProfileId }) {
  const { api } = useAuth();
  const t = useT();
  const x = useAsync(() => api.get(`/clients/me/birth-profiles/${birthProfileId}/insights`), [birthProfileId]);
  const [pdf, setPdf] = useState(false);
  const [err, setErr] = useState(null);
  const [all, setAll] = useState(false);
  const download = async () => {
    setPdf(true); setErr(null);
    try {
      const r = await api.post(`/clients/me/birth-profiles/${birthProfileId}/report`);
      const url = absoluteUrl(r.url);
      if (Platform.OS === 'web') window.open(url, '_blank'); else await Linking.openURL(url);
    } catch (e) { setErr(e); } finally { setPdf(false); }
  };
  if (x.loading) return <Loading />;
  if (x.error) return <ErrorBox error={x.error} onRetry={x.reload} />;
  const d = x.data;
  const present = d.yogas.filter((y) => y.present);
  const ss = d.sadeSati;
  const card = { backgroundColor: c.surface, borderRadius: 20, padding: 16, gap: 10, ...c.shadow };
  const Row = ({ icon, tone, title, body }) => (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
      <MCI name={icon} size={18} color={tone} style={{ marginTop: 2 }} />
      <View style={{ flex: 1 }}><Txt w="s" size={14}>{title}</Txt><Txt size={12.5} color={c.text2}>{body}</Txt></View>
    </View>
  );
  return (
    <View style={{ gap: 14 }}>
      <View style={card}>
        <Txt w="s" size={17}>{t('ins.title')}</Txt>
        {!d.lagnaReliable ? <Txt size={12.5} color={c.warn}>{t('ins.timeWarn')}</Txt> : null}
        {d.dasha ? <Row icon="timeline-clock-outline" tone={c.primary} title={`${t('ins.dasha')}: ${d.dasha.mahadasha.lord} / ${d.dasha.antardasha.lord}`} body={`${t('ins.until', { date: fmtDate(d.dasha.antardasha.end) })} · ${t('ins.mdUntil', { date: fmtDate(d.dasha.mahadasha.end) })}`} /> : null}
        <Row icon="orbit" tone={ss.active ? c.bad : c.ok} title={`${t('ins.sadeSati')}: ${ss.active ? t('ins.ssActive', { phase: ss.phase }) : t('ins.ssInactive')}`} body={ss.active ? `${ss.start} → ${ss.end}` : ss.start ? t('ins.ssNext', { date: ss.start }) : ''} />
        <Row icon="grid" tone={c.primary} title={t('ins.d9Lagna', { sign: d.navamsa.ascendant.sign })} body={`${t('ins.vargottama')}: ${d.navamsa.planets.filter((p) => p.vargottama).map((p) => p.name).join(', ') || '—'}`} />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><GradientButton size="sm" title={`⬇ ${t('ins.pdf')}`} onPress={download} loading={pdf} trailing="" /></View>
          <Pressable onPress={() => router.push('/ai')} accessibilityRole="button" style={{ flex: 1, borderWidth: 1.5, borderColor: c.primary, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }}><Txt w="s" color={c.primary}>{t('ins.askAi')}</Txt></Pressable>
        </View>
        <ErrorBox error={err} />
      </View>
      <View style={card}>
        <Txt w="s" size={17}>{t('ins.doshas')}</Txt>
        {d.doshas.map((o) => <Row key={o.key} icon={o.present ? 'alert-circle-outline' : 'check-circle-outline'} tone={o.present ? c.bad : c.ok} title={`${o.name} · ${o.present ? t('ins.present') : t('ins.absent')}`} body={o.basis} />)}
      </View>
      <View style={card}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Txt w="s" size={17} style={{ flex: 1 }}>{t('ins.yogas', { n: present.length })}</Txt>
          <Txt w="m" size={13} color={c.primary} onPress={() => setAll(!all)}>{all ? t('ins.onlyPresent') : t('ins.showAll')}</Txt>
        </View>
        {(all ? d.yogas : present).map((y) => <Row key={y.key} icon={y.present ? 'star-four-points' : 'circle-outline'} tone={y.present ? c.ok : c.muted} title={y.name} body={y.basis} />)}
        {!present.length && !all ? <Txt size={13} color={c.muted}>{t('ins.noYogas')}</Txt> : null}
      </View>
      <View style={card}>
        <Txt w="s" size={17}>{t('ins.d9Table')}</Txt>
        {d.navamsa.planets.map((p) => (
          <View key={p.name} style={{ flexDirection: 'row', paddingVertical: 4, borderBottomWidth: 1, borderColor: c.border }}>
            <Txt size={13.5} style={{ flex: 1 }}>{p.name}</Txt><Txt size={13.5} style={{ flex: 1 }}>{p.sign}</Txt><Txt size={13.5} style={{ width: 40 }}>{p.house}</Txt><Txt size={12} color={c.ok} style={{ width: 80 }}>{p.vargottama ? t('ins.vargottama') : ''}</Txt>
          </View>
        ))}
      </View>
      <Txt size={11.5} color={c.muted}>{d.note}</Txt>
    </View>
  );
}
