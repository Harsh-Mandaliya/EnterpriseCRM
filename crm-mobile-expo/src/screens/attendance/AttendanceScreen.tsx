import { useCallback, useEffect, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { getApiErrorMessage } from '@/api/client';
import {
  checkIn,
  checkOut,
  decideLeave,
  getMyAttendance,
  getTeamAttendance,
  listLeave,
  requestLeave,
  type AttendanceStatus,
  type LeaveRequest,
  type MyAttendance,
  type TeamAttendance,
} from '@/api/work.api';
import { ActionButton, Kpi, KpiRow, Panel } from '@/components/common/Panel';
import { ScreenState } from '@/components/common/ScreenState';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { DateField, InputField } from '@/components/form/fields';
import { HeroHeader } from '@/components/graphics/HeroHeader';
import { SkeletonCard } from '@/components/motion/Skeleton';
import { useAppSelector } from '@/hooks/useRedux';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { useResponsive } from '@/hooks/useResponsive';
import type { AppStackParamList } from '@/navigation/types';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import { confirmAction } from '@/utils/confirm';
import { toDateInput } from '@/utils/dates';

type Props = NativeStackScreenProps<AppStackParamList, 'Attendance'>;
type Tab = 'me' | 'team' | 'approvals';

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '—');
const dayLabel = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const STATUS_LABEL: Record<AttendanceStatus, string> = { PRESENT: 'Present', HALF_DAY: 'Half day', LEAVE: 'On leave', ABSENT: 'Not in' };

/**
 * Attendance for every role: check in / out and ask for leave. Owner,
 * Admin and Manager also see who is in today and decide leave requests
 * of the people they are responsible for (the server enforces the scope).
 */
