import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useAuth, useAsync, useRealtimeEvent, useUnreadNotifications, useToast, fmtDate } from '@astro/mobile-core';
import { astrovedas as c, CATEGORIES } from '../../lib/theme.js';
import { setFilters, EMPTY_FILTERS, useWallet, useAppConfig } from '../../lib/stores.js';
import { Txt, Logo, IconButton, WalletPill, SearchRow, PromoCarousel, QuickAction, CategoryTile, SectionHeader, AstrologerMiniCard, AstroAvatar } from '../../components/brand.js';
import { useFavoriteToggle, startChat, startCall } from '../../lib/actions.js';
import { useT } from '../../lib/i18n.js';
import { LanguageButton } from '../../components/LanguagePicker.js';

const greetingKey = () => { const h = new Date().getHours(); return h < 12 ? 'greet.morning' : h < 17 ? 'greet.afternoon' : 'greet.evening'; };
const banner = (t, k, vars) => ({ eyebrow: t(`home.banner.${k}.eyebrow`), title: t(`home.banner.${k}.title`), highlight: t(`home.banner.${k}.highlight`, vars), body: t(`home.banner.${k}.body`), cta: t(`home.banner.${k}.cta`) });

export default function Home() {
  const { api, me } = useAuth();
  const t = useT();
  const cfg = useAppConfig();
  const [balance, refreshWallet] = useWallet();
  const [unread] = useUnreadNotifications();
  const astros = useAsync(() => api.get('/astrologers?sort=popular'), []);
  const profile = useAsync(() => api.get('/clients/me'), []);
  const sessions = useAsync(() => api.get('/bookings'), []);
  const [toast, show] = useToast();
  const toggleFavorite = useFavoriteToggle(astros.setData, show);
  useRealtimeEvent((ev) => { if (ev.type === 'notification') sessions.reload(); });
  const first = (me.user.displayName || '').split(' ')[0];
  const online = (astros.data || []).filter((a) => a.isOnline);
  const recommended = (astros.data || []).slice(0, 6);
  const recent = (sessions.data || []).filter((b) => b.consultation?.status === 'completed').slice(0, 1)[0];
  const callEnabled = cfg.enabledModes.includes('voice');

  const slides = [
    { key: 'kundli', ...banner(t, 'kundli'),
      onPress: () => router.push(profile.data?.birthProfileCount ? '/kundli' : '/birth-profile/new') },
    { key: 'match', ...banner(t, 'match'), onPress: () => router.push('/matching') },
    { key: 'predictions', ...banner(t, 'pred'), onPress: () => router.push('/predictions') },
    { key: 'gift', ...banner(t, 'gift', { n: cfg.welcomeFreeMinutes }), onPress: () => router.push('/astrologers') },
  ];

  const openCategory = (cat) => { setFilters({ ...EMPTY_FILTERS, specialties: cat.specialty.split(',') }); router.push('/astrologers'); };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110, gap: 18 }}
        refreshControl={<RefreshControl refreshing={astros.refreshing} onRefresh={() => { astros.refresh(); profile.refresh(); sessions.refresh(); refreshWallet(); }} tintColor={c.primary} />}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Logo size={40} />
          <Txt w="b" size={17} style={{ flex: 1, letterSpacing: 1.2 }}>ASTROVEDAS</Txt>
          <LanguageButton />
          <IconButton name="notifications-outline" label={`Notifications, ${unread} unread`} badge={unread} onPress={() => router.push('/notifications')} />
          <IconButton name="person-outline" label="Profile" color={c.primary} onPress={() => router.push('/profile')} style={{ borderColor: c.primary, borderWidth: 2 }} />
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Txt size={14} color={c.text2}>{t(greetingKey())},</Txt>
            <Txt w="b" size={24} numberOfLines={1}>{first || 'Friend'} 👋</Txt>
          </View>
          <WalletPill balancePaise={balance} onAdd={() => router.push('/wallet')} onPress={() => router.push('/wallet')} />
        </View>

        <SearchRow value="" onChangeText={() => {}} onFocus={() => router.push('/astrologers?focus=1')} onFilter={() => router.push('/filters')} />

        <Pressable onPress={() => router.push('/ai')} accessibilityRole="button" accessibilityLabel={t('ai.homeTitle')}>
          <LinearGradient colors={['#2A170C', '#5A3418']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 22, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <LinearGradient colors={[c.primary, c.gold]} style={{ width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }}><MCI name="robot-happy-outline" size={28} color="#fff" /></LinearGradient>
            <View style={{ flex: 1 }}>
              <Txt w="s" size={16} color={c.gold}>{t('ai.homeTitle')}</Txt>
              <Txt size={12.5} color="rgba(255,255,255,0.85)">{t('ai.homeBody', { n: cfg.ai?.freeQuestions ?? 3 })}</Txt>
            </View>
            <View style={{ backgroundColor: c.primary, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 7 }}><Txt w="s" size={13} color="#fff">{t('ai.homeCta')}</Txt></View>
          </LinearGradient>
        </Pressable>

        <PromoCarousel slides={slides} />

        <View style={{ flexDirection: 'row', gap: 12 }}>
          <QuickAction icon="message-text-outline" label={t('common.chat')} onPress={() => { setFilters({ ...EMPTY_FILTERS, mode: 'chat' }); router.push('/astrologers'); }} />
          <QuickAction icon="phone-outline" label={t('common.call')} onPress={() => (callEnabled ? (setFilters({ ...EMPTY_FILTERS, mode: 'voice' }), router.push('/astrologers')) : show(t('common.callComingSoon'), 'info'))} />
          <QuickAction icon="view-grid-outline" label={t('tab.kundli')} onPress={() => router.push('/kundli')} />
          <QuickAction icon="heart-multiple-outline" label={t('quick.match')} onPress={() => router.push('/matching')} />
        </View>

        <SectionHeader title={t('home.categories')} onViewAll={() => { setFilters({ ...EMPTY_FILTERS }); router.push('/astrologers'); }} />
        <FlatList horizontal data={CATEGORIES} keyExtractor={(x) => x.key} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingVertical: 4, paddingRight: 8 }}
          renderItem={({ item }) => <CategoryTile compact icon={item.icon} label={t(`cat.${item.key}`)} onPress={() => openCategory(item)} />} />

        {recent ? (
          <>
            <SectionHeader title={t('home.mySessions')} onViewAll={() => router.push('/sessions')} />
            <View style={{ backgroundColor: c.surface, borderRadius: 22, padding: 14, flexDirection: 'row', gap: 14, alignItems: 'center', ...c.shadow }}>
              <AstroAvatar name={recent.astrologerName} size={52} />
              <View style={{ flex: 1, gap: 8 }}>
                <View><Txt w="s" size={15}>{recent.astrologerName}</Txt><Txt size={12} color={c.muted}>{fmtDate(recent.consultation.endedAt || recent.createdAt)}</Txt></View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Txt w="m" size={13} color={c.primary} onPress={() => router.push(`/consultation/${recent.consultation.consultationId}`)} style={{ borderWidth: 1, borderColor: c.primary, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 5 }}>{t('home.viewChat')}</Txt>
                  <Txt w="m" size={13} color="#fff" onPress={() => router.push(`/astrologer/${recent.astrologerId}`)} style={{ backgroundColor: c.primary, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6, overflow: 'hidden' }}>{t('home.chatAgain')}</Txt>
                </View>
              </View>
            </View>
          </>
        ) : null}

        <SectionHeader title={online.length ? t('home.online') : t('home.recommended')} onViewAll={() => { setFilters({ ...EMPTY_FILTERS, online: online.length > 0 }); router.push('/astrologers'); }} />
        <FlatList horizontal data={online.length ? online : recommended} keyExtractor={(a) => a.astrologerId} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingVertical: 6, paddingRight: 8 }}
          ListEmptyComponent={<Txt color={c.muted}>{astros.loading ? t('common.loading') : t('home.none')}</Txt>}
          renderItem={({ item }) => <AstrologerMiniCard a={item} onToggleFavorite={toggleFavorite} onChat={(a) => startChat(a, show)} />} />

        <View style={{ backgroundColor: c.accentSoft, borderRadius: 22, padding: 16, flexDirection: 'row', justifyContent: 'space-around' }}>
          {[['shield-lock-outline', t('home.trust.private')], ['check-decagram-outline', t('home.trust.verified')], ['credit-card-check-outline', t('home.trust.secure')]].map(([i, l]) => (
            <View key={i} style={{ alignItems: 'center', gap: 6 }}><QuickBadge icon={i} /><Txt w="m" size={12} style={{ textAlign: 'center' }}>{l}</Txt></View>
          ))}
        </View>
      </ScrollView>
      {toast}
    </SafeAreaView>
  );
}

import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
const QuickBadge = ({ icon }) => <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}><MCI name={icon} size={24} color={c.primary} /></View>;
void startCall;
