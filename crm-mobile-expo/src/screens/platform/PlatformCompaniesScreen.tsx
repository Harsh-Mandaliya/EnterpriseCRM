import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { listCompanies, type CompanySort, type PlatformCompanyRow } from '@/api/platform.api';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { ScreenState } from '@/components/common/ScreenState';
import { PickerField } from '@/components/form/fields';
import { formatCompactCurrency } from '@/components/motion/AnimatedNumber';
import { PressableScale } from '@/components/motion/PressableScale';
import type { PlatformStackParamList } from '@/navigation/PlatformNavigator';
import { PlanBadge } from '@/screens/platform/PlanParts';
import { Chips, dateOf, MoreButton, PlatformPage, ROLE_META, ROLE_ORDER, SearchBox, useDebounced, usePagedList } from '@/screens/platform/PlatformKit';
import { useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import { placeOf, STATE_ITEMS } from '@/utils/india';

type Props = NativeStackScreenProps<PlatformStackParamList, 'PlatformCompanies'>;

const SORTS: { value: CompanySort; label: string }[] = [
  { value: 'newest', label: 'Newest' },
  { value: 'name', label: 'Name' },
  { value: 'revenue', label: 'Money received' },
  { value: 'staff', label: 'Staff' },
];
const PLACES = [{ id: 'none', title: 'No location yet' }, ...STATE_ITEMS];

/** Every registered company, with search, state filter and sorting. */
export function PlatformCompaniesScreen({ navigation, route }: Props) {
  const [query, setQuery] = useState('');
  const [state, setState] = useState<string | null>(route.params?.state ?? null);
  const [sort, setSort] = useState<CompanySort>('newest');
  const search = useDebounced(query);
  const { data, error, busy, reload, more, loadingMore, hasMore } = usePagedList(
    page => listCompanies({ search: search || undefined, state: state ?? undefined, sort, page }),
    [search, state, sort],
  );

  return (
    <PlatformPage
      title="Companies"
      subtitle={data ? `${data.total} ${data.total === 1 ? 'company' : 'companies'}${search || state ? ' found' : ' registered'}` : undefined}
      icon="business-outline"
      onBack={navigation.goBack}
      toolbar={
        <>
          <SearchBox value={query} onChange={setQuery} placeholder="Search name, company code or city" busy={busy && Boolean(data)} />
          <PickerField label="State" icon="map-outline" placeholder="All of India" items={PLACES} value={state} onChange={setState} allowClear />
          <Chips label="Sort by" options={SORTS} value={sort} onChange={setSort} />
        </>
      }
      loaded={Boolean(data)}
      error={error}
      busy={busy}
      onReload={reload}
    >
      {data?.items.length === 0 ? (
        <ScreenState kind="empty" title="No companies found" message={search || state ? 'Try another name, city or state.' : 'Companies appear here when they register.'} />
      ) : null}
      <ResponsiveGrid gap={14}>
        {data?.items.map(c => <CompanyCard key={c.id} company={c} onPress={() => navigation.navigate('PlatformCompany', { id: c.id, name: c.name })} />)}
      </ResponsiveGrid>
      {data && hasMore ? <MoreButton shown={data.items.length} total={data.total} busy={loadingMore} onPress={more} /> : null}
    </PlatformPage>
  );
}

function CompanyCard({ company: c, onPress }: { company: PlatformCompanyRow; onPress: () => void }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={`Open ${c.name}`} style={styles.card}>
      <View style={styles.top}>
        <Text style={[styles.name, { flex: 1 }]}>{c.name}</Text>
        <PlanBadge state={c.subscription} />
      </View>
      <Text style={styles.meta}>{`${c.code} · ${placeOf(c) ?? 'No location yet'}`}</Text>
      <Text style={styles.meta}>{`Owner: ${c.owner?.name ?? '—'} · joined ${dateOf(c.createdAt)}`}</Text>
      <View style={styles.numbers}>
        <Figure label="Their sales" value={formatCompactCurrency(c.revenue, c.currency)} />
        <Figure label="They billed" value={formatCompactCurrency(c.invoiced, c.currency)} />
        <Figure label="Staff" value={String(c.staff.total)} />
      </View>
      <View style={styles.roles}>
        {ROLE_ORDER.map(role => (
          <Text key={role} style={styles.role}>
            {`${c.staff[role]} `}
            <Text style={styles.roleLabel}>{c.staff[role] === 1 ? ROLE_META[role].label : ROLE_META[role].plural}</Text>
          </Text>
        ))}
      </View>
    </PressableScale>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={{ flex: 1 }}>
      <Text style={styles.value}>{value}</Text>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    card: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: 16, marginBottom: 14 },
    top: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    name: { color: theme.colors.text, fontSize: 16, fontWeight: '800' },
    meta: { color: theme.colors.textMuted, fontSize: 13, marginTop: 3, lineHeight: 18 },
    numbers: { flexDirection: 'row', gap: 10, marginTop: 13 },
    value: { color: theme.colors.text, fontSize: 18, fontWeight: '800' },
    label: { color: theme.colors.textMuted, fontSize: 12 },
    roles: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 5, marginTop: 12, paddingTop: 11, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
    role: { color: theme.colors.text, fontSize: 13, fontWeight: '800' },
    roleLabel: { color: theme.colors.textMuted, fontWeight: '500' },
  });
