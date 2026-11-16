import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { getApiErrorMessage } from '@/api/client';
import { listInvoices } from '@/api/invoices.api';
import { listPayments } from '@/api/payments.api';
import { listQuotations, type Quotation } from '@/api/work.api';
import { type IconName } from '@/components/common/Panel';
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
import type { Invoice } from '@/types';
import { exportPdf, invoiceHtml, quotationHtml } from '@/utils/pdf';

type Props = NativeStackScreenProps<AppStackParamList, 'Documents'>;
type Kind = 'all' | 'bill' | 'quote' | 'order';

interface Doc {
  key: string;
  kind: Exclude<Kind, 'all'>;
  number: string;
  customer: string;
  total: number;
  date: string;
  download: () => Promise<unknown>;
}

const KIND: Record<Doc['kind'], { label: string; icon: IconName }> = {
  bill: { label: 'Tax invoice', icon: 'receipt-outline' },
  quote: { label: 'Quotation', icon: 'document-text-outline' },
  order: { label: 'Sales order', icon: 'cart-outline' },
};

/**
 * One place to find and download every document the app produces —
 * bills, quotations and sales orders — for the records you may see.
 * (Files are generated as PDF on demand; nothing is uploaded or stored.)
 */
export function DocumentsScreen({ navigation }: Props) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const layout = useResponsive();
  const company = usePdfCompany();

  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [quotes, setQuotes] = useState<Quotation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>('all');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      // Employees have no quotations (403): that is an empty list here, not an error.
      const [inv, q] = await Promise.all([listInvoices(), listQuotations().catch(() => [])]);
      setInvoices(inv);
      setQuotes(q);
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load documents.'));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useRefreshOnFocus(load);

  const docs = useMemo<Doc[]>(() => {
    const bills: Doc[] = (invoices ?? []).map(inv => ({
      key: `bill-${inv.id}`,
      kind: 'bill',
      number: inv.invoiceNumber,
      customer: inv.customer?.name ?? 'Customer',
      total: inv.total,
      date: inv.issueDate ?? inv.createdAt,
      download: async () => exportPdf(invoiceHtml({ invoice: inv, payments: await listPayments({ invoiceId: inv.id }), company: await company() }), `${inv.invoiceNumber}.pdf`),
    }));
    const others: Doc[] = quotes.map(q => ({
      key: `q-${q.id}`,
      kind: q.orderNumber ? 'order' : 'quote',
      number: q.orderNumber ?? q.number,
      customer: q.customer?.name ?? 'Customer',
      total: q.total,
      date: q.acceptedAt ?? q.createdAt,
      download: async () => exportPdf(quotationHtml({ quotation: q, company: await company() }), `${q.orderNumber ?? q.number}.pdf`),
    }));
    return [...bills, ...others].sort((a, b) => b.date.localeCompare(a.date));
  }, [invoices, quotes, company]);

  const q = query.trim().toLowerCase();
  const shown = docs.filter(d => (kind === 'all' || d.kind === kind) && (!q || d.number.toLowerCase().includes(q) || d.customer.toLowerCase().includes(q)));

  const download = async (doc: Doc) => {
    setBusy(doc.key);
    try {
      await doc.download();
    } catch (err) {
      Alert.alert('Could not create the PDF', getApiErrorMessage(err, 'Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const header = (
    <HeroHeader
      title="Documents"
      subtitle={`${docs.length} document(s) you can download`}
      icon="folder-open-outline"
      onBack={navigation.canGoBack() ? navigation.goBack : undefined}
      right={
        <PressableScale onPress={() => navigation.navigate('Reports')} accessibilityRole="button" accessibilityLabel="Open reports" style={styles.headerBtn}>
          <Ionicons name="bar-chart-outline" size={16} color={theme.colors.onPrimary} />
          <Text style={[styles.headerBtnText, { color: theme.colors.onPrimary }]}>Reports</Text>
        </PressableScale>
      }
    />
  );

  if (invoices === null) {
    return (
      <View style={styles.screen}>
        {header}
        <View style={styles.content}>{error ? <ScreenState kind="error" message={error} onRetry={load} /> : [0, 1, 2].map(i => <SkeletonCard key={i} lines={2} />)}</View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {header}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingHorizontal: layout.gutter }]}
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
        <View style={styles.search}>
          <Ionicons name="search-outline" size={17} color={theme.colors.textMuted} />
          <TextInput
            underlineColorAndroid="transparent"
            value={query}
            onChangeText={setQuery}
            placeholder="Search by number or customer"
            placeholderTextColor={theme.colors.textFaint}
            style={styles.searchInput}
            accessibilityLabel="Search documents"
            autoCorrect={false}
          />
        </View>
        <View style={{ marginBottom: 14 }}>
          <SegmentedControl<Kind>
            accessibilityLabel="Document type"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'all', label: 'All' },
              { value: 'bill', label: 'Invoices' },
              { value: 'quote', label: 'Quotations' },
              { value: 'order', label: 'Orders' },
            ]}
          />
        </View>

        {shown.length === 0 ? (
          <ScreenState kind="empty" title="No documents here" message={docs.length ? 'Nothing matches this search.' : 'Bills, quotations and sales orders you may see will be listed here. Reports are under “Reports”.'} />
        ) : (
          shown.slice(0, 100).map(doc => (
            <View key={doc.key} style={styles.row}>
              <View style={styles.icon}>
                <Ionicons name={KIND[doc.kind].icon} size={18} color={theme.colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.number}>
                  {doc.number} <Text style={styles.kind}>· {KIND[doc.kind].label}</Text>
                </Text>
                <Text style={styles.meta} numberOfLines={1}>
                  {doc.customer} · {formatCompactCurrency(doc.total)} · {new Date(doc.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                </Text>
              </View>
              <PressableScale onPress={() => download(doc)} disabled={busy === doc.key} accessibilityRole="button" accessibilityLabel={`Download ${doc.number} as PDF`} style={styles.pdfBtn}>
                <Ionicons name={busy === doc.key ? 'hourglass-outline' : 'download-outline'} size={16} color={theme.colors.primary} />
                <Text style={styles.pdfText}>PDF</Text>
              </PressableScale>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.colors.background },
    content: { padding: 16, paddingBottom: 60, width: '100%', maxWidth: 820, alignSelf: 'center' },
    headerBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.18)' },
    headerBtnText: { fontSize: 12, fontWeight: '800' },
    search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.lg, backgroundColor: theme.colors.surface, paddingHorizontal: 12, marginBottom: 12 },
    searchInput: { flex: 1, paddingVertical: 10, color: theme.colors.text, fontSize: 14 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: 12, marginBottom: 8 },
    icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primaryLight },
    number: { color: theme.colors.text, fontSize: 14, fontWeight: '800' },
    kind: { color: theme.colors.textMuted, fontSize: 12, fontWeight: '600' },
    meta: { color: theme.colors.textMuted, fontSize: 12, marginTop: 2 },
    pdfBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 99, backgroundColor: theme.colors.primaryLight },
    pdfText: { color: theme.colors.primary, fontSize: 12, fontWeight: '800' },
  });
}
