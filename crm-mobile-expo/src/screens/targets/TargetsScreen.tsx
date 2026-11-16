import { useCallback, useEffect, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { getApiErrorMessage } from '@/api/client';
import { getTargets, setTarget, type TargetRow, type Targets } from '@/api/work.api';
import { BarChart } from '@/components/charts/BarChart';
import { Kpi, KpiRow, MeterRow, Panel } from '@/components/common/Panel';
import { ScreenState } from '@/components/common/ScreenState';
import { HeroHeader } from '@/components/graphics/HeroHeader';
import { formatCompactCurrency } from '@/components/motion/AnimatedNumber';
import { PressableScale } from '@/components/motion/PressableScale';
import { SkeletonCard } from '@/components/motion/Skeleton';
import { parseMoney } from '@/hooks/useForm';
import { useAppSelector } from '@/hooks/useRedux';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { useResponsive } from '@/hooks/useResponsive';
import type { AppStackParamList } from '@/navigation/types';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';

type Props = NativeStackScreenProps<AppStackParamList, 'Targets'>;

const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const shift = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number);
  return monthOf(new Date(y, m - 1 + by, 1));
};
const monthLabel = (month: string) => new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

/**
 * Monthly sales target against deals won. A sales rep sees their own
 * row; a manager their team; Owner and Admin everyone. Owner, Admin and
 * Manager can set the target (the server checks the scope).
 */
