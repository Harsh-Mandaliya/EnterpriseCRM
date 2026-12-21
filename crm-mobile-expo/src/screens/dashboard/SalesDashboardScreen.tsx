import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { getApiErrorMessage } from '@/api/client';
import { getSalesDashboardSummary } from '@/api/dashboard.api';
import { getAttention, getReceivables, getWorkLog } from '@/api/insights.api';
import { listOpportunities } from '@/api/opportunities.api';
import { getTargets } from '@/api/work.api';
import { Kpi, KpiRow } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { formatCompactCurrency } from '@/components/motion/AnimatedNumber';
import { useAppSelector } from '@/hooks/useRedux';
import type { AppStackParamList } from '@/navigation/types';
import { ActivityPanel, AttentionPanel, DashboardPage, MoneyOwedPanel, PipelinePanel, SectionTitle, settled, TodayCard, TopCustomersPanel } from '@/screens/dashboard/DashboardKit';
import { RoleWorkspace } from '@/screens/dashboard/RoleWorkspace';
import { pipelineKpis, summarizeStages } from '@/screens/pipeline/pipelineMath';
import { useTheme } from '@/theme/ThemeProvider';
import { useModules } from '@/utils/modules';

type Props = NativeStackScreenProps<AppStackParamList, 'SalesDashboard'>;

async function loadSales() {
  const [summary, deals, targets, attention, money, work] = await Promise.allSettled([
    getSalesDashboardSummary(),
    listOpportunities(),
    getTargets(),
    getAttention(),
    getReceivables(),
    getWorkLog({ days: 7, limit: 8 }),
  ]);
  if (summary.status === 'rejected') throw new Error(getApiErrorMessage(summary.reason, 'Could not load the dashboard.'));
  const list = settled(deals, []);
  return {
    summary: summary.value,
    deals: list,
    stages: summarizeStages(list),
    kpis: pipelineKpis(list),
    targets: settled(targets, null),
    attention: settled(attention, { items: [], counts: {} }).items,
    money: settled(money, null),
    work: settled(work, []),
  };
}

/** Top won customers from the rep's own deals. */
export function wonByCustomer(deals: { stage: string; amount: number; customer?: { id: string; name: string } | null }[]) {
  const map = new Map<string, { id: string; name: string; value: number }>();
  for (const d of deals) {
    if (d.stage !== 'WON' || !d.customer) continue;
    const row = map.get(d.customer.id) ?? { id: d.customer.id, name: d.customer.name, value: 0 };
    row.value += Number(d.amount) || 0;
    map.set(d.customer.id, row);
  }
  return [...map.values()].sort((a, b) => b.value - a.value);
}

/** Sales home: my target, my pipeline, what to chase, my customers — all scoped to me by the server. */
export function SalesDashboardScreen({ navigation }: Props) {
  const has = useModules();
  const theme = useTheme();
  const meId = useAppSelector(state => state.auth.user?.id);

  return (
    <DashboardPage navigation={navigation} icon="trending-up-outline" roleLabel="Sales" load={loadSales} urgent={d => d.attention.filter(a => a.severity === 'high').length}>
      {({ summary, deals, stages, kpis, targets, attention, money, work }) => {
        const mine = targets?.rows.find(r => r.userId === meId) ?? null;
        return (
          <>
            {has('targets') ? (
              <TodayCard
                icon="flag-outline"
                label="My target this month"
                value={`${formatCompactCurrency(mine?.achieved ?? 0)} won`}
                meta={
                  mine?.target
                    ? `${mine.percent}% of ${formatCompactCurrency(mine.target)} · ${mine.target > mine.achieved ? `${formatCompactCurrency(mine.target - mine.achieved)} to go` : 'target met!'}`
                    : 'No target set yet — ask your manager'
                }
                progress={mine?.target ? mine.percent : null}
                onPress={() => navigation.navigate('Targets')}
              />
            ) : null}

            <SectionTitle>My overview</SectionTitle>
            <KpiRow>
              {has('leads') ? (
                <Kpi label="My leads" value={summary.myLeads} icon="person-add-outline" color={theme.colors.info} />
              ) : null}
              {has('deals') ? (
                <Kpi label="Open pipeline" value={summary.pipelineRevenue} money icon="git-branch-outline" color={theme.colors.primary} hint={`${summary.openDeals} open deal(s)`} />
              ) : null}
              {has('deals') ? (
                <Kpi label="Weighted forecast" value={kpis.weightedForecast} money icon="trending-up-outline" color={theme.colors.accent} hint={kpis.winRate === null ? undefined : `win rate ${Math.round(kpis.winRate * 100)}%`} />
              ) : null}
              <Kpi label="Follow-ups due" value={summary.pendingTasks} icon="call-outline" color={summary.pendingTasks ? theme.colors.warning : theme.colors.textMuted} hint={`${summary.todaysActivities} logged today`} />
            </KpiRow>

            <SectionTitle>My sales</SectionTitle>
            <ResponsiveGrid>
              {has('deals') ? (
                <PipelinePanel stages={stages} title="My pipeline by stage" onMore={() => navigation.navigate('Pipeline')} />
              ) : null}
              <AttentionPanel items={attention} onMore={() => navigation.navigate('NotificationList')} />
              {has('deals') ? (
                <TopCustomersPanel
                  customers={wonByCustomer(deals)}
                  onOpen={(customerId, customerName) => navigation.navigate('CustomerDetail', { customerId, customerName })}
                  onMore={() => navigation.navigate('CustomerList')}
                />
              ) : null}
              {has('invoices') ? (
                <MoneyOwedPanel money={money} title="Money my customers owe" onMore={() => navigation.navigate('InvoiceList')} />
              ) : null}
            </ResponsiveGrid>

            <ResponsiveGrid>
              <ActivityPanel work={work} title="My activity" onMore={() => navigation.navigate('TeamActivity')} />
            </ResponsiveGrid>

            <RoleWorkspace navigation={navigation} />
          </>
        );
      }}
    </DashboardPage>
  );
}
