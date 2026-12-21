import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import type { CompanyRequest, Plan, PlanInvoice, PlanState } from '@/api/platform.api';
import { StatusBadge, type BadgeTone } from '@/components/common/StatusBadge';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import { CORE_MODULES, MODULE_KEYS, MODULE_META } from '@/utils/modules';

/* Pieces shown both to the master admin and on a company's Plan & billing page. */

export const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const longDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/** "Growth · trial until 5 Jan 2027" */
export function planLine(s: PlanState): string {
  if (s.status === 'NONE') return 'No plan';
  if (s.lapsed) return `${s.plan} · ended, on the free plan now`;
  if (s.status === 'TRIAL') return `${s.plan} · trial until ${longDate(s.endsAt)}`;
  return s.endsAt ? `${s.plan} · paid until ${longDate(s.endsAt)}` : `${s.plan} · no end date`;
}

export function PlanBadge({ state }: { state: PlanState }) {
  const [label, tone]: [string, BadgeTone] = state.suspended
    ? ['Paused', 'danger']
    : state.lapsed
      ? ['Plan ended', 'danger']
      : state.status === 'TRIAL'
        ? [`${state.plan} trial`, 'warning']
        : [state.plan, 'success'];
  return <StatusBadge label={label} tone={tone} />;
}

export const INVOICE_TONE: Record<PlanInvoice['status'], [string, BadgeTone]> = { OPEN: ['Not paid', 'warning'], PAID: ['Paid', 'success'], VOID: ['Cancelled', 'neutral'] };
export const REQUEST_TONE: Record<CompanyRequest['status'], [string, BadgeTone]> = { OPEN: ['Waiting', 'warning'], APPROVED: ['Approved', 'success'], DECLINED: ['Declined', 'danger'] };

export const requestTitle = (r: CompanyRequest) =>
  r.kind === 'FEATURE' && r.module ? `Feature: ${MODULE_META[r.module].label}` : r.kind === 'PLAN' ? `Plan: ${r.plan?.name ?? '—'}, ${r.seats} user${r.seats === 1 ? '' : 's'}` : 'Message';

export function PlanCard({ plan, current, children, style }: { plan: Omit<Plan, 'companies'> & { companies?: number }; current?: boolean; children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const has = (key: (typeof MODULE_KEYS)[number]) => CORE_MODULES.includes(key) || plan.modules.includes(key);
  return (
    <View style={[styles.card, (current || plan.highlight) && { borderColor: theme.colors.primary, borderWidth: 2, padding: 17 }, !plan.isActive && { opacity: 0.65 }, style]}>
      <View style={styles.head}>
        <Text style={styles.name}>{plan.name}</Text>
        {current ? <StatusBadge label="Your plan" tone="success" /> : plan.highlight ? <StatusBadge label="Most popular" tone="primary" /> : null}
        {plan.isActive ? null : <StatusBadge label="Not sold" />}
      </View>
      {plan.tagline ? <Text style={styles.muted}>{plan.tagline}</Text> : null}
      <Text style={styles.price}>
        {plan.pricePerUser ? rupees(plan.pricePerUser) : 'Free'}
        {plan.pricePerUser ? <Text style={styles.per}> per user a month + GST</Text> : null}
      </Text>
      <Text style={styles.muted}>{`Up to ${plan.maxUsers.toLocaleString('en-IN')} users`}</Text>
      <View style={styles.list}>
        {MODULE_KEYS.map(key => (
          <View key={key} style={styles.row}>
            <Ionicons name={has(key) ? 'checkmark-circle' : 'remove-circle-outline'} size={17} color={has(key) ? theme.colors.success : theme.colors.textFaint} />
            <Text style={[styles.item, !has(key) && { color: theme.colors.textMuted }]}>{MODULE_META[key].label}</Text>
          </View>
        ))}
      </View>
      {children}
    </View>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    card: { flex: 1, backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: 18, marginBottom: 14 },
    head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    name: { color: theme.colors.text, fontSize: 18, fontWeight: '800' },
    muted: { color: theme.colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 2 },
    price: { color: theme.colors.text, fontSize: 24, fontWeight: '800', marginTop: 12 },
    per: { color: theme.colors.textMuted, fontSize: 13, fontWeight: '500' },
    list: { marginTop: 14, marginBottom: 14, gap: 7, flexGrow: 1 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    item: { flex: 1, color: theme.colors.text, fontSize: 14 },
  });
