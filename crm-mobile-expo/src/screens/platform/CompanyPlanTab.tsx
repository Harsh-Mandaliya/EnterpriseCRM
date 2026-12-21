import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { getApiErrorMessage } from '@/api/client';
import { listPlanInvoices, listPlans, setCompanyStatus, setSubscription, type PlatformCompany } from '@/api/platform.api';
import { Button } from '@/components/common/Button';
import { ActionButton, InfoRow, Panel } from '@/components/common/Panel';
import { Sheet } from '@/components/common/Sheet';
import { ChoiceField, DateField, InputField } from '@/components/form/fields';
import { InvoiceRows, NewInvoiceSheet } from '@/screens/platform/InvoiceParts';
import { longDate, planLine } from '@/screens/platform/PlanParts';
import { MoreButton, useLoad, usePagedList } from '@/screens/platform/PlatformKit';
import { useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import { confirmAction } from '@/utils/confirm';

type Status = 'TRIAL' | 'ACTIVE' | 'CANCELLED';

/** A company's plan, its invoices, and pausing its account. */
export function CompanyPlanTab({ company, onChanged }: { company: PlatformCompany; onChanged: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const s = company.subscription;
  const invoices = usePagedList(page => listPlanInvoices({ companyId: company.id, page }), [company.id]);
  const [sheet, setSheet] = useState<'plan' | 'invoice' | 'pause' | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const setPaused = async (paused: boolean) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await setCompanyStatus(company.id, paused ? 'SUSPENDED' : 'ACTIVE', paused ? reason.trim() || undefined : undefined);
      setSheet(null);
      onChanged();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save the change.'));
    } finally {
      setSaving(false);
    }
  };

  const askPause = () => {
    setReason('');
    setError(null);
    setSheet('pause');
  };

  return (
    <>
      <Panel title="Plan" icon="card-outline" subtitle={planLine(s)}>
        <InfoRow icon="pricetag-outline" label="Plan" value={s.plan} />
        <InfoRow icon="people-outline" label="Users" value={s.userLimit ? `${company.staff.active} active of ${s.userLimit}` : `${company.staff.active} active`} />
        <InfoRow icon="calendar-outline" label={s.status === 'TRIAL' ? 'Trial ends' : 'Paid until'} value={s.endsAt ? longDate(s.endsAt) : 'No end date'} />
        <View style={styles.buttons}>
          <ActionButton label="New invoice" icon="receipt-outline" onPress={() => setSheet('invoice')} />
          <ActionButton label="Change by hand" icon="create-outline" variant="outline" onPress={() => setSheet('plan')} />
        </View>
      </Panel>

      <Panel title="Invoices" icon="receipt-outline">
        {invoices.error ? <Text style={styles.muted}>{invoices.error}</Text> : null}
        {invoices.data?.items.length === 0 ? <Text style={styles.muted}>No invoices yet.</Text> : null}
        {invoices.data ? (
          <InvoiceRows
            items={invoices.data.items}
            onChanged={() => {
              invoices.reload();
              onChanged();
            }}
          />
        ) : null}
        {invoices.data && invoices.hasMore ? <MoreButton shown={invoices.data.items.length} total={invoices.data.total} busy={invoices.loadingMore} onPress={invoices.more} /> : null}
      </Panel>

      <Panel
        title={s.suspended ? 'This account is paused' : 'Pause this account'}
        icon="pause-circle-outline"
        subtitle={s.suspended ? `Nobody can sign in${company.suspendedReason ? `: ${company.suspendedReason}` : ''}` : 'Everyone in the company is signed out and cannot sign in. No data is deleted.'}
      >
        {error && sheet !== 'pause' ? <Text style={styles.error}>{error}</Text> : null}
        <View style={styles.buttons}>
          {s.suspended ? (
            <ActionButton label="Open it again" icon="play-outline" busy={saving} onPress={() => setPaused(false)} />
          ) : (
            <ActionButton label="Pause account" icon="pause-outline" variant="danger" onPress={askPause} />
          )}
        </View>
      </Panel>

      <Sheet open={sheet === 'pause'} title={`Pause ${company.name}?`} onClose={() => setSheet(null)} error={error}>
        <InputField label="Reason" value={reason} onChangeText={setReason} maxLength={200} placeholder="e.g. Payment due" hint="Shown to them when they try to sign in" />
        <Button label="Pause account" onPress={() => setPaused(true)} loading={saving} />
      </Sheet>
      {sheet === 'invoice' ? <NewInvoiceSheet open company={{ id: company.id, users: company.staff.active }} onClose={() => setSheet(null)} onDone={invoices.reload} /> : null}
      {sheet === 'plan' ? <PlanSheet company={company} onClose={() => setSheet(null)} onDone={onChanged} /> : null}
    </>
  );
}

/** For gifts, longer trials and corrections; normally an invoice does this. */
function PlanSheet({ company, onClose, onDone }: { company: PlatformCompany; onClose: () => void; onDone: () => void }) {
  const s = company.subscription;
  const plans = useLoad(listPlans, []);
  const [planId, setPlanId] = useState<string | null>(s.planId);
  const [status, setStatus] = useState<Status>(s.status === 'NONE' ? 'TRIAL' : s.status);
  const [seats, setSeats] = useState(s.seats ? String(s.seats) : '');
  const [endsAt, setEndsAt] = useState<Date | null>(s.endsAt ? new Date(s.endsAt) : null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving) return;
    if (!planId) return setError('Choose a plan');
    if (status === 'TRIAL' && !endsAt) return setError('A trial needs an end date');
    if (status === 'CANCELLED' && !(await confirmAction('Cancel this plan?', `${company.name} moves to the free plan at once.`, 'Cancel plan'))) return;
    setSaving(true);
    setError(null);
    try {
      await setSubscription(company.id, { planId, status, seats: Number(seats || 0), endsAt: endsAt?.toISOString() ?? null });
      onDone();
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save the plan.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open title="Change the plan by hand" onClose={onClose} error={error ?? plans.error}>
      <ChoiceField label="Plan" options={(plans.data ?? []).filter(p => p.isActive || p.id === s.planId).map(p => ({ value: p.id, label: p.name }))} value={planId} onChange={setPlanId} />
      <ChoiceField<Status>
        label="State"
        options={[
          { value: 'TRIAL', label: 'Trial' },
          { value: 'ACTIVE', label: 'Active' },
          { value: 'CANCELLED', label: 'Cancelled' },
        ]}
        value={status}
        onChange={setStatus}
      />
      <InputField label="Users" keyboardType="number-pad" value={seats} onChangeText={v => setSeats(v.replace(/\D/g, ''))} maxLength={6} hint="Empty = as many as the plan allows" />
      <DateField label="Ends on" value={endsAt} onChange={setEndsAt} quickDays={[7, 30]} allowClear hint="Empty = no end date" />
      <Button label="Save" onPress={save} loading={saving} />
    </Sheet>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
    muted: { color: theme.colors.textMuted, fontSize: 14 },
    error: { color: theme.colors.danger, fontSize: 14 },
  });
