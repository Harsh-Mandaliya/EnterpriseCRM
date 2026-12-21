import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { getApiErrorMessage } from '@/api/client';
import { getManagerDashboardSummary } from '@/api/dashboard.api';
import { getAttention, getTeamPerformance, getWorkLog } from '@/api/insights.api';
import { listOpportunities } from '@/api/opportunities.api';
import { getTargets, getTeamAttendance, listLeave } from '@/api/work.api';
import { Kpi, KpiRow, Panel } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { formatCompactCurrency } from '@/components/motion/AnimatedNumber';
import { useAppSelector } from '@/hooks/useRedux';
import type { AppStackParamList } from '@/navigation/types';
import { ActivityPanel, AttentionPanel, DashboardPage, PipelinePanel, SectionTitle, settled, TargetsPanel, TeamPanel, TodayCard } from '@/screens/dashboard/DashboardKit';
import { RoleWorkspace } from '@/screens/dashboard/RoleWorkspace';
import { summarizeStages } from '@/screens/pipeline/pipelineMath';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import { useModules } from '@/utils/modules';
import type { Theme } from '@/theme/types';

type Props = NativeStackScreenProps<AppStackParamList, 'ManagerDashboard'>;

async function loadManager() {
  const [summary, deals, targets, team, attendance, leave, attention, work] = await Promise.allSettled([
    getManagerDashboardSummary(),
    listOpportunities(),
    getTargets(),
    getTeamPerformance(30),
    getTeamAttendance(),
    listLeave(),
    getAttention(),
    getWorkLog({ days: 7, limit: 8 }),
  ]);
  if (summary.status === 'rejected') throw new Error(getApiErrorMessage(summary.reason, 'Could not load the dashboard.'));
  return {
    summary: summary.value,
    stages: summarizeStages(settled(deals, [])),
    targets: settled(targets, null),
    team: settled(team, null),
    attendance: settled(attendance, null),
    leave: settled(leave, []),
    attention: settled(attention, { items: [], counts: {} }).items,
    work: settled(work, []),
  };
}

/**
 * Manager home: the team's month against target, its pipeline, who is
 * in and what to approve, then performance and the workspace. Every
 * figure is the manager's own work plus their team's (server scope).
 */
export function ManagerDashboardScreen({ navigation }: Props) {
  const has = useModules();
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const meId = useAppSelector(state => state.auth.user?.id);

  return (
    <DashboardPage navigation={navigation} icon="people-outline" roleLabel="Manager" load={loadManager} urgent={d => d.attention.filter(a => a.severity === 'high').length}>
      {({ summary, stages, targets, team, attendance, leave, attention, work }) => {
        const pending = leave.filter(l => l.status === 'PENDING' && l.userId !== meId);
        const total = targets?.total;
        return (
          <>
            {has('targets') ? (
              <TodayCard
                icon="flag-outline"
                label="Team this month"
                value={`${formatCompactCurrency(total?.achieved ?? 0)} won`}
                meta={total?.target ? `${total.percent}% of the ${formatCompactCurrency(total.target)} target · ${pending.length} approval(s) waiting` : `No team target set yet · ${pending.length} approval(s) waiting`}
                progress={total?.target ? total.percent : null}
                onPress={() => navigation.navigate('Targets')}
              />
            ) : null}

            <SectionTitle>Team overview</SectionTitle>
            <KpiRow>
              {has('leads') ? (
                <Kpi label="Team leads" value={summary.teamLeads} icon="person-add-outline" color={theme.colors.info} />
              ) : null}
              {has('deals') ? (
                <Kpi label="Open pipeline" value={summary.pipelineRevenue} money icon="git-branch-outline" color={theme.colors.primary} hint={`${summary.openDeals} open deal(s)`} />
              ) : null}
              {has('deals') ? (
                <Kpi label="Won (all time)" value={summary.totalWonRevenue} money icon="trophy-outline" color={theme.colors.success} hint={`${summary.wonDeals} deal(s)`} />
              ) : null}
              <Kpi label="Pending tasks" value={summary.pendingTasks} icon="checkbox-outline" color={summary.pendingTasks ? theme.colors.warning : theme.colors.textMuted} hint={`${summary.todaysActivities} logged today`} />
            </KpiRow>

            <SectionTitle>Sales</SectionTitle>
            <ResponsiveGrid>
              {has('targets') ? (
                <TargetsPanel rows={targets?.rows ?? []} title="Team targets" onMore={() => navigation.navigate('Targets')} />
              ) : null}
              {has('deals') ? (
                <PipelinePanel stages={stages} title="Team pipeline by stage" onMore={() => navigation.navigate('Pipeline')} />
              ) : null}
            </ResponsiveGrid>

            <SectionTitle>People</SectionTitle>
            <ResponsiveGrid>
              {has('attendance') ? (
                <Panel
                  title="Who is in today"
                  icon="finger-print-outline"
                  subtitle={attendance ? `${attendance.summary.present} in · ${attendance.summary.leave} on leave · ${attendance.summary.absent} not in` : 'Attendance'}
                  action={{ label: pending.length ? `Approvals (${pending.length})` : 'Attendance', onPress: () => navigation.navigate('Attendance', { tab: pending.length ? 'approvals' : 'team' }) }}
                >
                  {(attendance?.members ?? []).map(m => {
                    const tone = m.status === 'PRESENT' ? theme.colors.success : m.status === 'HALF_DAY' ? theme.colors.warning : m.status === 'LEAVE' ? theme.colors.info : theme.colors.danger;
                    const label = m.status === 'PRESENT' ? 'In' : m.status === 'HALF_DAY' ? 'Half day' : m.status === 'LEAVE' ? 'On leave' : 'Not in';
                    return (
                      <View key={m.userId} style={styles.row}>
                        <View style={[styles.dot, { backgroundColor: tone }]} />
                        <Text style={styles.rowTitle} numberOfLines={1}>
                          {m.name}
                        </Text>
                        <Text style={[styles.tag, { color: tone, backgroundColor: `${tone}1F` }]}>{label}</Text>
                      </View>
                    );
                  })}
                </Panel>
              ) : null}
              {has('reports') ? (
                <TeamPanel team={team} onMore={() => navigation.navigate('TeamActivity')} />
              ) : null}
              <AttentionPanel items={attention} onMore={() => navigation.navigate('NotificationList')} />
              <ActivityPanel work={work} title="Team activity" onMore={() => navigation.navigate('TeamActivity')} />
            </ResponsiveGrid>

            <RoleWorkspace navigation={navigation} />
          </>
        );
      }}
    </DashboardPage>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    dot: { width: 8, height: 8, borderRadius: 4 },
    rowTitle: { flex: 1, color: theme.colors.text, fontSize: 13.5, fontWeight: '700' },
    tag: { fontSize: 10, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, overflow: 'hidden' },
  });
}
