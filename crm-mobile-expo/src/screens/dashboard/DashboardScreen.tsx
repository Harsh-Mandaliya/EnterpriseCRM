import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { getBriefing, type Briefing } from '@/api/ai.api';
import { getApiErrorMessage } from '@/api/client';
import { getDashboardSummary } from '@/api/dashboard.api';
import {
  describeWork,
  getAttention,
  getReceivables,
  getTeamPerformance,
  getWorkLog,
  workIcon,
  type AttentionItem,
  type Receivables,
  type TeamPerformance,
  type WorkLogEntry,
} from '@/api/insights.api';
import { getSalesReport } from '@/api/reports.api';
import { BarChart } from '@/components/charts/BarChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { Kpi, KpiRow, MeterRow, Panel, type IconName } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { ScreenState } from '@/components/common/ScreenState';
import { HeroHeader } from '@/components/graphics/HeroHeader';
import { formatCompactCurrency } from '@/components/motion/AnimatedNumber';
import { PressableScale } from '@/components/motion/PressableScale';
import { SkeletonCard } from '@/components/motion/Skeleton';
import { useAppSelector } from '@/hooks/useRedux';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { useResponsive } from '@/hooks/useResponsive';
import type { AppStackParamList } from '@/navigation/types';
import { RoleWorkspace } from '@/screens/dashboard/RoleWorkspace';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import type { DashboardSummary, SalesReportRow } from '@/types';

type Props = NativeStackScreenProps<AppStackParamList, 'Dashboard'>;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Good morning" by the device clock. */
export function greeting(now = new Date()): string {
  const h = now.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Last `count` months, oldest first, with 0 for months that had no paid invoices. */
export function lastMonths(rows: SalesReportRow[], count = 6, now = new Date()) {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (count - 1 - i), 1);
    const row = rows.find(r => r.year === d.getFullYear() && r.month === d.getMonth() + 1);
    return { label: MONTHS[d.getMonth()], value: row?.revenue ?? 0 };
  });
}

const ago = (iso: string) => {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
};

const ATTENTION_ICON: Record<AttentionItem['kind'], IconName> = {
  TASK_OVERDUE: 'alarm-outline',
  TASK_DUE_TODAY: 'today-outline',
  INVOICE_OVERDUE: 'receipt-outline',
  DEAL_OVERDUE: 'git-branch-outline',
  LEAD_STALE: 'person-outline',
  EVENT_SOON: 'calendar-outline',
};

interface Data {
  summary: DashboardSummary | null;
  money: Receivables | null;
  revenue: SalesReportRow[];
  attention: AttentionItem[];
  team: TeamPerformance | null;
  work: WorkLogEntry[];
  briefing: Briefing | null;
}

/**
 * Owner home: today, the money, the pipeline, what needs attention,
 * how the team is doing and who did what — then the owner workspace.
 * Every block loads on its own, so one slow report never blanks the page.
 */
