import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { getApiErrorMessage } from '@/api/client';
import { decideRequest, listRequests, type CompanyRequest } from '@/api/platform.api';
import { Button } from '@/components/common/Button';
import { ActionButton } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { ScreenState } from '@/components/common/ScreenState';
import { Sheet } from '@/components/common/Sheet';
import { StatusBadge } from '@/components/common/StatusBadge';
import { InputField } from '@/components/form/fields';
import { useResponsive } from '@/hooks/useResponsive';
import type { PlatformStackParamList } from '@/navigation/PlatformNavigator';
import { ago } from '@/screens/dashboard/DashboardKit';
import { REQUEST_TONE, requestTitle } from '@/screens/platform/PlanParts';
import { Chips, MoreButton, PlatformPage, usePagedList } from '@/screens/platform/PlatformKit';
import { useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';

type Props = NativeStackScreenProps<PlatformStackParamList, 'PlatformRequests'>;

const RESULT: Record<CompanyRequest['kind'], string> = {
  FEATURE: 'The feature is switched on for this company at once.',
  PLAN: 'An invoice for one year is made. The plan starts when it is paid.',
  OTHER: 'The company sees your answer on its Plan & billing page.',
};

/** What companies ask for. Approving does the work. */
export function PlatformRequestsScreen({ navigation }: Props) {
  const styles = useThemedStyles(makeStyles);
  const { isDesktop } = useResponsive();
  const [status, setStatus] = useState<CompanyRequest['status']>('OPEN');
  const { data, error, busy, reload, more, loadingMore, hasMore } = usePagedList(page => listRequests({ status, page }), [status]);
  const [deciding, setDeciding] = useState<{ request: CompanyRequest; answer: 'APPROVED' | 'DECLINED' } | null>(null);
  const [reply, setReply] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const start = (request: CompanyRequest, answer: 'APPROVED' | 'DECLINED') => {
    setReply('');
    setProblem(null);
    setDeciding({ request, answer });
  };

  async function send() {
    if (!deciding || saving) return;
    setSaving(true);
    setProblem(null);
    try {
      await decideRequest(deciding.request.id, deciding.answer, reply.trim() || undefined);
      setDeciding(null);
      reload();
    } catch (err) {
      setProblem(getApiErrorMessage(err, 'Could not send the answer.'));
    } finally {
      setSaving(false);
    }
  }

  const declining = deciding?.answer === 'DECLINED';

  return (
    <PlatformPage
      title="Requests"
      subtitle="What companies ask you for"
      icon="mail-unread-outline"
      onBack={navigation.goBack}
      toolbar={
        <Chips
          label="Status"
          value={status}
          onChange={setStatus}
          options={[
            { value: 'OPEN', label: 'Waiting' },
            { value: 'APPROVED', label: 'Approved' },
            { value: 'DECLINED', label: 'Declined' },
          ]}
        />
      }
      loaded={Boolean(data)}
      error={error}
      busy={busy}
      onReload={reload}
    >
      {data?.items.length === 0 ? <ScreenState kind="empty" title={status === 'OPEN' ? 'Nothing is waiting' : 'No requests here'} message="Owners and admins send requests from their Plan & billing page." /> : null}
      <ResponsiveGrid columns={isDesktop ? 2 : 1} gap={14}>
        {data?.items.map(r => (
          <View key={r.id} style={styles.card}>
            <View style={styles.head}>
              <Text style={styles.title}>{requestTitle(r)}</Text>
              <StatusBadge label={REQUEST_TONE[r.status][0]} tone={REQUEST_TONE[r.status][1]} />
            </View>
            <Text style={styles.company} onPress={() => navigation.navigate('PlatformCompany', { id: r.company.id, name: r.company.name })} accessibilityRole="link">
              {r.company.name}
            </Text>
            <Text style={styles.muted}>{`${r.by} · ${ago(r.createdAt)}`}</Text>
            {r.message ? <Text style={styles.message}>{r.message}</Text> : null}
            {r.reply ? <Text style={styles.muted}>{`Your answer: ${r.reply}`}</Text> : null}
            {r.status === 'OPEN' ? (
              <View style={styles.buttons}>
                <ActionButton label={r.kind === 'OTHER' ? 'Answer' : 'Approve'} icon="checkmark" onPress={() => start(r, 'APPROVED')} />
                <ActionButton label="Decline" icon="close" variant="outline" onPress={() => start(r, 'DECLINED')} />
              </View>
            ) : null}
          </View>
        ))}
      </ResponsiveGrid>
      {data && hasMore ? <MoreButton shown={data.items.length} total={data.total} busy={loadingMore} onPress={more} /> : null}

      <Sheet open={Boolean(deciding)} title={deciding ? `${declining ? 'Decline' : 'Approve'}: ${requestTitle(deciding.request)}` : ''} onClose={() => setDeciding(null)} error={problem}>
        {deciding ? <Text style={[styles.muted, styles.result]}>{`${deciding.request.company.name}. ${declining ? 'Nothing changes for them.' : RESULT[deciding.request.kind]}`}</Text> : null}
        <InputField label="Your answer" multiline value={reply} onChangeText={setReply} maxLength={1000} placeholder="They will read this" />
        <Button label={declining ? 'Decline request' : 'Approve request'} variant={declining ? 'secondary' : 'primary'} onPress={send} loading={saving} />
      </Sheet>
    </PlatformPage>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    card: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: 16, marginBottom: 14 },
    head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    title: { flex: 1, color: theme.colors.text, fontSize: 16, fontWeight: '800' },
    company: { color: theme.colors.primary, fontSize: 14, fontWeight: '700', marginTop: 4, alignSelf: 'flex-start' },
    muted: { color: theme.colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 2 },
    result: { fontSize: 14, marginBottom: 14 },
    message: { color: theme.colors.text, fontSize: 14, lineHeight: 20, marginTop: 8 },
    buttons: { flexDirection: 'row', gap: 10, marginTop: 14 },
  });
