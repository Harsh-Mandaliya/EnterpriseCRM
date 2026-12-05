import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import type { Briefing } from '@/api/ai.api';
import { describeWork, workIcon, type AttentionItem, type Receivables, type TeamPerformance, type WorkLogEntry } from '@/api/insights.api';
import type { TargetRow } from '@/api/work.api';
import { BarChart } from '@/components/charts/BarChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { FunnelChart } from '@/components/charts/FunnelChart';
import { MeterRow, Panel, type IconName } from '@/components/common/Panel';
import { ScreenState } from '@/components/common/ScreenState';
import { HeroHeader } from '@/components/graphics/HeroHeader';
import { formatCompactCurrency } from '@/components/motion/AnimatedNumber';
import { PressableScale } from '@/components/motion/PressableScale';
import { SkeletonCard } from '@/components/motion/Skeleton';
import { useAppSelector } from '@/hooks/useRedux';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { useResponsive } from '@/hooks/useResponsive';
import { stageColor, stageLabel } from '@/screens/forms/options';
import type { StageSummary } from '@/screens/pipeline/pipelineMath';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import type { SalesReportRow } from '@/types';

/* ============================================================
   Shared building blocks for the five role homes, so every role
   reads the same way: header → today → overview → sections → workspace.
============================================================ */

// Screens pass their typed navigation; the kit only needs navigate().
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Nav = { navigate: (...args: any[]) => void; canGoBack?: () => boolean; goBack?: () => void };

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

export const ago = (iso: string) => {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
};

/** value of a settled promise, or the fallback when it failed. */
export const settled = <T,>(r: PromiseSettledResult<T>, fallback: T): T => (r.status === 'fulfilled' ? r.value : fallback);

/* ---------------- page frame ---------------- */

/**
 * Header, loading / error states, pull to refresh and the responsive
 * content column. `load` returns the page data, or throws when nothing
 * at all could be loaded.
 */
export function DashboardPage<T>({
  navigation,
  icon,
  roleLabel,
  urgent,
  load,
  children,
}: {
  navigation: Nav;
  icon: IconName;
  roleLabel: string;
  urgent?: (data: T) => number;
  load: () => Promise<T>;
  children: (data: T) => ReactNode;
}) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const layout = useResponsive();
  const me = useAppSelector(state => state.auth.user);

  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const run = useCallback(async () => {
    try {
      setData(await load());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the dashboard.');
    }
    // `load` is defined inline by each screen; the first one given is used.
  }, []);

  useEffect(() => {
    run();
  }, [run]);
  useRefreshOnFocus(run);

  const count = data && urgent ? urgent(data) : 0;
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  const back = navigation.canGoBack?.() && navigation.goBack ? navigation.goBack : undefined;

  const header = (
    <HeroHeader
      title={`${greeting()}, ${me?.name?.split(' ')[0] ?? 'there'}`}
      subtitle={`${me?.jobTitle || roleLabel} · ${me?.company?.name ?? ''} · ${today}`}
      icon={icon}
      onBack={back}
      right={
        <View style={styles.headerBtns}>
          <PressableScale onPress={() => navigation.navigate('NotificationList')} accessibilityRole="button" accessibilityLabel={`Alerts${count ? `, ${count} urgent` : ''}`} style={styles.headerBtn}>
            <Ionicons name="notifications-outline" size={18} color={theme.colors.onPrimary} />
            {count ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{count > 9 ? '9+' : count}</Text>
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

  return (
    <View style={styles.screen}>
      {header}
      {!data ? (
        <View style={[styles.content, { paddingHorizontal: layout.gutter, maxWidth: layout.maxWidth }]}>
          {error ? <ScreenState kind="error" message={error} onRetry={run} /> : [0, 1, 2].map(i => <SkeletonCard key={i} lines={3} />)}
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingHorizontal: layout.gutter, maxWidth: layout.maxWidth }]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              tintColor={theme.colors.primary}
              onRefresh={async () => {
                setRefreshing(true);
                await run();
                setRefreshing(false);
              }}
            />
          }
        >
          {children(data)}
        </ScrollView>
      )}
    </View>
  );
}

/* ---------------- small pieces ---------------- */

export function SectionTitle({ children }: { children: string }) {
  const styles = useThemedStyles(makeStyles);
  return <Text style={styles.section}>{children}</Text>;
}

