import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { getOverview, getRevenue } from '@/api/platform.api';
import { BarChart } from '@/components/charts/BarChart';
import { Kpi, KpiRow, MeterRow, Panel } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { ScreenState } from '@/components/common/ScreenState';
import { formatCompactCurrency } from '@/components/motion/AnimatedNumber';
import { PressableScale } from '@/components/motion/PressableScale';
import { useAppSelector } from '@/hooks/useRedux';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { useResponsive } from '@/hooks/useResponsive';
import type { PlatformStackParamList } from '@/navigation/PlatformNavigator';
import { SectionTitle } from '@/screens/dashboard/DashboardKit';
import { dateOf, monthBars, PlatformPage, StaffTiles, useLoad } from '@/screens/platform/PlatformKit';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import { placeOf } from '@/utils/india';

type Props = NativeStackScreenProps<PlatformStackParamList, 'PlatformHome'>;

/** Master admin home: every company at a glance. */
export function PlatformHomeScreen({ navigation }: Props) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { isDesktop } = useResponsive();
  const admin = useAppSelector(state => state.platform.admin);
  const { data, error, busy, reload } = useLoad(getOverview, []);
  const { data: b, reload: reloadBusiness } = useLoad(getRevenue, []);
  const refresh = () => {
    reload();
    reloadBusiness();
  };
  useRefreshOnFocus(refresh);

  const rupees = data?.revenue.find(r => r.currency === 'INR');
  const otherMoney = data?.revenue.filter(r => r.currency !== 'INR' && (r.revenue || r.invoiced)) ?? [];
  const mostCompanies = Math.max(1, ...(data?.states.map(s => s.companies) ?? []));

  return (
    <PlatformPage
      title="Dashboard"
      subtitle={`${admin?.name ?? 'Master admin'} · all companies on EnterpriseCRM Pro`}
      icon="planet-outline"
      loaded={Boolean(data)}
      error={error}
      busy={busy}
      onReload={refresh}
    >
      {data ? (
        <>
          {b?.openRequests ? (
            <PressableScale onPress={() => navigation.navigate('PlatformRequests')} accessibilityRole="button" accessibilityLabel={`${b.openRequests} requests waiting`} style={styles.notice}>
              <Ionicons name="mail-unread-outline" size={20} color={theme.colors.primary} />
              <Text style={styles.noticeText}>{`${b.openRequests} ${b.openRequests === 1 ? 'request is' : 'requests are'} waiting for your answer`}</Text>
              <Ionicons name="chevron-forward" size={18} color={theme.colors.primary} />
            </PressableScale>
          ) : null}

          <SectionTitle>Your business</SectionTitle>
          <KpiRow>
            <Kpi label="Companies" value={data.companies.total} icon="business-outline" color={theme.colors.primary} hint={`${data.companies.newLast30Days} new in 30 days`} />
            <Kpi label="Plan income received" value={b?.received ?? 0} money icon="cash-outline" color={theme.colors.success} hint={b ? `${formatCompactCurrency(b.monthlyRecurring)} every month` : undefined} />
            <Kpi label="Not paid yet" value={b?.open.total ?? 0} money icon="hourglass-outline" color={theme.colors.warning} hint={b ? `${b.open.count} invoice${b.open.count === 1 ? '' : 's'}` : undefined} />
            <Kpi label="On trial" value={b?.companies.trial ?? 0} icon="timer-outline" color={theme.colors.accent} hint={b?.companies.ended ? `${b.companies.ended} ended` : undefined} />
          </KpiRow>

          <SectionTitle>What the companies do with it</SectionTitle>
          <KpiRow>
            <Kpi label="Money received" value={rupees?.revenue ?? 0} money icon="wallet-outline" color={theme.colors.success} hint={otherMoney.length ? `+ ${otherMoney.map(m => formatCompactCurrency(m.revenue, m.currency)).join(', ')}` : undefined} />
            <Kpi label="Billed" value={rupees?.invoiced ?? 0} money icon="receipt-outline" color={theme.colors.info} />
            <Kpi label="Customers" value={data.records.customers} icon="briefcase-outline" color={theme.colors.primary} />
            <Kpi label="States" value={data.states.filter(st => st.state).length} icon="map-outline" color={theme.colors.accent} hint={data.companies.withoutLocation ? `${data.companies.withoutLocation} without a place` : undefined} />
          </KpiRow>

          <SectionTitle>Staff in all companies</SectionTitle>
          <StaffTiles staff={data.staff} />

          <ResponsiveGrid columns={isDesktop ? 2 : 1} gap={14}>
            <Panel title="Money received" icon="bar-chart-outline" subtitle="Last 6 months · companies billing in ₹">
              <BarChart data={monthBars(data.monthlyRevenue)} format={formatCompactCurrency} highlightLast />
            </Panel>

            <Panel title="Where the companies are" icon="map-outline" subtitle="Tap a state to see its companies">
              {data.states.map(s => (
                <PressableScale
                  key={s.state ?? 'none'}
                  onPress={() => navigation.navigate('PlatformCompanies', { state: s.state ?? 'none' })}
                  accessibilityRole="button"
                  accessibilityLabel={`${s.state ?? 'No location yet'}: ${s.companies} companies`}
                >
                  <MeterRow
                    label={s.state ?? 'No location yet'}
                    value={s.companies}
                    max={mostCompanies}
                    color={s.state ? theme.colors.primary : theme.colors.textFaint}
                    display={`${s.companies} ${s.companies === 1 ? 'company' : 'companies'} · ${s.staff} staff · ${formatCompactCurrency(s.revenue)}`}
                  />
                  {s.cities.length ? <Text style={styles.cities}>{s.cities.map(c => (c.companies > 1 ? `${c.city} (${c.companies})` : c.city)).join(', ')}</Text> : null}
                </PressableScale>
              ))}
              {data.states.length === 0 ? <Text style={styles.cities}>No companies yet.</Text> : null}
            </Panel>

            <Panel title="What they created" icon="albums-outline" subtitle="All companies together">
              <View style={styles.counts}>
                {(
                  [
                    ['Customers', data.records.customers],
                    ['Leads', data.records.leads],
                    ['Deals', data.records.deals],
                    ['Deals won', data.records.dealsWon],
                    ['Quotations', data.records.quotations],
                    ['Invoices', data.records.invoices],
                    ['Tasks', data.records.tasks],
                    ['Teams', data.records.teams],
                  ] as const
                ).map(([label, value]) => (
                  <View key={label} style={styles.count}>
                    <Text style={styles.countValue}>{value.toLocaleString('en-IN')}</Text>
                    <Text style={styles.countLabel}>{label}</Text>
                  </View>
                ))}
              </View>
            </Panel>

            <Panel title="Newest companies" icon="sparkles-outline">
              {data.newest.length === 0 ? <ScreenState kind="empty" message="Companies appear here when they register." /> : null}
              {data.newest.map(c => (
                <PressableScale key={c.id} onPress={() => navigation.navigate('PlatformCompany', { id: c.id, name: c.name })} accessibilityRole="button" accessibilityLabel={`Open ${c.name}`} style={styles.row}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.rowTitle}>{c.name}</Text>
                    <Text style={styles.cities}>{`${placeOf(c) ?? 'No location yet'} · joined ${dateOf(c.createdAt)}`}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={theme.colors.textFaint} />
                </PressableScale>
              ))}
            </Panel>
          </ResponsiveGrid>
        </>
      ) : null}
    </PlatformPage>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    notice: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 16, borderRadius: theme.radius.md, backgroundColor: theme.colors.primaryLight, marginBottom: 4 },
    noticeText: { flex: 1, color: theme.colors.text, fontSize: 14.5, fontWeight: '700' },
    cities: { color: theme.colors.textMuted, fontSize: 12, lineHeight: 17, marginTop: -6, marginBottom: 12 },
    counts: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 16 },
    count: { width: '25%', minWidth: 74 },
    countValue: { color: theme.colors.text, fontSize: 19, fontWeight: '800' },
    countLabel: { color: theme.colors.textMuted, fontSize: 12, marginTop: 1 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    rowTitle: { color: theme.colors.text, fontSize: 15, fontWeight: '700', marginBottom: 9 },
  });
