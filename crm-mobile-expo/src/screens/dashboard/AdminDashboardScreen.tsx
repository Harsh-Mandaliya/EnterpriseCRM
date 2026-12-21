import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { getApiErrorMessage } from '@/api/client';
import { getAdminDashboardSummary } from '@/api/dashboard.api';
import { getAttention, getReceivables, getWorkLog } from '@/api/insights.api';
import { getSalesReport } from '@/api/reports.api';
import { getTeamAttendance, listLeave } from '@/api/work.api';
import { DonutChart } from '@/components/charts/DonutChart';
import { ActionButton, Kpi, KpiRow, Panel } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { useAppSelector } from '@/hooks/useRedux';
import type { AppStackParamList } from '@/navigation/types';
import { ActivityPanel, AttentionPanel, DashboardPage, MoneyOwedPanel, RevenuePanel, SectionTitle, settled, TodayCard } from '@/screens/dashboard/DashboardKit';
import { RoleWorkspace } from '@/screens/dashboard/RoleWorkspace';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import { useModules } from '@/utils/modules';
import type { Theme } from '@/theme/types';

type Props = NativeStackScreenProps<AppStackParamList, 'AdminDashboard'>;

async function loadAdmin() {
  const [summary, attendance, leave, attention, money, revenue, work] = await Promise.allSettled([
    getAdminDashboardSummary(),
    getTeamAttendance(),
    listLeave(),
    getAttention(),
    getReceivables(),
    getSalesReport(6),
    getWorkLog({ days: 7, limit: 8 }),
  ]);
  if (summary.status === 'rejected') throw new Error(getApiErrorMessage(summary.reason, 'Could not load the dashboard.'));
  return {
    summary: summary.value,
    attendance: settled(attendance, null),
    leave: settled(leave, []),
    attention: settled(attention, { items: [], counts: {} }).items,
    money: settled(money, null),
    revenue: settled(revenue, []),
    work: settled(work, []),
  };
}

/** Admin home: people and access first, then operations (attendance, approvals, money) and the workspace. */
export function AdminDashboardScreen({ navigation }: Props) {
  const has = useModules();
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const meId = useAppSelector(state => state.auth.user?.id);

  return (
    <DashboardPage navigation={navigation} icon="shield-checkmark-outline" roleLabel="Admin" load={loadAdmin} urgent={d => d.attention.filter(a => a.severity === 'high').length}>
      {({ summary, attendance, leave, attention, money, revenue, work }) => {
        const pending = leave.filter(l => l.status === 'PENDING' && l.userId !== meId);
        const present = attendance?.summary.present ?? 0;
        const total = attendance?.summary.total ?? summary.activeUsers;
        const others = Math.max(0, summary.totalUsers - summary.managerUsers - summary.salesUsers - summary.employeeUsers);
        return (
          <>
            {has('attendance') ? (
              <TodayCard
                icon="finger-print-outline"
                label="People in today"
                value={`${present} of ${total}`}
                meta={`${attendance?.summary.leave ?? 0} on leave · ${attendance?.summary.absent ?? 0} not in yet · ${pending.length} leave request(s) waiting`}
                progress={total ? (present / total) * 100 : null}
                onPress={() => navigation.navigate('Attendance', { tab: 'team' })}
              />
            ) : null}

            <SectionTitle>Company overview</SectionTitle>
            <KpiRow>
              <Kpi label="Active users" value={summary.activeUsers} icon="people-outline" color={theme.colors.primary} hint={`of ${summary.totalUsers} total`} />
              {has('leads') ? (
                <Kpi label="Open leads" value={summary.openLeads} icon="person-add-outline" color={theme.colors.info} />
              ) : null}
              {has('deals') ? (
                <Kpi label="Open pipeline" value={summary.pipelineRevenue} money icon="git-branch-outline" color={theme.colors.success} hint={`${summary.openDeals} open deal(s)`} />
              ) : null}
              <Kpi label="Pending tasks" value={summary.pendingTasks} icon="checkbox-outline" color={summary.pendingTasks ? theme.colors.warning : theme.colors.textMuted} />
            </KpiRow>

            <SectionTitle>People & access</SectionTitle>
            <ResponsiveGrid>
              <Panel title="Team by role" icon="people-circle-outline" subtitle={`${summary.totalUsers} people · ${summary.totalUsers - summary.activeUsers} inactive`} action={{ label: 'Manage', onPress: () => navigation.navigate('UserManagement') }}>
                <DonutChart
                  centerValue={String(summary.totalUsers)}
                  centerLabel="people"
                  data={[
                    { label: 'Managers', value: summary.managerUsers, color: theme.colors.info },
                    { label: 'Sales', value: summary.salesUsers, color: theme.colors.success },
                    { label: 'Employees', value: summary.employeeUsers, color: theme.colors.warning },
                    { label: 'Owner & admins', value: others, color: theme.colors.primary },
                  ].filter(s => s.value > 0)}
                />
              </Panel>

              {has('attendance') ? (
                <Panel title="Leave waiting for a decision" icon="shield-checkmark-outline" subtitle={`${pending.length} request(s)`} action={{ label: 'Approvals', onPress: () => navigation.navigate('Attendance', { tab: 'approvals' }) }}>
                  {pending.length === 0 ? (
                    <Text style={styles.empty}>Nothing waiting. You are up to date.</Text>
                  ) : (
                    pending.slice(0, 4).map(l => (
                      <View key={l.id} style={styles.row}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.rowTitle}>{l.user?.name ?? 'Someone'}</Text>
                          <Text style={styles.rowMeta} numberOfLines={1}>
                            {l.fromDate} to {l.toDate} · {l.days} day(s) · {l.reason}
                          </Text>
                        </View>
                      </View>
                    ))
                  )}
                  <View style={{ marginTop: 10 }}>
                    <ActionButton label="Roles & permissions" icon="key-outline" variant="outline" onPress={() => navigation.navigate('RolesPermissions')} />
                  </View>
                </Panel>
              ) : null}
            </ResponsiveGrid>

            <SectionTitle>Operations</SectionTitle>
            <ResponsiveGrid>
              <AttentionPanel items={attention} onMore={() => navigation.navigate('NotificationList')} />
              {has('invoices') ? (
                <MoneyOwedPanel money={money} onMore={() => navigation.navigate('InvoiceList')} />
              ) : null}
              {has('reports') ? (
                <RevenuePanel rows={revenue} onMore={() => navigation.navigate('Reports')} />
              ) : null}
              <ActivityPanel work={work} onMore={() => navigation.navigate('TeamActivity')} />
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
    empty: { color: theme.colors.textMuted, fontSize: 13, paddingVertical: 6 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    rowTitle: { color: theme.colors.text, fontSize: 13.5, fontWeight: '700' },
    rowMeta: { color: theme.colors.textMuted, fontSize: 12, marginTop: 2 },
  });
}