/** The one big line at the top: what matters today. */
export function TodayCard({ icon, label, value, meta, progress, onPress }: { icon: IconName; label: string; value: string; meta: string; progress?: number | null; onPress?: () => void }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <PressableScale onPress={onPress} disabled={!onPress} accessibilityRole="button" accessibilityLabel={`${label}: ${value}. ${meta}`} style={styles.today}>
      <View style={styles.todayRow}>
        <View style={styles.todayIcon}>
          <Ionicons name={icon} size={20} color={theme.colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.todayLabel}>{label}</Text>
          <Text style={styles.todayValue}>{value}</Text>
          <Text style={styles.todayMeta}>{meta}</Text>
        </View>
        {onPress ? <Ionicons name="chevron-forward" size={18} color={theme.colors.textMuted} /> : null}
      </View>
      {progress !== undefined && progress !== null ? (
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.min(100, Math.max(0, progress))}%`, backgroundColor: progress >= 100 ? theme.colors.success : theme.colors.primary }]} />
        </View>
      ) : null}
    </PressableScale>
  );
}

export function BriefingCard({ briefing, onPress }: { briefing: Briefing | null; onPress: () => void }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  if (!briefing) return null;
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel="AI briefing. Open the AI Center" style={styles.briefing}>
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
  );
}

/* ---------------- panels ---------------- */

export function RevenuePanel({ rows, onMore }: { rows: SalesReportRow[]; onMore: () => void }) {
  return (
    <Panel title="Revenue — last 6 months" icon="bar-chart-outline" subtitle="Paid invoices · hover or touch a bar" action={{ label: 'Reports', onPress: onMore }}>
      <BarChart data={lastMonths(rows)} format={formatCompactCurrency} highlightLast />
    </Panel>
  );
}

export function MoneyOwedPanel({ money, title = 'Money owed by age', onMore }: { money: Receivables | null; title?: string; onMore: () => void }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <Panel title={title} icon="time-outline" subtitle={money ? `${formatCompactCurrency(money.totals.outstanding)} outstanding on ${money.totals.invoiceCount} invoice(s)` : 'Receivables'} action={{ label: 'Invoices', onPress: onMore }}>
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
  );
}

const ATTENTION_ICON: Record<AttentionItem['kind'], IconName> = {
  TASK_OVERDUE: 'alarm-outline',
  TASK_DUE_TODAY: 'today-outline',
  INVOICE_OVERDUE: 'receipt-outline',
  DEAL_OVERDUE: 'git-branch-outline',
  LEAD_STALE: 'person-outline',
  EVENT_SOON: 'calendar-outline',
  NOT_CHECKED_IN: 'finger-print-outline',
  TEAM_NOT_IN: 'person-remove-outline',
  LEAVE_PENDING: 'airplane-outline',
};

export function AttentionPanel({ items, onMore }: { items: AttentionItem[]; onMore: () => void }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const urgent = items.filter(a => a.severity === 'high').length;
  const tone = (s: AttentionItem['severity']) => (s === 'high' ? theme.colors.danger : s === 'medium' ? theme.colors.warning : theme.colors.info);
  return (
    <Panel title="Needs attention" icon="alert-circle-outline" subtitle={`${items.length} item(s) · ${urgent} urgent`} action={{ label: 'All alerts', onPress: onMore }}>
      {items.length === 0 ? (
        <View style={styles.allGood}>
          <Ionicons name="checkmark-done-outline" size={22} color={theme.colors.success} />
          <Text style={styles.empty}>Nothing needs attention. All up to date.</Text>
        </View>
      ) : (
        items.slice(0, 5).map(a => (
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
  );
}

export function TopCustomersPanel({ customers, onOpen, onMore }: { customers: { id: string; name: string; value: number }[]; onOpen: (id: string, name: string) => void; onMore: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const top = Math.max(1, ...customers.map(c => c.value));
  return (
    <Panel title="Top customers" icon="star-outline" subtitle="By value of deals won" action={{ label: 'Customers', onPress: onMore }}>
      {customers.length === 0 ? (
        <Text style={styles.empty}>No deals won yet.</Text>
      ) : (
        customers.slice(0, 5).map((c, i) => (
          <PressableScale key={c.id} onPress={() => onOpen(c.id, c.name)} accessibilityRole="button" style={styles.row}>
            <View style={styles.rank}>
              <Text style={styles.rankText}>{i + 1}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle} numberOfLines={1}>
                {c.name}
              </Text>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${(c.value / top) * 100}%` }]} />
              </View>
            </View>
            <Text style={styles.rowValue}>{formatCompactCurrency(c.value)}</Text>
          </PressableScale>
        ))
      )}
    </Panel>
  );
}

