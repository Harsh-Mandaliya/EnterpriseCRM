import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { getApiErrorMessage } from '@/api/client';
import { createPlanInvoice, listPlans, payPlanInvoice, voidPlanInvoice, type PayMethod, type PlanInvoice } from '@/api/platform.api';
import { Button } from '@/components/common/Button';
import { Sheet } from '@/components/common/Sheet';
import { StatusBadge } from '@/components/common/StatusBadge';
import { ChoiceField, InputField, PickerField } from '@/components/form/fields';
import { INVOICE_TONE, longDate, rupees } from '@/screens/platform/PlanParts';
import { useLoad } from '@/screens/platform/PlatformKit';
import { useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import { confirmAction } from '@/utils/confirm';

const MONTHS = [1, 3, 6, 12].map(m => ({ value: String(m), label: m === 12 ? '1 year' : `${m} month${m === 1 ? '' : 's'}` }));
export const METHODS: { value: PayMethod; label: string }[] = [
  { value: 'UPI', label: 'UPI' },
  { value: 'BANK_TRANSFER', label: 'Bank transfer' },
  { value: 'CARD', label: 'Card' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'CASH', label: 'Cash' },
];
const digits = (v: string) => v.replace(/\D/g, '');

/** Invoice a company for a plan. The plan starts when it is marked as paid. */
export function NewInvoiceSheet({ open, company, companies, onClose, onDone }: { open: boolean; company?: { id: string; users: number }; companies?: { id: string; title: string; subtitle?: string }[]; onClose: () => void; onDone: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const plans = useLoad(listPlans, []);
  const [companyId, setCompanyId] = useState<string | null>(company?.id ?? null);
  const [planId, setPlanId] = useState<string | null>(null);
  const [seats, setSeats] = useState(String(Math.max(1, company?.users ?? 5)));
  const [months, setMonths] = useState('12');
  const [gst, setGst] = useState('18');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const sold = plans.data?.filter(p => p.isActive && p.pricePerUser > 0) ?? [];
  const plan = sold.find(p => p.id === planId);
  const subtotal = plan ? plan.pricePerUser * Number(seats || 0) * Number(months) : 0;
  const total = subtotal * (1 + Number(gst || 0) / 100);

  async function save() {
    if (saving) return;
    const users = Number(seats);
    const tax = Number(gst);
    if (!companyId) return setError('Choose a company');
    if (!plan) return setError('Choose a plan');
    if (!Number.isInteger(users) || users < 1) return setError('Enter the number of users');
    if (!Number.isFinite(tax) || tax < 0 || tax > 100) return setError('GST must be between 0 and 100');
    setSaving(true);
    setError(null);
    try {
      await createPlanInvoice({ companyId, planId: plan.id, seats: users, months: Number(months), taxRate: tax });
      onDone();
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not create the invoice.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open={open} title="New invoice" onClose={onClose} error={error ?? plans.error}>
      {companies ? <PickerField label="Company" required icon="business-outline" items={companies} value={companyId} onChange={setCompanyId} /> : null}
      <ChoiceField label="Plan" required options={sold.map(p => ({ value: p.id, label: `${p.name} · ${rupees(p.pricePerUser)}` }))} value={planId} onChange={setPlanId} hint="Price per user a month" />
      <InputField label="Users" required icon="people-outline" keyboardType="number-pad" value={seats} onChangeText={v => setSeats(digits(v))} maxLength={6} />
      <ChoiceField label="Period" options={MONTHS} value={months} onChange={setMonths} />
      <InputField label="GST %" keyboardType="decimal-pad" value={gst} onChangeText={v => setGst(v.replace(/[^\d.]/g, ''))} maxLength={5} />
      <View style={styles.total}>
        <Text style={styles.muted}>{plan ? `${rupees(plan.pricePerUser)} × ${seats || 0} users × ${months} months + ${gst || 0}% GST` : 'Choose a plan to see the total'}</Text>
        <Text style={styles.amount}>{rupees(Math.round(total * 100) / 100)}</Text>
      </View>
      <Button label="Create invoice" onPress={save} loading={saving} />
    </Sheet>
  );
}

/** Invoices with their two actions: mark as paid, cancel. */
export function InvoiceRows({ items, showCompany, onChanged }: { items: PlanInvoice[]; showCompany?: boolean; onChanged: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const [paying, setPaying] = useState<PlanInvoice | null>(null);
  const [method, setMethod] = useState<PayMethod>('UPI');
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const run = async (action: () => Promise<unknown>) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await action();
      setPaying(null);
      onChanged();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not change the invoice.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {error && !paying ? <Text style={styles.error}>{error}</Text> : null}
      {items.map(i => (
        <View key={i.id} style={styles.row}>
          <View style={styles.rowText}>
            <Text style={styles.name}>{`${i.number} · ${rupees(i.total)}`}</Text>
            <Text style={styles.muted}>{[showCompany ? i.company.name : null, `${i.plan}, ${i.seats} users × ${i.months} months`, longDate(i.createdAt)].filter(Boolean).join(' · ')}</Text>
            {i.status === 'PAID' ? <Text style={styles.muted}>{`Paid ${longDate(i.paidAt)} by ${METHODS.find(m => m.value === i.method)?.label ?? '—'}${i.reference ? ` (${i.reference})` : ''}, covers until ${longDate(i.periodEnd)}`}</Text> : null}
          </View>
          <StatusBadge label={INVOICE_TONE[i.status][0]} tone={INVOICE_TONE[i.status][1]} />
          {i.status === 'OPEN' ? (
            <View style={styles.actions}>
              <Text
                style={styles.link}
                accessibilityRole="button"
                accessibilityLabel={`Mark ${i.number} as paid`}
                onPress={() => {
                  setError(null);
                  setReference('');
                  setPaying(i);
                }}
              >
                Mark paid
              </Text>
              <Text style={[styles.link, styles.danger]} accessibilityRole="button" accessibilityLabel={`Cancel ${i.number}`} onPress={async () => (await confirmAction(`Cancel ${i.number}?`, 'The company can no longer pay it. This cannot be undone.', 'Cancel invoice')) && run(() => voidPlanInvoice(i.id))}>
                Cancel
              </Text>
            </View>
          ) : null}
        </View>
      ))}
      <Sheet open={Boolean(paying)} title={paying ? `${paying.number} paid` : ''} onClose={() => setPaying(null)} error={error}>
        <Text style={[styles.muted, { marginBottom: 14 }]}>{paying ? `${paying.company.name} paid ${rupees(paying.total)}. The ${paying.plan} plan starts at once.` : ''}</Text>
        <ChoiceField label="Paid by" options={METHODS} value={method} onChange={setMethod} />
        <InputField label="Reference" value={reference} onChangeText={setReference} maxLength={120} placeholder="UTR or cheque number" />
        <Button label="Mark as paid" loading={saving} onPress={() => paying && run(() => payPlanInvoice(paying.id, method, reference.trim() || undefined))} />
      </Sheet>
    </>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    total: { backgroundColor: theme.colors.surfaceAlt, borderRadius: 12, padding: 14, marginBottom: 16 },
    amount: { color: theme.colors.text, fontSize: 24, fontWeight: '800', marginTop: 4 },
    muted: { color: theme.colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 1 },
    name: { color: theme.colors.text, fontSize: 14.5, fontWeight: '700' },
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    rowText: { flexGrow: 1, flexShrink: 1, flexBasis: 220 },
    actions: { flexDirection: 'row', gap: 6 },
    link: { color: theme.colors.primary, fontSize: 14, fontWeight: '800', paddingVertical: 8, paddingHorizontal: 6 },
    danger: { color: theme.colors.danger },
    error: { color: theme.colors.danger, fontSize: 14, marginBottom: 8 },
  });
