import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { getBriefing } from '@/api/ai.api';
import { getApiErrorMessage } from '@/api/client';
import { getDashboardSummary } from '@/api/dashboard.api';
import { getAttention, getReceivables, getTeamPerformance, getWorkLog } from '@/api/insights.api';
import { getSalesReport } from '@/api/reports.api';
import { Kpi, KpiRow } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { formatCompactCurrency } from '@/components/motion/AnimatedNumber';
import type { AppStackParamList } from '@/navigation/types';
import {
  ActivityPanel,
  AttentionPanel,
  BriefingCard,
  DashboardPage,
  MoneyOwedPanel,
  RevenuePanel,
  SectionTitle,
  settled,
  TeamPanel,
  TodayCard,
  TopCustomersPanel,
} from '@/screens/dashboard/DashboardKit';
import { RoleWorkspace } from '@/screens/dashboard/RoleWorkspace';
import { useTheme } from '@/theme/ThemeProvider';
import { useModules } from '@/utils/modules';

export { greeting, lastMonths } from '@/screens/dashboard/DashboardKit';

type Props = NativeStackScreenProps<AppStackParamList, 'Dashboard'>;

async function loadOwner() {
  const [summary, money, revenue, attention, team, work, briefing] = await Promise.allSettled([
    getDashboardSummary(),
    getReceivables(),
    getSalesReport(6),
    getAttention(),
    getTeamPerformance(30),
    getWorkLog({ days: 7, limit: 8 }),
    getBriefing(),
  ]);
  if (summary.status === 'rejected' && money.status === 'rejected') throw new Error(getApiErrorMessage(summary.reason, 'Could not load the dashboard.'));
  return {
    summary: settled(summary, null),
    money: settled(money, null),
    revenue: settled(revenue, []),
    attention: settled(attention, { items: [], counts: {} }).items,
    team: settled(team, null),
    work: settled(work, []),
    briefing: settled(briefing, null),
  };
}

/** Owner home: today, the money, what needs attention, the team, then the owner workspace. */
export function DashboardScreen({ navigation }: Props) {
  const has = useModules();
  const theme = useTheme();
  return (
    <DashboardPage navigation={navigation} icon="speedometer-outline" roleLabel="Owner" load={loadOwner} urgent={d => d.attention.filter(a => a.severity === 'high').length}>
      {({ summary, money, revenue, attention, team, work, briefing }) => (
        <>
          {has('deals') ? (
            <TodayCard
              icon="sunny-outline"
              label="Today’s sales"
              value={formatCompactCurrency(summary?.todaysSales.total ?? 0)}
              meta={`${summary?.todaysSales.orderCount ?? 0} deal(s) won · ${summary?.todaysVisits ?? 0} actions logged today · ${attention.filter(a => a.severity === 'high').length} urgent item(s)`}
              onPress={() => navigation.navigate('Pipeline')}
            />
          ) : null}

          {has('deals') || has('invoices') ? <SectionTitle>Business overview</SectionTitle> : null}
          <KpiRow>
            {has('deals') ? (
              <Kpi label="Won this month" value={summary?.monthlySales.total ?? 0} money icon="trophy-outline" color={theme.colors.success} hint={`${summary?.monthlySales.orderCount ?? 0} deal(s)`} />
            ) : null}
            {has('invoices') ? (
              <Kpi label="Money owed" value={money?.totals.outstanding ?? 0} money icon="wallet-outline" color={theme.colors.warning} hint={money?.totals.overdue ? `${formatCompactCurrency(money.totals.overdue)} overdue` : undefined} />
            ) : null}
            {has('deals') ? (
              <Kpi label="Open pipeline" value={summary?.pipeline.expectedRevenue ?? 0} money icon="git-branch-outline" color={theme.colors.info} hint={`${summary?.pipeline.openOpportunityCount ?? 0} open deal(s)`} />
            ) : null}
            {has('invoices') ? (
              <Kpi label="Collected" value={money?.totals.collectionRate ?? 0} suffix="%" icon="checkmark-done-outline" color={theme.colors.primary} hint="of all invoiced" />
            ) : null}
          </KpiRow>

          <BriefingCard briefing={briefing} onPress={() => navigation.navigate('AiCenter')} />

          <SectionTitle>Money & sales</SectionTitle>
          <ResponsiveGrid>
            {has('reports') ? (
              <RevenuePanel rows={revenue} onMore={() => navigation.navigate('Reports')} />
            ) : null}
            {has('invoices') ? (
              <MoneyOwedPanel money={money} onMore={() => navigation.navigate('InvoiceList')} />
            ) : null}
            {has('deals') ? (
              <TopCustomersPanel
                customers={(summary?.topCustomers ?? []).map(c => ({ id: c.customerId, name: c.customerName, value: c.totalRevenue }))}
                onOpen={(customerId, customerName) => navigation.navigate('CustomerDetail', { customerId, customerName })}
                onMore={() => navigation.navigate('CustomerList')}
              />
            ) : null}
            <AttentionPanel items={attention} onMore={() => navigation.navigate('NotificationList')} />
          </ResponsiveGrid>

          <SectionTitle>Team</SectionTitle>
          <ResponsiveGrid>
            {has('reports') ? (
              <TeamPanel team={team} onMore={() => navigation.navigate('TeamActivity')} />
            ) : null}
            <ActivityPanel work={work} onMore={() => navigation.navigate('TeamActivity')} />
          </ResponsiveGrid>

          <RoleWorkspace navigation={navigation} />
        </>
      )}
    </DashboardPage>
  );
}