export function TeamPanel({ team, title = 'Team performance', onMore }: { team: TeamPerformance | null; title?: string; onMore: () => void }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const members = [...(team?.members ?? [])].sort((a, b) => b.deals.wonValue - a.deals.wonValue).slice(0, 6);
  const max = Math.max(1, ...members.map(m => m.deals.wonValue));
  return (
    <Panel title={title} icon="people-outline" subtitle={team ? `Last ${team.days} days · ${formatCompactCurrency(team.totals.wonValue)} won · ${team.totals.tasksCompleted} tasks done` : 'Last 30 days'} action={{ label: 'Details', onPress: onMore }}>
      {members.length === 0 ? (
        <Text style={styles.empty}>No team activity yet.</Text>
      ) : (
        members.map(m => (
          <View key={m.user.id}>
            <MeterRow
              label={`${m.user.name} · ${m.user.role.charAt(0)}${m.user.role.slice(1).toLowerCase()}`}
              value={m.deals.wonValue}
              max={max}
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
  );
}

export function ActivityPanel({ work, title = 'Recent activity', onMore }: { work: WorkLogEntry[]; title?: string; onMore: () => void }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <Panel title={title} icon="pulse-outline" subtitle="Who did what · last 7 days" action={{ label: 'Work log', onPress: onMore }}>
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
  );
}

/** Open deals by stage as a funnel (count and value per stage). */
export function PipelinePanel({ stages, title = 'Pipeline by stage', onMore }: { stages: StageSummary[]; title?: string; onMore: () => void }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const open = stages.filter(s => s.stage !== 'WON' && s.stage !== 'LOST');
  const total = open.reduce((s, x) => s + x.value, 0);
  return (
    <Panel title={title} icon="git-branch-outline" subtitle={`${open.reduce((s, x) => s + x.count, 0)} open deal(s) · ${formatCompactCurrency(total)}`} action={{ label: 'Pipeline', onPress: onMore }}>
      {total === 0 && open.every(s => s.count === 0) ? (
        <Text style={styles.empty}>No open deals.</Text>
      ) : (
        <FunnelChart steps={open.map(s => ({ label: stageLabel(s.stage), value: s.count, color: stageColor(theme, s.stage), detail: formatCompactCurrency(s.value) }))} />
      )}
    </Panel>
  );
}

/** Monthly target against deals won, per person. */
export function TargetsPanel({ rows, title = 'Sales targets', onMore }: { rows: TargetRow[]; title?: string; onMore: () => void }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const color = (p: number | null) => (p === null ? theme.colors.textMuted : p >= 100 ? theme.colors.success : p >= 60 ? theme.colors.warning : theme.colors.danger);
  return (
    <Panel title={title} icon="flag-outline" subtitle="This month · deals won against target" action={{ label: 'Targets', onPress: onMore }}>
      {rows.length === 0 ? (
        <Text style={styles.empty}>No targets set this month.</Text>
      ) : (
        rows.map(r => (
          <MeterRow
            key={r.userId}
            label={r.name}
            value={r.achieved}
            max={Math.max(r.target, r.achieved, 1)}
            color={color(r.percent)}
            display={`${formatCompactCurrency(r.achieved)} of ${r.target ? formatCompactCurrency(r.target) : 'no target'}${r.percent === null ? '' : ` · ${r.percent}%`}`}
          />
        ))
      )}
    </Panel>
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
    today: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: 14 },
    todayRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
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
    track: { height: 6, borderRadius: 3, backgroundColor: theme.colors.surfaceAlt, marginTop: 8, overflow: 'hidden' },
    fill: { height: '100%', borderRadius: 3, backgroundColor: theme.colors.primary },
    dotIcon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
    when: { color: theme.colors.textFaint, fontSize: 11 },
    memberMeta: { color: theme.colors.textMuted, fontSize: 11.5, marginTop: -8, marginBottom: 10 },
  });
}