export function DashboardScreen({ navigation }: Props) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const layout = useResponsive();
  const me = useAppSelector(state => state.auth.user);

  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [summary, money, revenue, attention, team, work, briefing] = await Promise.allSettled([
      getDashboardSummary(),
      getReceivables(),
      getSalesReport(6),
      getAttention(),
      getTeamPerformance(30),
      getWorkLog({ days: 7, limit: 8 }),
      getBriefing(),
    ]);
    const value = <T,>(r: PromiseSettledResult<T>, fallback: T) => (r.status === 'fulfilled' ? r.value : fallback);
    if (summary.status === 'rejected' && money.status === 'rejected') {
      setError(getApiErrorMessage(summary.reason, 'Could not load the dashboard.'));
      return;
    }
    setData({
      summary: value(summary, null),
      money: value(money, null),
      revenue: value(revenue, []),
      attention: value(attention, { items: [], counts: {} }).items,
      team: value(team, null),
      work: value(work, []),
      briefing: value(briefing, null),
    });
    setError(null);
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useRefreshOnFocus(load);

  const months = useMemo(() => lastMonths(data?.revenue ?? []), [data?.revenue]);
  const urgent = (data?.attention ?? []).filter(a => a.severity === 'high').length;
  const firstName = me?.name?.split(' ')[0] ?? 'there';
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

  const header = (
    <HeroHeader
      title={`${greeting()}, ${firstName}`}
      subtitle={`${me?.company?.name ?? 'Your company'} · ${today}`}
      icon="speedometer-outline"
      right={
        <View style={styles.headerBtns}>
          <PressableScale onPress={() => navigation.navigate('NotificationList')} accessibilityRole="button" accessibilityLabel={`Alerts, ${urgent} urgent`} style={styles.headerBtn}>
            <Ionicons name="notifications-outline" size={18} color={theme.colors.onPrimary} />
            {urgent ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{urgent > 9 ? '9+' : urgent}</Text>
              </View>
            ) : null}
          </PressableScale>
          <PressableScale onPress={() => navigation.navigate('Profile')} accessibilityRole="button" accessibilityLabel="My profile" style={styles.headerBtn}>
            <Ionicons name="person-outline" size={18} color={theme.colors.onPrimary} />
          </PressableScale>
        </View>
      }
    />
  );

  if (!data) {
    return (
      <View style={styles.screen}>
        {header}
        <View style={[styles.content, { paddingHorizontal: layout.gutter }]}>
          {error ? <ScreenState kind="error" message={error} onRetry={load} /> : [0, 1, 2].map(i => <SkeletonCard key={i} lines={3} />)}
        </View>
      </View>
    );
  }

  const { summary, money, team, work, briefing } = data;
  const attention = data.attention.slice(0, 5);
  const topCustomers = summary?.topCustomers ?? [];
  const topValue = Math.max(1, ...topCustomers.map(c => c.totalRevenue));
  const members = [...(team?.members ?? [])].sort((a, b) => b.deals.wonValue - a.deals.wonValue).slice(0, 5);
  const maxWon = Math.max(1, ...members.map(m => m.deals.wonValue));
  const tone = (s: AttentionItem['severity']) => (s === 'high' ? theme.colors.danger : s === 'medium' ? theme.colors.warning : theme.colors.info);

  return (
    <View style={styles.screen}>
      {header}
      <ScrollView
        contentContainerStyle={[styles.content, { paddingHorizontal: layout.gutter, maxWidth: layout.maxWidth }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={theme.colors.primary}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
      >
        {/* ---------- today ---------- */}
        <PressableScale onPress={() => navigation.navigate('Pipeline')} accessibilityRole="button" accessibilityLabel="Today's sales. Open the pipeline" style={styles.today}>
          <View style={styles.todayIcon}>
            <Ionicons name="sunny-outline" size={20} color={theme.colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.todayLabel}>Today’s sales</Text>
            <Text style={styles.todayValue}>{formatCompactCurrency(summary?.todaysSales.total ?? 0)}</Text>
            <Text style={styles.todayMeta}>
              {summary?.todaysSales.orderCount ?? 0} deal(s) won · {summary?.todaysVisits ?? 0} actions logged today · {urgent} urgent item(s)
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={theme.colors.textMuted} />
        </PressableScale>

        <Text style={styles.section}>Business overview</Text>
        <KpiRow>
          <Kpi label="Won this month" value={summary?.monthlySales.total ?? 0} money icon="trophy-outline" color={theme.colors.success} hint={`${summary?.monthlySales.orderCount ?? 0} deal(s)`} />
          <Kpi label="Money owed" value={money?.totals.outstanding ?? 0} money icon="wallet-outline" color={theme.colors.warning} hint={money?.totals.overdue ? `${formatCompactCurrency(money.totals.overdue)} overdue` : undefined} />
          <Kpi label="Open pipeline" value={summary?.pipeline.expectedRevenue ?? 0} money icon="git-branch-outline" color={theme.colors.info} hint={`${summary?.pipeline.openOpportunityCount ?? 0} open deal(s)`} />
          <Kpi label="Collected" value={money?.totals.collectionRate ?? 0} suffix="%" icon="checkmark-done-outline" color={theme.colors.primary} hint="of all invoiced" />
        </KpiRow>

        {briefing ? (
          <PressableScale onPress={() => navigation.navigate('AiCenter')} accessibilityRole="button" accessibilityLabel="AI briefing. Open the AI Center" style={styles.briefing}>
            <View style={styles.briefingHead}>
              <Ionicons name="sparkles-outline" size={16} color={theme.colors.accent} />
              <Text style={styles.briefingTitle}>AI briefing</Text>
            </View>
            <Text style={styles.briefingText}>{briefing.headline}</Text>
            {briefing.points.slice(0, 3).map((p, i) => (
              <Text key={i} style={styles.briefingPoint} numberOfLines={2}>
                • {p.text}
              </Text>
            ))}
          </PressableScale>
        ) : null}

        <Text style={styles.section}>Money & sales</Text>
        <ResponsiveGrid>
          <Panel title="Revenue — last 6 months" icon="bar-chart-outline" subtitle="Paid invoices · hover or touch a bar" action={{ label: 'Reports', onPress: () => navigation.navigate('Reports') }}>
            <BarChart data={months} format={formatCompactCurrency} highlightLast />
          </Panel>

          <Panel title="Money owed by age" icon="time-outline" subtitle={money ? `${formatCompactCurrency(money.totals.outstanding)} outstanding on ${money.totals.invoiceCount} invoice(s)` : 'Receivables'} action={{ label: 'Invoices', onPress: () => navigation.navigate('InvoiceList') }}>
            {money && money.totals.outstanding > 0 ? (
              <DonutChart
                centerValue={formatCompactCurrency(money.totals.outstanding)}
                centerLabel="owed"
                format={formatCompactCurrency}
                data={[
                  { label: 'Not yet due', value: money.aging.current, color: theme.colors.success },
                  { label: '1–30 days', value: money.aging.d1_30, color: theme.colors.info },
                  { label: '31–60 days', value: money.aging.d31_60, color: theme.colors.warning },
                  { label: '61–90 days', value: money.aging.d61_90, color: theme.colors.accent },
                  { label: '90+ days', value: money.aging.d90plus, color: theme.colors.danger },
                ].filter(s => s.value > 0)}
              />
            ) : (
              <Text style={styles.empty}>Nothing is owed right now.</Text>
            )}
          </Panel>

          <Panel title="Top customers" icon="star-outline" subtitle="By value of deals won" action={{ label: 'Customers', onPress: () => navigation.navigate('CustomerList') }}>
            {topCustomers.length === 0 ? (
              <Text style={styles.empty}>No deals won yet.</Text>
            ) : (
              topCustomers.slice(0, 5).map((c, i) => (
                <PressableScale key={c.customerId} onPress={() => navigation.navigate('CustomerDetail', { customerId: c.customerId, customerName: c.customerName })} accessibilityRole="button" style={styles.row}>
                  <View style={styles.rank}>
                    <Text style={styles.rankText}>{i + 1}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {c.customerName}
                    </Text>
                    <View style={styles.track}>
                      <View style={[styles.fill, { width: `${(c.totalRevenue / topValue) * 100}%` }]} />
                    </View>
                  </View>
                  <Text style={styles.rowValue}>{formatCompactCurrency(c.totalRevenue)}</Text>
                </PressableScale>
              ))
            )}
          </Panel>

          <Panel title="Needs attention" icon="alert-circle-outline" subtitle={`${data.attention.length} item(s) · ${urgent} urgent`} action={{ label: 'All alerts', onPress: () => navigation.navigate('NotificationList') }}>
            {attention.length === 0 ? (
              <View style={styles.allGood}>
                <Ionicons name="checkmark-done-outline" size={22} color={theme.colors.success} />
                <Text style={styles.empty}>Nothing needs attention. All up to date.</Text>
              </View>
            ) : (
              attention.map(a => (
                <View key={a.id} style={styles.row}>
                  <View style={[styles.dotIcon, { backgroundColor: `${tone(a.severity)}1F` }]}>
                    <Ionicons name={ATTENTION_ICON[a.kind]} size={15} color={tone(a.severity)} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {a.title}
                    </Text>
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {a.detail}
                      {a.owner ? ` · ${a.owner}` : ''}
                    </Text>
                  </View>
                </View>
              ))
            )}
          </Panel>
        </ResponsiveGrid>

        <Text style={styles.section}>Team</Text>
        <ResponsiveGrid>
          <Panel title="Team performance" icon="people-outline" subtitle={team ? `Last ${team.days} days · ${formatCompactCurrency(team.totals.wonValue)} won · ${team.totals.tasksCompleted} tasks done` : 'Last 30 days'} action={{ label: 'Details', onPress: () => navigation.navigate('TeamActivity') }}>
            {members.length === 0 ? (
              <Text style={styles.empty}>No team activity yet.</Text>
            ) : (
              members.map(m => (
                <View key={m.user.id}>
                  <MeterRow
                    label={`${m.user.name} · ${m.user.role.charAt(0)}${m.user.role.slice(1).toLowerCase()}`}
                    value={m.deals.wonValue}
                    max={maxWon}
                    color={theme.colors.primary}
                    display={`${formatCompactCurrency(m.deals.wonValue)} won`}
                  />
                  <Text style={styles.memberMeta}>
                    {m.deals.open} open deal(s) · {m.tasks.completed} task(s) done
                    {m.tasks.overdue ? ` · ${m.tasks.overdue} overdue` : ''}
                  </Text>
                </View>
              ))
            )}
          </Panel>

          <Panel title="Recent activity" icon="pulse-outline" subtitle="Who did what · last 7 days" action={{ label: 'Work log', onPress: () => navigation.navigate('TeamActivity') }}>
            {work.length === 0 ? (
              <Text style={styles.empty}>Nothing recorded this week.</Text>
            ) : (
              work.slice(0, 6).map(w => (
                <View key={w.id} style={styles.row}>
                  <View style={[styles.dotIcon, { backgroundColor: theme.colors.primaryLight }]}>
                    <Ionicons name={workIcon(w.action) as IconName} size={15} color={theme.colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {w.actor?.name ?? 'Someone'}
                    </Text>
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {describeWork(w)}
                    </Text>
                  </View>
                  <Text style={styles.when}>{ago(w.at)}</Text>
                </View>
              ))
            )}
          </Panel>
        </ResponsiveGrid>

        <RoleWorkspace navigation={navigation} />
      </ScrollView>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.colors.background },
    content: { paddingTop: 16, paddingBottom: 60, width: '100%', alignSelf: 'center' },
    headerBtns: { flexDirection: 'row', gap: 8 },
    headerBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
    badge: { position: 'absolute', top: -3, right: -3, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.danger },
    badgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
    today: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: 14 },
    todayIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primaryLight },
    todayLabel: { color: theme.colors.textMuted, fontSize: 12, fontWeight: '700' },
    todayValue: { color: theme.colors.text, fontSize: 24, fontWeight: '800', marginTop: 2 },
    todayMeta: { color: theme.colors.textMuted, fontSize: 12, marginTop: 2 },
    section: { color: theme.colors.textMuted, fontSize: 12, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase', marginTop: 18, marginBottom: 10 },
    briefing: { marginTop: 14, backgroundColor: theme.colors.accentSoft, borderRadius: theme.radius.lg, padding: 14, gap: 4 },
    briefingHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    briefingTitle: { color: theme.colors.accent, fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 },
    briefingText: { color: theme.colors.text, fontSize: 14, fontWeight: '700', marginTop: 2 },
    briefingPoint: { color: theme.colors.textSecondary, fontSize: 12.5 },
    empty: { color: theme.colors.textMuted, fontSize: 13, paddingVertical: 6 },
    allGood: { alignItems: 'center', gap: 4, paddingVertical: 10 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    rowTitle: { color: theme.colors.text, fontSize: 13.5, fontWeight: '700' },
    rowMeta: { color: theme.colors.textMuted, fontSize: 12, marginTop: 2 },
    rowValue: { color: theme.colors.text, fontSize: 13.5, fontWeight: '800' },
    rank: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primaryLight },
    rankText: { color: theme.colors.primary, fontSize: 12, fontWeight: '800' },
    track: { height: 6, borderRadius: 3, backgroundColor: theme.colors.surfaceAlt, marginTop: 5, overflow: 'hidden' },
    fill: { height: '100%', borderRadius: 3, backgroundColor: theme.colors.primary },
    dotIcon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
    when: { color: theme.colors.textFaint, fontSize: 11 },
    memberMeta: { color: theme.colors.textMuted, fontSize: 11.5, marginTop: -8, marginBottom: 10 },
  });
}
