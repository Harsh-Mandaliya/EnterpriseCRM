import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { getApiErrorMessage } from '@/api/client';
import type { MonthRevenue, Paged, PlatformPerson, StaffCounts } from '@/api/platform.api';
import type { IconName } from '@/components/common/Panel';
import { Kpi, KpiRow } from '@/components/common/Panel';
import { ScreenState } from '@/components/common/ScreenState';
import { StatusBadge, type BadgeTone } from '@/components/common/StatusBadge';
import { HeroHeader } from '@/components/graphics/HeroHeader';
import { PressableScale } from '@/components/motion/PressableScale';
import { SkeletonCard } from '@/components/motion/Skeleton';
import { useResponsive } from '@/hooks/useResponsive';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import type { Role } from '@/types';

export const ROLE_META: Record<Role, { label: string; plural: string; icon: IconName; tone: BadgeTone }> = {
  OWNER: { label: 'Owner', plural: 'Owners', icon: 'ribbon-outline', tone: 'warning' },
  ADMIN: { label: 'Admin', plural: 'Admins', icon: 'shield-outline', tone: 'accent' },
  MANAGER: { label: 'Manager', plural: 'Managers', icon: 'people-outline', tone: 'primary' },
  SALES: { label: 'Salesperson', plural: 'Salespeople', icon: 'trending-up-outline', tone: 'success' },
  EMPLOYEE: { label: 'Employee', plural: 'Employees', icon: 'person-outline', tone: 'neutral' },
};
export const ROLE_ORDER = Object.keys(ROLE_META) as Role[];

export const dateOf = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthBars = (rows: MonthRevenue[]) => rows.map(r => ({ label: MONTHS[Number(r.month.slice(5)) - 1], value: r.revenue }));

/* ---------------- loading ---------------- */

/** Loads once, reloads on demand; a slow old answer never replaces a newer one. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);

  const run = useCallback(async () => {
    const mine = ++latest.current;
    setBusy(true);
    try {
      const next = await load();
      if (mine !== latest.current) return;
      setData(next);
      setError(null);
    } catch (err) {
      if (mine === latest.current) setError(getApiErrorMessage(err, 'Could not load this page.'));
    } finally {
      if (mine === latest.current) setBusy(false);
    }
  }, deps);

  useEffect(() => {
    run();
    return () => {
      latest.current += 1;
    };
  }, [run]);

  return { data, error, busy, reload: run, setData };
}

/** A paged list that starts again whenever `deps` change. */
export function usePagedList<T>(fetchPage: (page: number) => Promise<Paged<T>>, deps: unknown[]) {
  const list = useLoad(() => fetchPage(1), deps);
  const [loadingMore, setLoadingMore] = useState(false);
  const { data, setData } = list;

  const more = async () => {
    if (!data || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await fetchPage(data.page + 1);
      // Ignored when the search changed while this page was loading.
      setData(current => (current === data ? { ...next, items: [...data.items, ...next.items] } : current));
    } catch {
      // The button stays, so the user can try again.
    } finally {
      setLoadingMore(false);
    }
  };

  return { ...list, more, loadingMore, hasMore: Boolean(data && data.items.length < data.total) };
}

/** The text once typing has paused. */
export function useDebounced(value: string, delay = 300): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced.trim();
}

/* ---------------- page ---------------- */

export function PlatformPage({
  title,
  subtitle,
  icon,
  onBack,
  right,
  toolbar,
  loaded,
  error,
  busy,
  onReload,
  children,
}: {
  title: string;
  subtitle?: string;
  icon: IconName;
  onBack?: () => void;
  right?: ReactNode;
  /** Stays mounted while the content loads, so a search box keeps its focus. */
  toolbar?: ReactNode;
  loaded: boolean;
  error: string | null;
  busy: boolean;
  onReload: () => void;
  children: ReactNode;
}) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const layout = useResponsive();
  return (
    <View style={styles.screen}>
      <HeroHeader title={title} subtitle={subtitle} icon={icon} onBack={onBack} right={right} compact />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingHorizontal: layout.gutter, maxWidth: layout.maxWidth }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={busy && loaded} onRefresh={onReload} tintColor={theme.colors.primary} />}
      >
        {toolbar}
        {error ? <ScreenState kind="error" message={error} onRetry={onReload} /> : loaded ? children : [0, 1, 2].map(i => <SkeletonCard key={i} lines={3} />)}
      </ScrollView>
    </View>
  );
}

export function HeaderButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.headerBtn}>
      <Ionicons name={icon} size={18} color={theme.colors.onPrimary} />
    </PressableScale>
  );
}

