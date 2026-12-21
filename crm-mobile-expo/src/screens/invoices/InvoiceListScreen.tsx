import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { listInvoices } from '@/api/invoices.api';
import { ActionButton, Kpi, KpiRow } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { ScreenState } from '@/components/common/ScreenState';
import { StatusBadge, type BadgeTone } from '@/components/common/StatusBadge';
import { PressableScale } from '@/components/motion/PressableScale';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import type { AppStackParamList } from '@/navigation/types';
import { Chips, dateOf, HeaderButton, PlatformPage, SearchBox, useLoad } from '@/screens/platform/PlatformKit';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import type { Invoice, InvoiceStatus } from '@/types';
import { useCan } from '@/utils/permissions';

type Props = NativeStackScreenProps<AppStackParamList, 'InvoiceList'>;

const STATUS: Record<InvoiceStatus, { label: string; tone: BadgeTone }> = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  PENDING: { label: 'Due', tone: 'warning' },
  OVERDUE: { label: 'Overdue', tone: 'danger' },
  PAID: { label: 'Paid', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};
type Filter = InvoiceStatus | 'ALL';
const FILTERS = [{ value: 'ALL' as Filter, label: 'All' }, ...(Object.keys(STATUS) as InvoiceStatus[]).map(value => ({ value: value as Filter, label: STATUS[value].label }))];

const amount = (value: number) => `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const sum = (list: Invoice[]) => list.reduce((total, i) => total + i.total, 0);

/** Bills to customers: find one, open it, record a payment. */
export function InvoiceListScreen({ navigation }: Props) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const canCreate = useCan('invoice.create');
  const canRecord = useCan('payment.record');
  const { data, error, busy, reload } = useLoad(() => listInvoices(), []);
  useRefreshOnFocus(reload);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('ALL');

  const all = data ?? [];
  const text = query.trim().toLowerCase();
  const shown = all.filter(i => (filter === 'ALL' || i.status === filter) && `${i.invoiceNumber} ${i.customer?.name ?? ''}`.toLowerCase().includes(text));
  const of = (...statuses: InvoiceStatus[]) => all.filter(i => statuses.includes(i.status));

  return (
    <PlatformPage
      title="Invoices"
      subtitle={data ? `${data.length} invoice${data.length === 1 ? '' : 's'}` : undefined}
      icon="receipt-outline"
      right={canCreate ? <HeaderButton icon="add" label="New invoice" text="Invoice" onPress={() => navigation.navigate('InvoiceForm')} /> : undefined}
      toolbar={
        <>
          <SearchBox value={query} onChange={setQuery} placeholder="Search invoice number or customer" />
          <Chips label="Status" options={FILTERS} value={filter} onChange={setFilter} />
        </>
      }
      loaded={Boolean(data)}
      error={error}
      busy={busy}
      onReload={reload}
    >
      <KpiRow>
        <Kpi sixth label="Billed" value={sum(of('PENDING', 'OVERDUE', 'PAID'))} money icon="receipt-outline" color={theme.colors.primary} />
        <Kpi sixth label="Waiting for payment" value={sum(of('PENDING', 'OVERDUE'))} money icon="hourglass-outline" color={theme.colors.warning} hint={`${of('PENDING', 'OVERDUE').length} unpaid`} />
        <Kpi sixth label="Overdue" value={sum(of('OVERDUE'))} money icon="alert-circle-outline" color={theme.colors.danger} hint={`${of('OVERDUE').length} late`} />
      </KpiRow>
      {shown.length === 0 ? <ScreenState kind="empty" title={all.length ? 'No invoice found' : 'No invoices yet'} message={all.length ? 'Try another number, customer or status.' : 'Create one here or from a customer.'} /> : null}
      <ResponsiveGrid gap={14}>
        {shown.map(i => (
          <View key={i.id} style={styles.card}>
            <PressableScale onPress={() => navigation.navigate('InvoiceDetail', { invoiceId: i.id })} accessibilityRole="button" accessibilityLabel={`Open ${i.invoiceNumber}`}>
              <View style={styles.head}>
                <Text style={styles.number}>{i.invoiceNumber}</Text>
                <StatusBadge label={STATUS[i.status].label} tone={STATUS[i.status].tone} />
              </View>
              <Text style={styles.customer} numberOfLines={1}>
                {i.customer?.name ?? 'Unknown customer'}
              </Text>
              <View style={styles.foot}>
                <Text style={styles.amount}>{amount(i.total)}</Text>
                <Text style={styles.muted}>{`Due ${dateOf(i.dueDate)}`}</Text>
              </View>
            </PressableScale>
            {canRecord && (i.status === 'PENDING' || i.status === 'OVERDUE') ? (
              <View style={styles.pay}>
                <ActionButton label="Record payment" icon="cash-outline" variant="outline" onPress={() => navigation.navigate('PaymentForm', { invoiceId: i.id })} />
              </View>
            ) : null}
          </View>
        ))}
      </ResponsiveGrid>
    </PlatformPage>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    card: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: 16, marginBottom: 14 },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    number: { color: theme.colors.textMuted, fontSize: 13, fontWeight: '700' },
    customer: { color: theme.colors.text, fontSize: 16, fontWeight: '700', marginTop: 5 },
    foot: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginTop: 10 },
    amount: { color: theme.colors.text, fontSize: 20, fontWeight: '800' },
    muted: { color: theme.colors.textMuted, fontSize: 13 },
    pay: { flexDirection: 'row', marginTop: 12 },
  });
