import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { getApiErrorMessage } from '@/api/client';
import { getCompanyBilling, sendRequest, type NewRequest } from '@/api/subscription.api';
import { Button } from '@/components/common/Button';
import { ActionButton, Panel } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { Sheet } from '@/components/common/Sheet';
import { StatusBadge } from '@/components/common/StatusBadge';
import { InputField } from '@/components/form/fields';
import { useResponsive } from '@/hooks/useResponsive';
import type { AppStackParamList } from '@/navigation/types';
import { SectionTitle } from '@/screens/dashboard/DashboardKit';
import { INVOICE_TONE, longDate, PlanCard, planLine, REQUEST_TONE, requestTitle, rupees } from '@/screens/platform/PlanParts';
import { PlatformPage, useLoad } from '@/screens/platform/PlatformKit';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import { MODULE_META, type ModuleKey } from '@/utils/modules';

type Props = NativeStackScreenProps<AppStackParamList, 'PlanBilling'>;
type Ask = { kind: 'FEATURE'; module: ModuleKey } | { kind: 'PLAN'; planId: string; name: string } | { kind: 'OTHER' };

/** Owner and Admin: what the company bought, what it can use, and asking for more. */
export function PlanBillingScreen({ navigation }: Props) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { width } = useResponsive();
  const { data, error, busy, reload } = useLoad(getCompanyBilling, []);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [message, setMessage] = useState('');
  const [seats, setSeats] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const open = (next: Ask) => {
    setMessage('');
    setSeats(String(Math.max(1, data?.activeUsers ?? 1)));
    setFormError(null);
    setAsk(next);
  };

  async function send() {
    if (!ask || sending) return;
    const users = Number(seats);
    if (ask.kind === 'PLAN' && (!Number.isInteger(users) || users < 1)) return setFormError('Enter how many users you need');
    if (ask.kind === 'OTHER' && message.trim().length < 5) return setFormError('Tell us what you need');
    const text = message.trim();
    const input: NewRequest =
      ask.kind === 'PLAN'
        ? { kind: 'PLAN', planId: ask.planId, seats: users, ...(text ? { message: text } : {}) }
        : ask.kind === 'FEATURE'
          ? { kind: 'FEATURE', module: ask.module, ...(text ? { message: text } : {}) }
          : { kind: 'OTHER', message: text };
    setSending(true);
    try {
      await sendRequest(input);
      setAsk(null);
      reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Could not send the request.'));
    } finally {
      setSending(false);
    }
  }

  const waiting = (key: ModuleKey) => data?.requests.some(r => r.status === 'OPEN' && r.module === key);

  return (
    <PlatformPage title="Plan & billing" subtitle={data ? planLine(data) : undefined} icon="card-outline" onBack={navigation.canGoBack() ? navigation.goBack : undefined} loaded={Boolean(data)} error={error} busy={busy} onReload={reload}>
      {data ? (
        <>
          {data.lapsed ? (
            <View style={styles.notice} accessibilityRole="alert">
              <Ionicons name="alert-circle" size={18} color={theme.colors.danger} />
              <Text style={styles.noticeText}>Your plan ended on {longDate(data.endsAt)}. Your data is safe; choose a plan below to get every feature back.</Text>
            </View>
          ) : null}

          <ResponsiveGrid columns={width >= 760 ? 3 : 1} gap={14}>
            <Fact label="Plan" value={data.plan} />
            <Fact label="Active users" value={data.userLimit ? `${data.activeUsers} of ${data.userLimit}` : String(data.activeUsers)} />
            <Fact label={data.status === 'TRIAL' ? 'Trial ends' : 'Paid until'} value={data.endsAt ? longDate(data.endsAt) : 'No end date'} />
          </ResponsiveGrid>

          <Panel title="Your features" icon="apps-outline" subtitle="Ask for a feature your plan does not have" action={{ label: 'Write to us', onPress: () => open({ kind: 'OTHER' }) }}>
            <ResponsiveGrid columns={width >= 760 ? 2 : 1} gap={28}>
              {data.modules.map(m => (
                <View key={m.key} style={styles.feature}>
                  <Ionicons name={MODULE_META[m.key].icon} size={18} color={m.has ? theme.colors.primary : theme.colors.textFaint} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.name}>{MODULE_META[m.key].label}</Text>
                    <Text style={styles.muted}>{MODULE_META[m.key].hint}</Text>
                  </View>
                  {m.has ? <StatusBadge label="On" tone="success" /> : waiting(m.key) ? <StatusBadge label="Asked" tone="warning" /> : <TextButton label="Ask" hint={`Ask for ${MODULE_META[m.key].label}`} onPress={() => open({ kind: 'FEATURE', module: m.key })} />}
                </View>
              ))}
            </ResponsiveGrid>
          </Panel>

          <SectionTitle>Plans</SectionTitle>
          <ResponsiveGrid columns={width >= 1000 ? 4 : width >= 620 ? 2 : 1} gap={14}>
            {data.plans.map(p => (
              <PlanCard key={p.id} plan={p} current={p.id === data.planId && !data.lapsed}>
                {p.pricePerUser > 0 ? (
                  <View style={{ flexDirection: 'row' }}>
                    <ActionButton label={p.id === data.planId ? 'Renew or add users' : 'Ask for this plan'} icon="paper-plane-outline" variant={p.highlight ? 'primary' : 'outline'} onPress={() => open({ kind: 'PLAN', planId: p.id, name: p.name })} />
                  </View>
                ) : null}
              </PlanCard>
            ))}
          </ResponsiveGrid>

          <Panel title="Invoices" icon="receipt-outline" subtitle="From EnterpriseCRM Pro to your company">
            {data.invoices.length === 0 ? <Text style={styles.muted}>No invoices yet.</Text> : null}
            {data.invoices.map(i => (
              <View key={i.id} style={styles.feature}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.name}>{`${i.number} · ${rupees(i.total)}`}</Text>
                  <Text style={styles.muted}>{`${i.plan}, ${i.seats} users × ${i.months} months · ${longDate(i.createdAt)}`}</Text>
                </View>
                <StatusBadge label={INVOICE_TONE[i.status][0]} tone={INVOICE_TONE[i.status][1]} />
              </View>
            ))}
          </Panel>

          {data.requests.length ? (
            <Panel title="Your requests" icon="mail-unread-outline">
              {data.requests.map(r => (
                <View key={r.id} style={styles.feature}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.name}>{requestTitle(r)}</Text>
                    <Text style={styles.muted}>{[r.message, `${r.by}, ${longDate(r.createdAt)}`].filter(Boolean).join(' · ')}</Text>
                    {r.reply ? <Text style={styles.reply}>{`Answer: ${r.reply}`}</Text> : null}
                  </View>
                  <StatusBadge label={REQUEST_TONE[r.status][0]} tone={REQUEST_TONE[r.status][1]} />
                </View>
              ))}
            </Panel>
          ) : null}
        </>
      ) : null}

      <Sheet open={Boolean(ask)} title={ask?.kind === 'PLAN' ? `Ask for ${ask.name}` : ask?.kind === 'FEATURE' ? `Ask for ${MODULE_META[ask.module].label}` : 'Write to us'} error={formError} onClose={() => setAsk(null)}>
        {ask?.kind === 'PLAN' ? <InputField label="Number of users" required icon="people-outline" keyboardType="number-pad" value={seats} onChangeText={v => setSeats(v.replace(/\D/g, ''))} maxLength={6} hint="We send an invoice for one year. The plan starts when it is paid." /> : null}
        <InputField label="Message" required={ask?.kind === 'OTHER'} multiline value={message} onChangeText={setMessage} maxLength={1000} placeholder="Anything we should know" />
        <Button label="Send request" onPress={send} loading={sending} />
      </Sheet>
    </PlatformPage>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.fact}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

function TextButton({ label, hint, onPress }: { label: string; hint: string; onPress: () => void }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Text onPress={onPress} accessibilityRole="button" accessibilityLabel={hint} style={styles.textButton}>
      {label}
    </Text>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    notice: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: theme.radius.md, backgroundColor: theme.colors.dangerSoft, marginBottom: 14 },
    noticeText: { flex: 1, color: theme.colors.text, fontSize: 14, lineHeight: 20 },
    fact: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: 16, marginBottom: 14 },
    factValue: { color: theme.colors.text, fontSize: 20, fontWeight: '800', marginTop: 3 },
    feature: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    name: { color: theme.colors.text, fontSize: 14.5, fontWeight: '700' },
    muted: { color: theme.colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 1 },
    reply: { color: theme.colors.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 4 },
    textButton: { color: theme.colors.primary, fontSize: 14, fontWeight: '800', padding: 8 },
  });