export function AttendanceScreen({ navigation, route }: Props) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const layout = useResponsive();
  const me = useAppSelector(state => state.auth.user);
  const leads = me?.role === 'OWNER' || me?.role === 'ADMIN' || me?.role === 'MANAGER';

  const [tab, setTab] = useState<Tab>(route.params?.tab ?? 'me');
  const [mine, setMine] = useState<MyAttendance | null>(null);
  const [team, setTeam] = useState<TeamAttendance | null>(null);
  const [leave, setLeave] = useState<LeaveRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const [from, setFrom] = useState<Date | null>(null);
  const [to, setTo] = useState<Date | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    try {
      const [a, l, t] = await Promise.all([getMyAttendance(), listLeave(), leads ? getTeamAttendance() : Promise.resolve(null)]);
      setMine(a);
      setLeave(l);
      setTeam(t);
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load attendance.'));
    }
  }, [leads]);

  useEffect(() => {
    load();
  }, [load]);
  useRefreshOnFocus(load);

  const act = async (key: string, work: () => Promise<unknown>, failed: string) => {
    setBusy(key);
    try {
      await work();
      await load();
    } catch (err) {
      Alert.alert(failed, getApiErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const askLeave = () => {
    if (!from || !to || reason.trim().length < 3) {
      Alert.alert('Leave request', 'Choose the first day, the last day and give a reason.');
      return;
    }
    act('leave', async () => {
      await requestLeave({ fromDate: toDateInput(from), toDate: toDateInput(to), reason: reason.trim() });
      setFrom(null);
      setTo(null);
      setReason('');
    }, 'Could not send the request');
  };

  const decide = async (item: LeaveRequest, status: 'APPROVED' | 'REJECTED') => {
    const ok = await confirmAction(`${status === 'APPROVED' ? 'Approve' : 'Reject'} leave?`, `${item.user?.name ?? 'This person'} · ${dayLabel(item.fromDate)} to ${dayLabel(item.toDate)} (${item.days} day${item.days > 1 ? 's' : ''})`, status === 'APPROVED' ? 'Approve' : 'Reject');
    if (ok) act(item.id, () => decideLeave(item.id, status), 'Could not save the decision');
  };

  const tone = (s: AttendanceStatus | LeaveRequest['status']) =>
    s === 'PRESENT' || s === 'APPROVED' ? theme.colors.success : s === 'HALF_DAY' || s === 'PENDING' ? theme.colors.warning : s === 'LEAVE' ? theme.colors.info : theme.colors.danger;

  const today = mine?.todayRecord ?? null;
  const pending = leave.filter(l => l.status === 'PENDING' && l.userId !== me?.id);
  const myLeave = leave.filter(l => l.userId === me?.id);

  const header = (
    <HeroHeader
      title="Attendance"
      subtitle={mine ? `${dayLabel(mine.today)} · ${today ? STATUS_LABEL[today.status] : 'Not checked in'}` : 'Check in, leave and approvals'}
      icon="finger-print-outline"
      onBack={navigation.canGoBack() ? navigation.goBack : undefined}
    />
  );

  if (!mine) {
    return (
      <View style={styles.screen}>
        {header}
        <View style={styles.content}>{error ? <ScreenState kind="error" message={error} onRetry={load} /> : [0, 1].map(i => <SkeletonCard key={i} lines={3} />)}</View>
      </View>
    );
  }

  const Tag = ({ label, color }: { label: string; color: string }) => <Text style={[styles.tag, { color, backgroundColor: `${color}1F` }]}>{label}</Text>;

  return (
    <View style={styles.screen}>
      {header}
      <ScrollView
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
        {leads ? (
          <View style={{ marginBottom: 14 }}>
            <SegmentedControl<Tab>
              accessibilityLabel="Attendance view"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'me', label: 'My attendance' },
                { value: 'team', label: 'Team today' },
                { value: 'approvals', label: `Approvals${pending.length ? ` (${pending.length})` : ''}` },
              ]}
            />
          </View>
        ) : null}

        {tab === 'me' ? (
          <>
            <Panel title="Today" icon="today-outline" subtitle={today ? `In ${time(today.checkInAt)} · Out ${time(today.checkOutAt)}` : 'You have not checked in yet'}>
              {today?.status === 'LEAVE' ? (
                <Text style={styles.note}>You are on approved leave today.</Text>
              ) : !today ? (
                <ActionButton label="Check in" icon="log-in-outline" busy={busy === 'in'} onPress={() => act('in', () => checkIn(), 'Could not check in')} />
              ) : !today.checkOutAt ? (
                <ActionButton label="Check out" icon="log-out-outline" variant="outline" busy={busy === 'out'} onPress={() => act('out', checkOut, 'Could not check out')} />
              ) : (
                <Text style={styles.note}>Day complete — {STATUS_LABEL[today.status].toLowerCase()}.</Text>
              )}
            </Panel>

            <KpiRow>
              <Kpi label="Present (month)" value={mine.summary.present} icon="checkmark-circle-outline" color={theme.colors.success} />
              <Kpi label="Half days" value={mine.summary.halfDay} icon="contrast-outline" color={theme.colors.warning} />
              <Kpi label="Leave" value={mine.summary.leave} icon="airplane-outline" color={theme.colors.info} />
              <Kpi label="Requests pending" value={myLeave.filter(l => l.status === 'PENDING').length} icon="hourglass-outline" color={theme.colors.primary} />
            </KpiRow>

            <Panel title="Ask for leave" icon="airplane-outline" subtitle={me?.role === 'OWNER' ? 'Recorded for the team to see' : 'Goes to your manager or admin for approval'}>
              <DateField label="First day" value={from} onChange={setFrom} quickDays={[1, 2, 7]} />
              <DateField label="Last day" value={to} onChange={setTo} quickDays={[1, 2, 7]} />
              <InputField label="Reason" value={reason} onChangeText={setReason} placeholder="e.g. Family function" />
              <ActionButton label="Send request" icon="send-outline" busy={busy === 'leave'} onPress={askLeave} />
            </Panel>

            <Panel title="My leave requests" icon="list-outline">
              {myLeave.length === 0 ? (
                <Text style={styles.note}>No requests yet.</Text>
              ) : (
                myLeave.slice(0, 10).map(l => (
                  <View key={l.id} style={styles.row}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>
                        {dayLabel(l.fromDate)} – {dayLabel(l.toDate)} · {l.days} day{l.days > 1 ? 's' : ''}
                      </Text>
                      <Text style={styles.rowMeta} numberOfLines={2}>
                        {l.reason}
                        {l.decidedBy ? ` · by ${l.decidedBy.name}` : ''}
                        {l.decisionNote ? ` — ${l.decisionNote}` : ''}
                      </Text>
                    </View>
                    <Tag label={l.status} color={tone(l.status)} />
                  </View>
                ))
              )}
            </Panel>

            <Panel title="This month" icon="calendar-outline">
              {mine.records.length === 0 ? (
                <Text style={styles.note}>No attendance recorded this month.</Text>
              ) : (
                mine.records.map(r => (
                  <View key={r.id} style={styles.row}>
                    <Text style={[styles.rowTitle, { flex: 1 }]}>{dayLabel(r.date)}</Text>
                    <Text style={styles.rowMeta}>
                      {time(r.checkInAt)} – {time(r.checkOutAt)}
                    </Text>
                    <Tag label={STATUS_LABEL[r.status]} color={tone(r.status)} />
                  </View>
                ))
              )}
            </Panel>
          </>
        ) : tab === 'team' && team ? (
          <>
            <KpiRow>
              <Kpi label="People" value={team.summary.total} icon="people-outline" color={theme.colors.primary} />
              <Kpi label="In today" value={team.summary.present} icon="checkmark-circle-outline" color={theme.colors.success} />
              <Kpi label="On leave" value={team.summary.leave} icon="airplane-outline" color={theme.colors.info} />
              <Kpi label="Not in" value={team.summary.absent} icon="alert-circle-outline" color={theme.colors.danger} />
            </KpiRow>
            <Panel title={`Team · ${dayLabel(team.date)}`} icon="people-outline" subtitle={me?.role === 'MANAGER' ? 'You and your team' : 'Whole company'}>
              {team.members.map(m => (
                <View key={m.userId} style={styles.row}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>{m.name.charAt(0)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>{m.name}</Text>
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {m.jobTitle || m.role}
                      {m.checkInAt ? ` · in ${time(m.checkInAt)}` : ''}
                      {m.checkOutAt ? ` · out ${time(m.checkOutAt)}` : ''}
                    </Text>
                  </View>
                  <Tag label={STATUS_LABEL[m.status]} color={tone(m.status)} />
                </View>
              ))}
            </Panel>
          </>
        ) : (
          <Panel title="Leave waiting for a decision" icon="shield-checkmark-outline" subtitle="Only requests from people you are responsible for">
            {pending.length === 0 ? (
              <View style={styles.emptyBox}>
                <Ionicons name="checkmark-done-outline" size={26} color={theme.colors.success} />
                <Text style={styles.note}>Nothing waiting. You are up to date.</Text>
              </View>
            ) : (
              pending.map(l => (
                <View key={l.id} style={styles.approval}>
                  <Text style={styles.rowTitle}>
                    {l.user?.name} · {l.user?.role}
                  </Text>
                  <Text style={styles.rowMeta}>
                    {dayLabel(l.fromDate)} – {dayLabel(l.toDate)} · {l.days} day{l.days > 1 ? 's' : ''}
                  </Text>
                  <Text style={[styles.rowMeta, { marginBottom: 10 }]}>{l.reason}</Text>
                  <View style={styles.buttons}>
                    <ActionButton label="Approve" icon="checkmark" busy={busy === l.id} onPress={() => decide(l, 'APPROVED')} />
                    <ActionButton label="Reject" icon="close" variant="danger" disabled={busy === l.id} onPress={() => decide(l, 'REJECTED')} />
                  </View>
                </View>
              ))
            )}
          </Panel>
        )}
      </ScrollView>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.colors.background },
    content: { padding: 16, paddingBottom: 60, width: '100%', maxWidth: 820, alignSelf: 'center' },
    note: { color: theme.colors.textMuted, fontSize: 13, paddingVertical: 6 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    rowTitle: { color: theme.colors.text, fontSize: 14, fontWeight: '700' },
    rowMeta: { color: theme.colors.textMuted, fontSize: 12, marginTop: 2 },
    tag: { fontSize: 10, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, overflow: 'hidden' },
    avatar: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primaryLight },
    avatarText: { color: theme.colors.primary, fontWeight: '800' },
    emptyBox: { alignItems: 'center', gap: 6, paddingVertical: 14 },
    approval: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    buttons: { flexDirection: 'row', gap: 10 },
  });
}
