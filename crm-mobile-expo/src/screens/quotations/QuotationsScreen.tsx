import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { getApiErrorMessage } from '@/api/client';
import { deleteQuotation, invoiceQuotation, listQuotations, setQuotationStatus, type Quotation } from '@/api/work.api';
import { Fab } from '@/components/common/Fab';
import { ActionButton, Kpi, KpiRow } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { ScreenState } from '@/components/common/ScreenState';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { HeroHeader } from '@/components/graphics/HeroHeader';
import { formatCompactCurrency } from '@/components/motion/AnimatedNumber';
import { PressableScale } from '@/components/motion/PressableScale';
import { SkeletonCard } from '@/components/motion/Skeleton';
import { usePdfCompany } from '@/hooks/usePdfCompany';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { useResponsive } from '@/hooks/useResponsive';
import type { AppStackParamList } from '@/navigation/types';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import { confirmAction } from '@/utils/confirm';
import { exportPdf, quotationHtml } from '@/utils/pdf';

type Props = NativeStackScreenProps<AppStackParamList, 'Quotations'>;
type Tab = 'quotes' | 'orders';

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * Quotations and sales orders. A quotation that the customer accepts
 * becomes a sales order (it gets an SO number); an order is invoiced once.
 */
export function QuotationsScreen({ navigation, route }: Props) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const layout = useResponsive();
  const company = usePdfCompany();

  const [tab, setTab] = useState<Tab>(route.params?.tab ?? 'quotes');
  const [items, setItems] = useState<Quotation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await listQuotations());
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load quotations.'));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useRefreshOnFocus(load);

  const all = useMemo(() => items ?? [], [items]);
  const quotes = all.filter(q => !q.orderNumber);
  const orders = all.filter(q => q.orderNumber);
  const shown = tab === 'quotes' ? quotes : orders;
  const sum = (list: Quotation[]) => list.reduce((s, q) => s + q.total, 0);

  const act = async (q: Quotation, work: () => Promise<unknown>, failed: string) => {
    setBusy(q.id);
    try {
      await work();
      await load();
    } catch (err) {
      Alert.alert(failed, getApiErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const accept = async (q: Quotation) => {
    if (await confirmAction('Customer accepted?', `${q.number} becomes a sales order for ${formatCompactCurrency(q.total)}. Its items and prices are then fixed.`, 'Make sales order')) {
      act(q, async () => {
        await setQuotationStatus(q.id, 'ACCEPTED');
        setTab('orders');
      }, 'Could not accept');
    }
  };

  const toInvoice = async (q: Quotation) => {
    if (await confirmAction('Create the invoice?', `An invoice for ${formatCompactCurrency(q.total)} is created from ${q.orderNumber}. This can be done once.`, 'Create invoice')) {
      act(q, async () => {
        const { invoice } = await invoiceQuotation(q.id);
        navigation.navigate('InvoiceDetail', { invoiceId: invoice.id });
      }, 'Could not create the invoice');
    }
  };

  const remove = async (q: Quotation) => {
    if (await confirmAction('Delete draft?', `${q.number} will be removed.`, 'Delete')) act(q, () => deleteQuotation(q.id), 'Could not delete');
  };

  const download = (q: Quotation) =>
    act(q, async () => exportPdf(quotationHtml({ quotation: q, company: await company() }), `${q.orderNumber ?? q.number}.pdf`), 'Could not create the PDF');

  const tone = (q: Quotation) =>
    q.status === 'ACCEPTED' ? theme.colors.success : q.status === 'INVOICED' ? theme.colors.info : q.status === 'REJECTED' || q.expired ? theme.colors.danger : q.status === 'SENT' ? theme.colors.warning : theme.colors.textMuted;
  const label = (q: Quotation) => (q.expired ? 'EXPIRED' : q.status === 'ACCEPTED' ? 'TO INVOICE' : q.status);

  const header = (
    <HeroHeader
      title="Quotations & orders"
      subtitle={`${quotes.length} quotation(s) · ${orders.length} sales order(s)`}
      icon="document-text-outline"
      onBack={navigation.canGoBack() ? navigation.goBack : undefined}
      right={
        <PressableScale onPress={() => navigation.navigate('InvoiceList')} accessibilityRole="button" accessibilityLabel="Open invoices" style={styles.headerBtn}>
          <Ionicons name="receipt-outline" size={16} color={theme.colors.onPrimary} />
          <Text style={[styles.headerBtnText, { color: theme.colors.onPrimary }]}>Invoices</Text>
        </PressableScale>
      }
    />
  );

  if (items === null) {
    return (
      <View style={styles.screen}>
        {header}
        <View style={styles.content}>{error ? <ScreenState kind="error" message={error} onRetry={load} /> : [0, 1, 2].map(i => <SkeletonCard key={i} lines={3} />)}</View>
      </View>
    );
  }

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
        <KpiRow>
          <Kpi label="Open quotations" value={sum(quotes.filter(q => q.status === 'DRAFT' || q.status === 'SENT'))} money icon="document-text-outline" color={theme.colors.primary} />
          <Kpi label="Waiting for reply" value={quotes.filter(q => q.status === 'SENT' && !q.expired).length} icon="hourglass-outline" color={theme.colors.warning} />
          <Kpi label="Orders to invoice" value={sum(orders.filter(q => q.status === 'ACCEPTED'))} money icon="cart-outline" color={theme.colors.success} />
          <Kpi label="Orders invoiced" value={orders.filter(q => q.status === 'INVOICED').length} icon="receipt-outline" color={theme.colors.info} />
        </KpiRow>

        <View style={{ marginVertical: 14 }}>
          <SegmentedControl<Tab>
            accessibilityLabel="Document type"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'quotes', label: `Quotations (${quotes.length})` },
              { value: 'orders', label: `Sales orders (${orders.length})` },
            ]}
          />
        </View>

        {shown.length === 0 ? (
          <ScreenState
            kind="empty"
            title={tab === 'quotes' ? 'No quotations yet' : 'No sales orders yet'}
            message={tab === 'quotes' ? 'Tap “New quotation” to quote a customer.' : 'A quotation the customer accepts becomes a sales order.'}
          />
        ) : (
          <ResponsiveGrid>
            {shown.map(q => (
              <View key={q.id} style={[styles.card, { borderLeftColor: tone(q) }]}>
                <View style={styles.cardHead}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.number}>{q.orderNumber ?? q.number}</Text>
                    <Text style={styles.customer} numberOfLines={1}>
                      {q.customer?.name ?? 'Customer'}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.total}>{formatCompactCurrency(q.total)}</Text>
                    <Text style={[styles.tag, { color: tone(q), backgroundColor: `${tone(q)}1F` }]}>{label(q)}</Text>
                  </View>
                </View>
                <Text style={styles.meta} numberOfLines={2}>
                  {q.lineItems.length} item(s) · GST {q.taxRate}% ·{' '}
                  {q.orderNumber ? `confirmed ${shortDate(q.acceptedAt ?? q.createdAt)} · from ${q.number}` : `valid until ${shortDate(q.validUntil)}`}
                  {q.createdBy ? ` · by ${q.createdBy.name}` : ''}
                </Text>
                <View style={styles.actions}>
                  {q.status === 'DRAFT' ? <ActionButton label="Mark sent" icon="send-outline" variant="outline" busy={busy === q.id} onPress={() => act(q, () => setQuotationStatus(q.id, 'SENT'), 'Could not update')} /> : null}
                  {q.status === 'DRAFT' || q.status === 'SENT' ? <ActionButton label="Accepted" icon="checkmark" disabled={busy === q.id} onPress={() => accept(q)} /> : null}
                  {q.status === 'SENT' ? <ActionButton label="Rejected" icon="close" variant="danger" disabled={busy === q.id} onPress={() => act(q, () => setQuotationStatus(q.id, 'REJECTED'), 'Could not update')} /> : null}
                  {q.status === 'ACCEPTED' ? <ActionButton label="Create invoice" icon="receipt-outline" busy={busy === q.id} onPress={() => toInvoice(q)} /> : null}
                  {q.status === 'INVOICED' && q.invoiceId ? <ActionButton label="Open invoice" icon="receipt-outline" variant="outline" onPress={() => navigation.navigate('InvoiceDetail', { invoiceId: q.invoiceId! })} /> : null}
                  <ActionButton label="PDF" icon="download-outline" variant="outline" disabled={busy === q.id} onPress={() => download(q)} />
                  {q.status === 'DRAFT' ? <ActionButton label="Delete" icon="trash-outline" variant="danger" disabled={busy === q.id} onPress={() => remove(q)} /> : null}
                </View>
              </View>
            ))}
          </ResponsiveGrid>
        )}
      </ScrollView>

      <Fab label="New quotation" icon="add" onPress={() => navigation.navigate('InvoiceForm', { quotation: true })} />
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.colors.background },
    content: { padding: 16, paddingBottom: 110, width: '100%', alignSelf: 'center' },
    headerBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.18)' },
    headerBtnText: { fontSize: 12, fontWeight: '800' },
    card: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, borderLeftWidth: 4, padding: 14 },
    cardHead: { flexDirection: 'row', gap: 10, marginBottom: 6 },
    number: { color: theme.colors.text, fontSize: 15, fontWeight: '800' },
    customer: { color: theme.colors.textSecondary, fontSize: 13, marginTop: 2 },
    total: { color: theme.colors.text, fontSize: 16, fontWeight: '800' },
    tag: { fontSize: 10, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, overflow: 'hidden', marginTop: 4 },
    meta: { color: theme.colors.textMuted, fontSize: 12, marginBottom: 10 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  });
}