export function SearchBox({ value, onChange, placeholder, busy }: { value: string; onChange: (v: string) => void; placeholder: string; busy?: boolean }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.search}>
      <Ionicons name="search" size={18} color={theme.colors.textMuted} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.textFaint}
        accessibilityLabel={placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={80}
        underlineColorAndroid="transparent"
        style={styles.searchInput}
      />
      {busy ? (
        <ActivityIndicator size="small" color={theme.colors.primary} />
      ) : value ? (
        <PressableScale onPress={() => onChange('')} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8}>
          <Ionicons name="close-circle" size={18} color={theme.colors.textFaint} />
        </PressableScale>
      ) : null}
    </View>
  );
}

export function Chips<V extends string>({ label, options, value, onChange }: { label: string; options: { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map(o => {
        const selected = o.value === value;
        return (
          <PressableScale
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={o.label}
            style={[styles.chip, selected && { borderColor: theme.colors.primary, backgroundColor: theme.colors.primaryLight }]}
          >
            <Text style={[styles.chipText, selected && { color: theme.colors.primary, fontWeight: '800' }]}>{o.label}</Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

export function MoreButton({ shown, total, busy, onPress }: { shown: number; total: number; busy: boolean; onPress: () => void }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <PressableScale onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityLabel="Show more" style={styles.more}>
      {busy ? <ActivityIndicator size="small" color={theme.colors.primary} /> : <Text style={{ color: theme.colors.primary, fontWeight: '800' }}>{`Show more (${shown} of ${total})`}</Text>}
    </PressableScale>
  );
}

/* ---------------- people ---------------- */

/** Total and the five roles, always all shown (also when 0). */
export function StaffTiles({ staff }: { staff: StaffCounts }) {
  const theme = useTheme();
  const color: Record<Role, string> = {
    OWNER: theme.colors.warning,
    ADMIN: theme.colors.accent,
    MANAGER: theme.colors.primary,
    SALES: theme.colors.success,
    EMPLOYEE: theme.colors.info,
  };
  return (
    <KpiRow>
      <Kpi sixth label="All staff" value={staff.total} icon="people-circle-outline" color={theme.colors.primary} hint={staff.active < staff.total ? `${staff.total - staff.active} deactivated` : undefined} />
      {ROLE_ORDER.map(role => (
        <Kpi sixth key={role} label={ROLE_META[role].plural} value={staff[role]} icon={ROLE_META[role].icon} color={color[role]} />
      ))}
    </KpiRow>
  );
}

export function PersonRow({ person, onCompany }: { person: PlatformPerson; onCompany?: () => void }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.person}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{person.name.slice(0, 1).toUpperCase()}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={styles.nameLine}>
          <Text style={styles.name}>{person.name}</Text>
          <StatusBadge label={ROLE_META[person.role].label} tone={ROLE_META[person.role].tone} />
          {person.isActive ? null : <StatusBadge label="Deactivated" tone="danger" />}
        </View>
        {person.company && onCompany ? (
          <PressableScale onPress={onCompany} accessibilityRole="link" accessibilityLabel={`Open ${person.company.name}`}>
            <Text style={[styles.meta, { color: theme.colors.primary, fontWeight: '700' }]}>{person.company.name}</Text>
          </PressableScale>
        ) : null}
        <Text style={styles.meta}>{[person.jobTitle, person.email, person.phone].filter(Boolean).join(' · ')}</Text>
        <Text style={styles.meta}>{person.lastLoginAt ? `Last signed in ${dateOf(person.lastLoginAt)}` : 'Has not signed in yet'}</Text>
      </View>
    </View>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.colors.background },
    content: { width: '100%', alignSelf: 'center', paddingTop: 16, paddingBottom: 40 },
    headerBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)', marginLeft: 8 },
    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minHeight: 48,
      paddingHorizontal: 14,
      marginBottom: 12,
      borderRadius: theme.radius.md,
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
    },
    searchInput: { flex: 1, minWidth: 0, color: theme.colors.text, fontSize: 15, paddingVertical: 10 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
    chip: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 13, borderRadius: 999, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
    chipText: { color: theme.colors.textSecondary, fontSize: 13, fontWeight: '600' },
    more: { minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, marginTop: 4 },
    person: { flexDirection: 'row', gap: 12, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    avatar: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primaryLight },
    avatarText: { color: theme.colors.primary, fontWeight: '800', fontSize: 16 },
    nameLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    name: { color: theme.colors.text, fontSize: 15, fontWeight: '700' },
    meta: { color: theme.colors.textMuted, fontSize: 13, marginTop: 3, lineHeight: 18 },
  });
