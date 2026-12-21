import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { activityText, getCompany, listActivity } from '@/api/platform.api';
import { BarChart } from '@/components/charts/BarChart';
import { InfoRow, Kpi, KpiRow, Panel } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { formatCompactCurrency } from '@/components/motion/AnimatedNumber';
import { useResponsive } from '@/hooks/useResponsive';
import type { PlatformStackParamList } from '@/navigation/PlatformNavigator';
import { ago, SectionTitle } from '@/screens/dashboard/DashboardKit';
import { AccessEditor } from '@/screens/platform/AccessEditor';
import { CompanyPlanTab } from '@/screens/platform/CompanyPlanTab';
import { PlanBadge, planLine } from '@/screens/platform/PlanParts';
import { Chips, dateOf, monthBars, MoreButton, PersonRow, PlatformPage, ROLE_META, StaffTiles, useLoad, usePagedList } from '@/screens/platform/PlatformKit';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import { placeOf } from '@/utils/india';

type Props = NativeStackScreenProps<PlatformStackParamList, 'PlatformCompany'>;

type Tab = 'overview' | 'access' | 'plan' | 'activity';
const TABS: { value: Tab; label: string }[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'access', label: 'Features & roles' },
  { value: 'plan', label: 'Plan & invoices' },
  { value: 'activity', label: 'Activity' },
];

/** One company: who works there, what it earned and what it is doing. */
export function PlatformCompanyScreen({ navigation, route }: Props) {
  const { id, name } = route.params;
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { isDesktop } = useResponsive();
  const { data: c, error, busy, reload } = useLoad(() => getCompany(id), [id]);
  const [tab, setTab] = useState<Tab>('overview');
  const activity = usePagedList(page => listActivity(id, page), [id]);

  const money = (v: number) => formatCompactCurrency(v, c?.currency);
  const exact = (v: number) => v.toLocaleString('en-IN', { style: 'currency', currency: c?.currency ?? 'INR', maximumFractionDigits: 0 });

  return (
    <PlatformPage
      title={c?.name ?? name}
      subtitle={c ? `${c.code} · ${placeOf(c) ?? 'No location yet'}` : undefined}
      icon="business-outline"
      onBack={navigation.goBack}
      right={c ? <PlanBadge state={c.subscription} /> : undefined}
      toolbar={<Chips label="Section" options={TABS} value={tab} onChange={setTab} />}
      loaded={Boolean(c)}
      error={error}
      busy={busy}
      onReload={() => {
        reload();
        activity.reload();
      }}
    >
      {c && tab === 'access' ? <AccessEditor companyId={id} /> : null}
      {c && tab === 'plan' ? <CompanyPlanTab company={c} onChanged={reload} /> : null}
      {c && tab === 'overview' ? (
        <>
          <View style={styles.money}>
            <Figure label="Their sales received" value={exact(c.revenue)} color={theme.colors.success} />
            <Figure label="They billed" value={exact(c.invoiced)} color={theme.colors.text} />
          </View>

          <SectionTitle>Staff</SectionTitle>
          <StaffTiles staff={c.staff} />

          <SectionTitle>What they created</SectionTitle>
          <KpiRow>
            <Kpi sixth label="Customers" value={c.records.customers} icon="briefcase-outline" color={theme.colors.primary} />
            <Kpi sixth label="Leads" value={c.records.leads} icon="person-add-outline" color={theme.colors.info} />
            <Kpi sixth label="Deals" value={c.records.deals} icon="git-branch-outline" color={theme.colors.accent} hint={`${c.records.dealsWon} won`} />
            <Kpi sixth label="Quotations" value={c.records.quotations} icon="document-outline" color={theme.colors.warning} />
            <Kpi sixth label="Invoices" value={c.records.invoices} icon="receipt-outline" color={theme.colors.success} />
            <Kpi sixth label="Tasks" value={c.records.tasks} icon="checkbox-outline" color={theme.colors.primary} hint={`${c.records.tasksDone} done`} />
          </KpiRow>

          <ResponsiveGrid columns={isDesktop ? 2 : 1} gap={14}>
            <Panel title="Their sales received" icon="bar-chart-outline" subtitle="Last 6 months">
              <BarChart data={monthBars(c.monthlyRevenue)} format={money} highlightLast />
            </Panel>

            <Panel title="Company details" icon="information-circle-outline">
              <InfoRow icon="card-outline" label="Plan" value={planLine(c.subscription)} />
              <InfoRow icon="key-outline" label="Company code" value={c.code} />
              <InfoRow icon="map-outline" label="State" value={c.state} />
              <InfoRow icon="location-outline" label="City" value={c.city} />
              <InfoRow icon="home-outline" label="Address" value={c.contact.address} />
              <InfoRow icon="shield-checkmark-outline" label="GSTIN" value={c.contact.gstin} />
              <InfoRow icon="call-outline" label="Phone" value={c.contact.phone} />
              <InfoRow icon="mail-outline" label="E-mail" value={c.contact.email} />
              <InfoRow icon="calendar-outline" label="Registered" value={dateOf(c.createdAt)} />
              <InfoRow icon="pulse-outline" label="Last active" value={c.lastActivityAt ? ago(c.lastActivityAt) : null} />
            </Panel>

            <Panel
              title="Owner and admins"
              icon="shield-outline"
              action={{ label: 'All people', onPress: () => navigation.navigate('PlatformPeople', { companyId: id, companyName: c.name }) }}
            >
              {c.leaders.map(p => (
                <PersonRow key={p.id} person={p} />
              ))}
            </Panel>
          </ResponsiveGrid>
        </>
      ) : null}
      {c && tab === 'activity' ? (
        <Panel title="What they are doing" icon="pulse-outline" subtitle="Newest first">
          {activity.error ? <Text style={styles.meta}>{activity.error}</Text> : null}
          {activity.data?.items.length === 0 ? <Text style={styles.meta}>No activity yet.</Text> : null}
          {activity.data?.items.map(row => (
            <View key={row.id} style={styles.activity}>
              <Text style={styles.action}>{activityText(row)}</Text>
              <Text style={styles.meta}>{`${row.actor ? `${row.actor.name} (${ROLE_META[row.actor.role].label})` : 'Someone no longer in the company'} · ${ago(row.at)}`}</Text>
            </View>
          ))}
          {activity.data && activity.hasMore ? <MoreButton shown={activity.data.items.length} total={activity.data.total} busy={activity.loadingMore} onPress={activity.more} /> : null}
        </Panel>
      ) : null}
    </PlatformPage>
  );
}

function Figure({ label, value, color }: { label: string; value: string; color: string }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.figure}>
      <Text style={[styles.value, { color }]}>{value}</Text>
      <Text style={styles.meta}>{label}</Text>
    </View>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    money: { flexDirection: 'row', gap: 10, marginBottom: 14 },
    figure: { flex: 1, backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: 16 },
    value: { fontSize: 22, fontWeight: '800' },
    meta: { color: theme.colors.textMuted, fontSize: 13, marginTop: 3, lineHeight: 18 },
    activity: { paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    action: { color: theme.colors.text, fontSize: 14, fontWeight: '600' },
  });
