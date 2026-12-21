import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { listLog } from '@/api/platform.api';
import { Panel } from '@/components/common/Panel';
import { ScreenState } from '@/components/common/ScreenState';
import type { PlatformStackParamList } from '@/navigation/PlatformNavigator';
import { ago } from '@/screens/dashboard/DashboardKit';
import { MoreButton, PlatformPage, usePagedList } from '@/screens/platform/PlatformKit';
import { useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';

/** What the master admins changed. */
export function PlatformLogScreen({ navigation }: NativeStackScreenProps<PlatformStackParamList, 'PlatformLog'>) {
  const styles = useThemedStyles(makeStyles);
  const { data, error, busy, reload, more, loadingMore, hasMore } = usePagedList(page => listLog(page), []);
  return (
    <PlatformPage title="Activity log" subtitle="Every change made in this console" icon="reader-outline" onBack={navigation.goBack} loaded={Boolean(data)} error={error} busy={busy} onReload={reload}>
      {data?.items.length === 0 ? <ScreenState kind="empty" message="Changes to plans, features and invoices appear here." /> : null}
      {data?.items.length ? (
        <Panel title="Changes" icon="reader-outline" subtitle="Newest first">
          {data.items.map(r => (
            <View key={r.id} style={styles.row}>
              <Text style={styles.text}>{r.text}</Text>
              <Text style={styles.muted}>{`${r.by} · ${ago(r.at)}`}</Text>
            </View>
          ))}
        </Panel>
      ) : null}
      {data && hasMore ? <MoreButton shown={data.items.length} total={data.total} busy={loadingMore} onPress={more} /> : null}
    </PlatformPage>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    row: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    text: { color: theme.colors.text, fontSize: 14.5, fontWeight: '600' },
    muted: { color: theme.colors.textMuted, fontSize: 13, marginTop: 2 },
  });
