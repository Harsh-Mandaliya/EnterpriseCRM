import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { listPayments } from '@/api/payments.api';
import { Kpi, KpiRow } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { ScreenState } from '@/components/common/ScreenState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { PressableScale } from '@/components/motion/PressableScale';
import { usePdfCompany } from '@/hooks/usePdfCompany';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import type { AppStackParamList } from '@/navigation/types';
import { dateOf, HeaderButton, PlatformPage, SearchBox, useLoad } from '@/screens/platform/PlatformKit';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import type { Payment } from '@/types';
import { exportPdf, receiptHtml } from '@/utils/pdf';
import { useCan } from '@/utils/permissions';

const METHOD: Record<string, string> = { UPI: 'UPI', CARD: 'Card', CASH: 'Cash', BANK_TRANSFER: 'Bank transfer', OTHER: 'Other' };
const invoiceOf = (p: Payment) => (typeof p.invoiceId === 'object' ? p.invoiceId : null);
const invoiceKey = (p: Payment) => (typeof p.invoiceId === 'object' ? p.invoiceId.id : p.invoiceId);
const customerOf = (p: Payment) => (typeof p.customerId === 'object' ? p.customerId.name : 'Customer');

/** Money received from customers, with a receipt for each payment. */
export function PaymentListScreen() {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const navigation = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const canRecord = useCan('payment.record');
  const pdfCompany = usePdfCompany();
  const { data, error, busy, reload } = useLoad(listPayments, []);
  useRefreshOnFocus(reload);
  const [query, setQuery] = useState('');
  const [receiptFor, setReceiptFor] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const all = data ?? [];
  const text = query.trim().toLowerCase();
  const shown = all.filter(p => `${customerOf(p)} ${invoiceOf(p)?.invoiceNumber ?? ''} ${p.reference ?? ''}`.toLowerCase().includes(text));
  const month = new Date().toISOString().slice(0, 7);
  const total = (list: Payment[]) => list.reduce((sum, p) => sum + p.amount, 0);

  async function downloadReceipt(p: Payment) {
    if (receiptFor) return;
    const invoice = invoiceOf(p);
    setReceiptFor(p.id);
    setProblem(null);
    try {
      // Paid to date: every payment on this invoice up to and including this one.
      const paidToDate = total(all.filter(o => invoiceKey(o) === invoiceKey(p) && new Date(o.paidAt) <= new Date(p.paidAt)));
      await exportPdf(
        receiptHtml({ payment: p, invoiceNumber: invoice?.invoiceNumber ?? 'Invoice', invoiceTotal: invoice?.total ?? p.amount, paidToDate, customerName: customerOf(p), company: await pdfCompany() }),
        `Receipt-${invoice?.invoiceNumber ?? p.id.slice(-6)}.pdf`,
      );
    } catch {
      setProblem('Could not create the receipt. Please try again.');
    } finally {
      setReceiptFor(null);
    }
  }

  return (
    <PlatformPage
      title="Payments"
      subtitle="Money received from customers"
      icon="cash-outline"
      right={canRecord ? <HeaderButton icon="add" label="Record payment" text="Payment" onPress={() => navigation.navigate('PaymentForm')} /> : undefined}
      toolbar={<SearchBox value={query} onChange={setQuery} placeholder="Search customer, invoice or reference" />}
      loaded={Boolean(data)}
      error={error}
      busy={busy}
      onReload={reload}
    >
      <KpiRow>
        <Kpi sixth label="Received" value={total(all)} money icon="wallet-outline" color={theme.colors.success} />
        <Kpi sixth label="This month" value={total(all.filter(p => p.paidAt.slice(0, 7) === month))} money icon="calendar-outline" color={theme.colors.primary} />
        <Kpi sixth label="Payments" value={all.length} icon="receipt-outline" color={theme.colors.accent} />
      </KpiRow>
      {problem ? (
        <Text style={styles.problem} accessibilityRole="alert">
          {problem}
        </Text>
      ) : null}
      {shown.length === 0 ? <ScreenState kind="empty" title={all.length ? 'No payment found' : 'No payments yet'} message={all.length ? 'Try another name or number.' : 'Payments recorded on invoices appear here.'} /> : null}
      <ResponsiveGrid gap={14}>
        {shown.map(p => {
          const invoice = invoiceOf(p);
          return (
            <View key={p.id} style={styles.card}>
              <PressableScale disabled={!invoice} onPress={() => invoice && navigation.navigate('InvoiceDetail', { invoiceId: invoice.id })} accessibilityRole="button" accessibilityLabel={`Payment from ${customerOf(p)} for ${invoice?.invoiceNumber ?? 'an invoice'}`}>
                <View style={styles.head}>
                  <Text style={styles.name} numberOfLines={1}>
                    {customerOf(p)}
                  </Text>
                  <StatusBadge label={METHOD[p.method] ?? p.method} tone="primary" />
                </View>
                <Text style={styles.amount}>{`₹${p.amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`}</Text>
                <Text style={styles.muted}>{[invoice?.invoiceNumber, dateOf(p.paidAt), p.reference].filter(Boolean).join(' · ')}</Text>
              </PressableScale>
              <PressableScale onPress={() => downloadReceipt(p)} disabled={Boolean(receiptFor)} accessibilityRole="button" accessibilityLabel={`Receipt for ${customerOf(p)}`} style={styles.receipt}>
                <Ionicons name={receiptFor === p.id ? 'hourglass-outline' : 'download-outline'} size={16} color={theme.colors.primary} />
                <Text style={styles.receiptText}>Receipt</Text>
              </PressableScale>
            </View>
          );
        })}
      </ResponsiveGrid>
    </PlatformPage>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    card: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: 16, marginBottom: 14 },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    name: { flex: 1, color: theme.colors.text, fontSize: 15.5, fontWeight: '700' },
    amount: { color: theme.colors.text, fontSize: 20, fontWeight: '800', marginTop: 8 },
    muted: { color: theme.colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 2 },
    receipt: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 36, marginTop: 8 },
    receiptText: { color: theme.colors.primary, fontSize: 13.5, fontWeight: '700' },
    problem: { color: theme.colors.danger, fontSize: 14, marginBottom: 10 },
  });
