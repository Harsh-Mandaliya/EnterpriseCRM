import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { getApiErrorMessage } from '@/api/client';
import { getAccess, setModule, setRoleModule, type CompanyAccess, type LimitedRole, type ModuleSwitch, type SwitchState } from '@/api/platform.api';
import { Panel } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { ScreenState } from '@/components/common/ScreenState';
import { SkeletonCard } from '@/components/motion/Skeleton';
import { useResponsive } from '@/hooks/useResponsive';
import { useLoad } from '@/screens/platform/PlatformKit';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import { MODULE_KEYS, MODULE_META, type ModuleKey } from '@/utils/modules';

const ROLES: { role: LimitedRole; label: string }[] = [
  { role: 'ADMIN', label: 'Admin' },
  { role: 'MANAGER', label: 'Manager' },
  { role: 'SALES', label: 'Sales' },
  { role: 'EMPLOYEE', label: 'Staff' },
];

/** Follow the plan, always on, or always off. */
export function Switch3({ name, value, onChange, disabled }: { name: string; value: Pick<ModuleSwitch, 'plan' | 'set'>; onChange: (s: SwitchState) => void; disabled?: boolean }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const options: [SwitchState, string, string][] = [
    ['plan', `Plan: ${value.plan ? 'on' : 'off'}`, theme.colors.primary],
    ['on', 'On', theme.colors.success],
    ['off', 'Off', theme.colors.textMuted],
  ];
  return (
    <View style={[styles.switch, disabled && { opacity: 0.6 }]} accessibilityRole="radiogroup" accessibilityLabel={name}>
      {options.map(([state, label, color], i) => {
        const selected = value.set === state;
        return (
          <Pressable
            key={state}
            disabled={disabled}
            onPress={() => !selected && onChange(state)}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={`${name}: ${label}`}
            style={[styles.option, i > 0 && styles.divider, selected && { backgroundColor: color }]}
          >
            <Text style={[styles.optionText, selected && { color: theme.colors.surface }]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** What one company may use, and what each role in it sees. */
export function AccessEditor({ companyId }: { companyId: string }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { width } = useResponsive();
  const { data, error, reload, setData } = useLoad(() => getAccess(companyId), [companyId]);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async (change: () => Promise<unknown>) => {
    if (saving) return;
    setSaving(true);
    setProblem(null);
    try {
      await change();
      setData(await getAccess(companyId));
    } catch (err) {
      setProblem(getApiErrorMessage(err, 'Could not save the change.'));
    } finally {
      setSaving(false);
    }
  };

  if (error) return <ScreenState kind="error" message={error} onRetry={reload} />;
  if (!data) return <SkeletonCard lines={6} />;

  const roleHas = (a: CompanyAccess, role: LimitedRole, key: ModuleKey) => !a.rolesOff[role].includes(key);
  const on = data.modules.filter(m => m.has).map(m => m.key);

  return (
    <>
      {problem ? (
        <Text style={styles.problem} accessibilityRole="alert">
          {problem}
        </Text>
      ) : null}
      <Panel title={`What ${data.name} can use`} icon="apps-outline" subtitle="“Plan” follows what they bought. “On” gives it as an extra. “Off” hides it from everyone there.">
        {data.lapsed ? <Text style={styles.warning}>The plan has ended, so extras are paused until it is renewed.</Text> : null}
        <ResponsiveGrid columns={width >= 960 ? 2 : 1} gap={32}>
          {data.modules.map(m => (
            <View key={m.key} style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.name}>{MODULE_META[m.key].label}</Text>
                <Text style={[styles.hint, m.has && { color: theme.colors.success }]}>{m.has ? 'They have it' : 'They do not have it'}</Text>
              </View>
              <Switch3 name={MODULE_META[m.key].label} value={m} disabled={saving} onChange={state => save(() => setModule([companyId], m.key, state))} />
            </View>
          ))}
        </ResponsiveGrid>
      </Panel>

      <Panel title="What each role sees" icon="key-outline" subtitle="Untick to hide a feature from a role. The owner always sees everything the company has.">
        <View style={styles.gridHead}>
          <Text style={[styles.hint, styles.gridName]}>Feature</Text>
          {ROLES.map(r => (
            <Text key={r.role} style={[styles.hint, styles.headCell]}>
              {r.label}
            </Text>
          ))}
        </View>
        {MODULE_KEYS.filter(k => on.includes(k)).map(key => (
          <View key={key} style={styles.gridRow}>
            <Text style={[styles.name, styles.gridName]}>{MODULE_META[key].label}</Text>
            {ROLES.map(({ role, label }) => {
              const checked = roleHas(data, role, key);
              return (
                <Pressable
                  key={role}
                  disabled={saving}
                  onPress={() => save(() => setRoleModule(companyId, role, key, !checked))}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  accessibilityLabel={`${MODULE_META[key].label} for ${label}`}
                  style={styles.cell}
                >
                  <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={22} color={checked ? theme.colors.primary : theme.colors.textFaint} />
                </Pressable>
              );
            })}
          </View>
        ))}
        <Text style={[styles.hint, { marginTop: 12 }]}>This can only take away. What a role may do inside a feature stays as it is; staff, for example, never see quotations.</Text>
      </Panel>
    </>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    problem: { color: theme.colors.danger, backgroundColor: theme.colors.dangerSoft, borderRadius: 10, padding: 12, marginBottom: 14, fontSize: 14 },
    warning: { color: theme.colors.text, backgroundColor: theme.colors.warningSoft, borderRadius: 10, padding: 12, marginBottom: 8, fontSize: 14 },
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    rowText: { flexGrow: 1, flexShrink: 1, minWidth: 130 },
    name: { color: theme.colors.text, fontSize: 14.5, fontWeight: '700' },
    hint: { color: theme.colors.textMuted, fontSize: 12.5, lineHeight: 17 },
    switch: { flexDirection: 'row', borderRadius: 10, borderWidth: 1, borderColor: theme.colors.borderStrong, overflow: 'hidden' },
    option: { minHeight: 36, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surface },
    divider: { borderLeftWidth: 1, borderLeftColor: theme.colors.borderStrong },
    optionText: { color: theme.colors.textSecondary, fontSize: 12.5, fontWeight: '700' },
    gridHead: { flexDirection: 'row', paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: theme.colors.border },
    gridRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    gridName: { flex: 1, paddingRight: 8 },
    headCell: { width: 58, textAlign: 'center' },
    cell: { width: 58, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  });
