import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { getRevenue, listAccess, listPlanInvoices, type PlanInvoice } from '@/api/platform.api';
import { BarChart } from '@/components/charts/BarChart';
import { Kpi, KpiRow, MeterRow, Panel } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { ScreenState } from '@/components/common/ScreenState';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { StatusBadge } from '@/components/common/StatusBadge';
import { formatCompactCurrency } from '@/components/motion/AnimatedNumber';
import { PressableScale } from '@/components/motion/PressableScale';
import { useResponsive } from '@/hooks/useResponsive';
import type { PlatformStackParamList } from '@/navigation/PlatformNavigator';
import { InvoiceRows, NewInvoiceSheet } from '@/screens/platform/InvoiceParts';
import { longDate, rupees } from '@/screens/platform/PlanParts';
import { Chips, HeaderButton, monthBars, MoreButton, PlatformPage, useLoad, usePagedList } from '@/screens/platform/PlatformKit';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';

type Props = NativeStackScreenProps<PlatformStackParamList, 'PlatformRevenue'>;
type Tab = 'overview' | 'invoices';
type Filter = 'ALL' | PlanInvoice['status'];

/** What the companies pay us. (Their own sales are on the dashboard.) */
export function PlatformRevenueScreen({ navigation, route }: Props) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { isDesktop } = useResponsive();
  const [tab, setTab] = useState<Tab>(route.params?.tab ?? 'overview');
  const [filter, setFilter] = useState<Filter>('ALL');
  const [adding, setAdding] = useState(false);
  const { data: r, error, busy, reload } = useLoad(getRevenue, []);
  const companies = useLoad(listAccess, []);
  const invoices = usePagedList(page => listPlanInvoices({ status: filter === 'ALL' ? undefined : filter, page }), [filter]);
  const refresh = () => {
    reload();
    invoices.reload();
  };
  const most = Math.max(1, ...(r?.byPlan.map(p => p.companies) ?? []));

  return (
    <PlatformPage
      title="Revenue"
      subtitle="What companies pay for their plan"
      icon="trending-up-outline"
      onBack={navigation.goBack}
      right={<HeaderButton icon="add" label="New invoice" text="Invoice" onPress={() => setAdding(true)} />}
      toolbar={
        <View style={styles.tabs}>
          <SegmentedControl<Tab>
            accessibilityLabel="View"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'overview', label: 'Overview' },
              { value: 'invoices', label: 'Invoices' },
            ]}
          />
        </View>
      }
      loaded={Boolean(r)}
      error={error}
      busy={busy}
      onReload={refresh}
    >
      {r && tab === 'overview' ? (
        <>
          <KpiRow>
            <Kpi label="Received in total" value={r.received} money icon="cash-outline" color={theme.colors.success} />
            <Kpi label="Every month" value={r.monthlyRecurring} money icon="repeat-outline" color={theme.colors.primary} hint="before GST" />
            <Kpi label="Not paid yet" value={r.open.total} money icon="hourglass-outline" color={theme.colors.warning} hint={`${r.open.count} invoice${r.open.count === 1 ? '' : 's'}`} />
            <Kpi label="Paying companies" value={r.companies.paying} icon="business-outline" color={theme.colors.accent} hint={`${r.companies.trial} on trial`} />
          </KpiRow>
          <ResponsiveGrid columns={isDesktop ? 2 : 1} gap={14}>
            <Panel title="Money received" icon="bar-chart-outline" subtitle="Last 6 months, with GST">
              <BarChart data={monthBars(r.months)} format={formatCompactCurrency} highlightLast />
            </Panel>
            <Panel title="Companies by plan" icon="pricetags-outline" subtitle={`${r.companies.complimentary} without an end date · ${r.companies.ended} ended`}>
              {r.byPlan.map(p => (
                <MeterRow key={p.plan} label={p.plan} value={p.companies} max={most} color={theme.colors.primary} display={String(p.companies)} />
              ))}
              {r.byPlan.length === 0 ? <Text style={styles.muted}>No company has a running plan.</Text> : null}
            </Panel>
          </ResponsiveGrid>
          <Panel title="Ending in 14 days" icon="alarm-outline" subtitle="A good moment to call them">
            {r.endingSoon.length === 0 ? <Text style={styles.muted}>Nothing ends soon.</Text> : null}
            {r.endingSoon.map(c => (
              <PressableScale key={c.id} onPress={() => navigation.navigate('PlatformCompany', { id: c.id, name: c.name })} accessibilityRole="button" accessibilityLabel={`Open ${c.name}`} style={styles.row}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.name}>{c.name}</Text>
                  <Text style={styles.muted}>{`${c.plan} · ${longDate(c.endsAt)}`}</Text>
                </View>
                <StatusBadge label={c.status === 'TRIAL' ? 'Trial' : 'Paid plan'} tone={c.status === 'TRIAL' ? 'warning' : 'primary'} />
              </PressableScale>
            ))}
          </Panel>
        </>
      ) : null}

      {r && tab === 'invoices' ? (
        <>
          <Chips<Filter>
            label="Status"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'ALL', label: 'All' },
              { value: 'OPEN', label: 'Not paid' },
              { value: 'PAID', label: 'Paid' },
              { value: 'VOID', label: 'Cancelled' },
            ]}
          />
          {invoices.error ? <ScreenState kind="error" message={invoices.error} onRetry={invoices.reload} /> : null}
          {invoices.data?.items.length === 0 ? <ScreenState kind="empty" title="No invoices" message="Invoices you make for companies appear here." /> : null}
          {invoices.data?.items.length ? (
            <Panel title={`${invoices.data.total} invoice${invoices.data.total === 1 ? '' : 's'}`} icon="receipt-outline" subtitle={`${rupees(r.open.total)} not paid yet`}>
              <InvoiceRows items={invoices.data.items} showCompany onChanged={refresh} />
            </Panel>
          ) : null}
          {invoices.data && invoices.hasMore ? <MoreButton shown={invoices.data.items.length} total={invoices.data.total} busy={invoices.loadingMore} onPress={invoices.more} /> : null}
        </>
      ) : null}

      {adding ? (
        <NewInvoiceSheet
          open
          companies={companies.data?.map(c => ({ id: c.id, title: c.name, subtitle: c.plan })) ?? []}
          onClose={() => setAdding(false)}
          onDone={() => {
            setTab('invoices');
            refresh();
          }}
        />
      ) : null}
    </PlatformPage>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    tabs: { maxWidth: 420, width: '100%', marginBottom: 14 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    name: { color: theme.colors.text, fontSize: 14.5, fontWeight: '700' },
    muted: { color: theme.colors.textMuted, fontSize: 13, lineHeight: 18 },
  });