export function TargetsScreen({ navigation }: Props) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const layout = useResponsive();
  const me = useAppSelector(state => state.auth.user);
  const canSet = me?.role === 'OWNER' || me?.role === 'ADMIN' || me?.role === 'MANAGER';

  const [month, setMonth] = useState(monthOf(new Date()));
  const [data, setData] = useState<Targets | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await getTargets(month));
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load targets.'));
    }
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);
  useRefreshOnFocus(load);

  const save = async (row: TargetRow) => {
    const amount = parseMoney(drafts[row.userId] ?? '');
    if (!Number.isFinite(amount) || amount < 0) {
      Alert.alert('Target', 'Enter an amount of 0 or more.');
      return;
    }
    setSaving(row.userId);
    try {
      await setTarget(row.userId, month, amount);
      setDrafts(d => ({ ...d, [row.userId]: '' }));
      await load();
    } catch (err) {
      Alert.alert('Could not save the target', getApiErrorMessage(err));
    } finally {
      setSaving(null);
    }
  };

  const color = (percent: number | null) => (percent === null ? theme.colors.textMuted : percent >= 100 ? theme.colors.success : percent >= 60 ? theme.colors.warning : theme.colors.danger);

  const header = (
    <HeroHeader
      title="Sales targets"
      subtitle={data ? `${monthLabel(month)} · ${data.total.percent === null ? 'no target set' : `${data.total.percent}% achieved`}` : monthLabel(month)}
      icon="flag-outline"
      onBack={navigation.canGoBack() ? navigation.goBack : undefined}
    />
  );

  if (!data) {
    return (
      <View style={styles.screen}>
        {header}
        <View style={styles.content}>{error ? <ScreenState kind="error" message={error} onRetry={load} /> : [0, 1].map(i => <SkeletonCard key={i} lines={3} />)}</View>
      </View>
    );
  }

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
        <View style={styles.monthRow}>
          <PressableScale onPress={() => setMonth(shift(month, -1))} accessibilityRole="button" accessibilityLabel="Previous month" style={styles.navBtn}>
            <Ionicons name="chevron-back" size={18} color={theme.colors.text} />
          </PressableScale>
          <Text style={styles.monthText}>{monthLabel(month)}</Text>
          <PressableScale onPress={() => setMonth(shift(month, 1))} accessibilityRole="button" accessibilityLabel="Next month" style={styles.navBtn}>
            <Ionicons name="chevron-forward" size={18} color={theme.colors.text} />
          </PressableScale>
        </View>

        <KpiRow>
          <Kpi label="Target" value={data.total.target} money icon="flag-outline" color={theme.colors.primary} />
          <Kpi label="Achieved (won)" value={data.total.achieved} money icon="trophy-outline" color={theme.colors.success} />
          <Kpi label="Still to go" value={Math.max(0, data.total.target - data.total.achieved)} money icon="trending-up-outline" color={theme.colors.warning} />
          <Kpi label="Achieved" value={data.total.percent ?? 0} suffix="%" icon="speedometer-outline" color={color(data.total.percent)} />
        </KpiRow>

        {data.rows.length === 0 ? (
          <ScreenState kind="empty" title="No sales people to show" message="Targets are for Managers and Sales reps you are responsible for." />
        ) : (
          <>
            {data.rows.length > 1 ? (
              <Panel title="Achieved by person" icon="stats-chart-outline" subtitle="Deals won this month · hover or touch a bar">
                <BarChart data={data.rows.map(r => ({ label: r.name.split(' ')[0], value: r.achieved, color: color(r.percent) }))} format={formatCompactCurrency} />
              </Panel>
            ) : null}

            <Panel title={canSet ? 'Targets by person' : 'My target'} icon="people-outline" subtitle={canSet ? 'Type an amount and save to set or change a target' : 'Set by your manager'}>
              {data.rows.map(row => (
                <View key={row.userId} style={styles.person}>
                  <MeterRow
                    label={`${row.name} · ${row.role === 'MANAGER' ? 'Manager' : 'Sales'}`}
                    value={row.achieved}
                    max={Math.max(row.target, row.achieved, 1)}
                    color={color(row.percent)}
                    display={`${formatCompactCurrency(row.achieved)} of ${row.target ? formatCompactCurrency(row.target) : 'no target'}${row.percent === null ? '' : ` · ${row.percent}%`}`}
                  />
                  <Text style={styles.meta}>
                    {row.deals} deal(s) won{row.target > row.achieved ? ` · ${formatCompactCurrency(row.target - row.achieved)} to go` : row.target ? ' · target met' : ''}
                  </Text>
                  {canSet ? (
                    <View style={styles.setRow}>
                      <TextInput
                        underlineColorAndroid="transparent"
                        value={drafts[row.userId] ?? ''}
                        onChangeText={v => setDrafts(d => ({ ...d, [row.userId]: v }))}
                        placeholder={row.target ? `Change (now ₹${row.target.toLocaleString('en-IN')})` : 'Target amount in ₹'}
                        placeholderTextColor={theme.colors.textFaint}
                        keyboardType="numeric"
                        style={styles.input}
                        accessibilityLabel={`Target for ${row.name}`}
                      />
                      <PressableScale onPress={() => save(row)} disabled={saving === row.userId || !(drafts[row.userId] ?? '').trim()} accessibilityRole="button" accessibilityLabel={`Save target for ${row.name}`} style={styles.saveBtn}>
                        <Text style={styles.saveText}>{saving === row.userId ? 'Saving…' : 'Save'}</Text>
                      </PressableScale>
                    </View>
                  ) : null}
                </View>
              ))}
            </Panel>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.colors.background },
    content: { padding: 16, paddingBottom: 60, width: '100%', maxWidth: 820, alignSelf: 'center' },
    monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, marginBottom: 14 },
    navBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
    monthText: { color: theme.colors.text, fontSize: 16, fontWeight: '800', minWidth: 150, textAlign: 'center' },
    person: { paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    meta: { color: theme.colors.textMuted, fontSize: 12, marginTop: -4, marginBottom: 8 },
    setRow: { flexDirection: 'row', gap: 8, marginBottom: 6 },
    input: { flex: 1, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, paddingHorizontal: 12, paddingVertical: 9, color: theme.colors.text, backgroundColor: theme.colors.surface },
    saveBtn: { paddingHorizontal: 16, justifyContent: 'center', borderRadius: theme.radius.md, backgroundColor: theme.colors.primary, minHeight: 40 },
    saveText: { color: theme.colors.onPrimary, fontWeight: '800', fontSize: 13 },
  });
}
