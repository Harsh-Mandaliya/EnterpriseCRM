import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { getApiErrorMessage } from '@/api/client';
import { listAccess, setModule, type AccessRow, type SwitchState } from '@/api/platform.api';
import { ActionButton, Panel } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { ScreenState } from '@/components/common/ScreenState';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { PickerField } from '@/components/form/fields';
import { PressableScale } from '@/components/motion/PressableScale';
import type { PlatformStackParamList } from '@/navigation/PlatformNavigator';
import { AccessEditor, Switch3 } from '@/screens/platform/AccessEditor';
import { PlanBadge } from '@/screens/platform/PlanParts';
import { PlatformPage, SearchBox, useLoad } from '@/screens/platform/PlatformKit';
import { useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import { confirmAction } from '@/utils/confirm';
import { placeOf } from '@/utils/india';
import { MODULE_KEYS, MODULE_META, type ModuleKey } from '@/utils/modules';

type Props = NativeStackScreenProps<PlatformStackParamList, 'PlatformAccess'>;

/** Which company gets what: one company at a time, or one feature for all. */
export function PlatformAccessScreen({ navigation, route }: Props) {
  const [view, setView] = useState<'company' | 'feature'>('company');
  const [companyId, setCompanyId] = useState<string | null>(route.params?.companyId ?? null);
  const { data, error, busy, reload } = useLoad(listAccess, []);

  return (
    <PlatformPage
      title="Features & roles"
      subtitle="Decide what each company gets, and what each role in it sees"
      icon="key-outline"
      onBack={navigation.goBack}
      toolbar={
        <View style={{ maxWidth: 420, width: '100%', marginBottom: 14 }}>
          <SegmentedControl
            accessibilityLabel="View"
            value={view}
            onChange={next => {
              setView(next);
              reload();
            }}
            options={[
              { value: 'company', label: 'By company' },
              { value: 'feature', label: 'By feature' },
            ]}
          />
        </View>
      }
      loaded={Boolean(data)}
      error={error}
      busy={busy}
      onReload={reload}
    >
      {data && view === 'company' ? (
        companyId ? (
          <>
            <PickerField label="Company" icon="business-outline" items={data.map(c => ({ id: c.id, title: c.name, subtitle: placeOf(c) ?? undefined }))} value={companyId} onChange={setCompanyId} allowClear />
            <AccessEditor key={companyId} companyId={companyId} />
          </>
        ) : (
          <CompanyPicker rows={data} onPick={setCompanyId} />
        )
      ) : null}
      {data && view === 'feature' ? <ByFeature rows={data} onChanged={reload} /> : null}
    </PlatformPage>
  );
}

function CompanyPicker({ rows, onPick }: { rows: AccessRow[]; onPick: (id: string) => void }) {
  const styles = useThemedStyles(makeStyles);
  const [query, setQuery] = useState('');
  const found = rows.filter(r => `${r.name} ${r.city ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()));
  if (rows.length === 0) return <ScreenState kind="empty" message="Companies appear here when they register." />;
  return (
    <>
      <SearchBox value={query} onChange={setQuery} placeholder="Find a company" />
      <ResponsiveGrid gap={14}>
        {found.map(c => (
          <PressableScale key={c.id} onPress={() => onPick(c.id)} accessibilityRole="button" accessibilityLabel={`Features of ${c.name}`} style={styles.card}>
            <Text style={styles.name}>{c.name}</Text>
            <Text style={styles.muted}>{`${placeOf(c) ?? 'No location yet'} · ${c.modules.filter(m => m.has).length} of ${c.modules.length} features on`}</Text>
            <PlanBadge state={c} />
          </PressableScale>
        ))}
      </ResponsiveGrid>
      {found.length === 0 ? <ScreenState kind="empty" title="No companies found" /> : null}
    </>
  );
}

function ByFeature({ rows, onChanged }: { rows: AccessRow[]; onChanged: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const [key, setKey] = useState<ModuleKey>('ai');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const label = MODULE_META[key].label;
  const of = (r: AccessRow) => r.modules.find(m => m.key === key)!;

  const change = async (ids: string[], state: SwitchState) => {
    if (saving || !ids.length) return;
    setSaving(true);
    setProblem(null);
    try {
      await setModule(ids, key, state);
      onChanged();
    } catch (err) {
      setProblem(getApiErrorMessage(err, 'Could not save the change.'));
    } finally {
      setSaving(false);
    }
  };
  const all = async (state: SwitchState, what: string) => {
    if (await confirmAction(`${what}?`, `This changes ${label} for all ${rows.length} companies.`, 'Change all')) change(rows.map(r => r.id), state);
  };

  return (
    <>
      <PickerField label="Feature" icon="apps-outline" items={MODULE_KEYS.map(k => ({ id: k, title: MODULE_META[k].label, subtitle: MODULE_META[k].hint }))} value={key} onChange={v => v && setKey(v as ModuleKey)} />
      <Panel title={label} icon={MODULE_META[key].icon} subtitle={`${rows.filter(r => of(r).has).length} of ${rows.length} companies have it`}>
        <View style={styles.buttons}>
          <ActionButton label="All on" icon="checkmark-circle-outline" variant="outline" disabled={saving} onPress={() => all('on', `Switch ${label} on for everyone`)} />
          <ActionButton label="All off" icon="close-circle-outline" variant="outline" disabled={saving} onPress={() => all('off', `Switch ${label} off for everyone`)} />
          <ActionButton label="All follow plan" icon="pricetags-outline" variant="outline" disabled={saving} onPress={() => all('plan', `Let ${label} follow each plan`)} />
        </View>
        {problem ? <Text style={styles.problem}>{problem}</Text> : null}
        {rows.map(r => (
          <View key={r.id} style={styles.row}>
            <View style={styles.rowText}>
              <Text style={styles.name}>{r.name}</Text>
              <Text style={styles.muted}>{`${r.plan}${r.lapsed ? ' (ended)' : ''} · ${of(r).has ? 'has it' : 'does not have it'}`}</Text>
            </View>
            <Switch3 name={`${label} for ${r.name}`} value={of(r)} disabled={saving} onChange={state => change([r.id], state)} />
          </View>
        ))}
      </Panel>
    </>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    card: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: 16, marginBottom: 14, gap: 6 },
    name: { color: theme.colors.text, fontSize: 15, fontWeight: '700' },
    muted: { color: theme.colors.textMuted, fontSize: 13, lineHeight: 18 },
    buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 10 },
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    rowText: { flexGrow: 1, flexShrink: 1, minWidth: 160 },
    problem: { color: theme.colors.danger, fontSize: 14, marginBottom: 8 },
  });
