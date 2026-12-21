import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { getApiErrorMessage } from '@/api/client';
import { listPlans, savePlan, type Plan } from '@/api/platform.api';
import { Button } from '@/components/common/Button';
import { ActionButton } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { Sheet } from '@/components/common/Sheet';
import { FieldShell, InputField } from '@/components/form/fields';
import { PressableScale } from '@/components/motion/PressableScale';
import { useResponsive } from '@/hooks/useResponsive';
import type { PlatformStackParamList } from '@/navigation/PlatformNavigator';
import { PlanCard } from '@/screens/platform/PlanParts';
import { HeaderButton, PlatformPage, useLoad } from '@/screens/platform/PlatformKit';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import { CORE_MODULES, MODULE_KEYS, MODULE_META, type ModuleKey } from '@/utils/modules';

type Props = NativeStackScreenProps<PlatformStackParamList, 'PlatformPlans'>;

/** The plans we sell: price, size and features. */
export function PlatformPlansScreen({ navigation }: Props) {
  const styles = useThemedStyles(makeStyles);
  const { width } = useResponsive();
  const { data, error, busy, reload } = useLoad(listPlans, []);
  const [editing, setEditing] = useState<Plan | 'new' | null>(null);
  return (
    <PlatformPage
      title="Plans"
      subtitle="What you sell, the price and the features inside"
      icon="pricetags-outline"
      onBack={navigation.goBack}
      right={<HeaderButton icon="add" label="New plan" text="Plan" onPress={() => setEditing('new')} />}
      loaded={Boolean(data)}
      error={error}
      busy={busy}
      onReload={reload}
    >
      <ResponsiveGrid columns={width >= 1000 ? 4 : width >= 620 ? 2 : 1} gap={14}>
        {data?.map(p => (
          <PlanCard key={p.id} plan={p}>
            <Text style={styles.count}>{`${p.companies} ${p.companies === 1 ? 'company uses' : 'companies use'} it`}</Text>
            <View style={styles.row}>
              <ActionButton label="Edit" icon="create-outline" variant="outline" onPress={() => setEditing(p)} />
            </View>
          </PlanCard>
        ))}
      </ResponsiveGrid>
      {editing ? <PlanSheet plan={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={reload} /> : null}
    </PlatformPage>
  );
}

function PlanSheet({ plan, onClose, onDone }: { plan: Plan | null; onClose: () => void; onDone: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const [name, setName] = useState(plan?.name ?? '');
  const [tagline, setTagline] = useState(plan?.tagline ?? '');
  const [price, setPrice] = useState(String(plan?.pricePerUser ?? ''));
  const [users, setUsers] = useState(String(plan?.maxUsers ?? 10));
  const [modules, setModules] = useState<ModuleKey[]>(plan?.modules ?? []);
  const [highlight, setHighlight] = useState(plan?.highlight ?? false);
  const [isActive, setActive] = useState(plan?.isActive ?? true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving) return;
    const amount = Number(price);
    const limit = Number(users);
    if (name.trim().length < 2) return setError('Give the plan a name');
    if (price.trim() === '' || !Number.isFinite(amount) || amount < 0) return setError('Enter a price; 0 makes it free');
    if (!Number.isInteger(limit) || limit < 1) return setError('Enter how many users the plan allows');
    setSaving(true);
    setError(null);
    try {
      await savePlan({ name: name.trim(), tagline: tagline.trim() || null, pricePerUser: amount, maxUsers: limit, modules, highlight, isActive }, plan?.id);
      onDone();
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save the plan.'));
    } finally {
      setSaving(false);
    }
  }

  const toggle = (key: ModuleKey) => setModules(list => (list.includes(key) ? list.filter(k => k !== key) : [...list, key]));

  return (
    <Sheet open title={plan ? `Edit ${plan.name}` : 'New plan'} onClose={onClose} error={error}>
      <InputField label="Name" required value={name} onChangeText={setName} maxLength={40} />
      <InputField label="Short description" value={tagline} onChangeText={setTagline} maxLength={120} />
      <InputField label="Price per user a month" required prefix="₹" keyboardType="decimal-pad" value={price} onChangeText={v => setPrice(v.replace(/[^\d.]/g, ''))} maxLength={9} hint="Before GST. A new price counts for new invoices only." />
      <InputField label="Most users" required keyboardType="number-pad" value={users} onChangeText={v => setUsers(v.replace(/\D/g, ''))} maxLength={6} />
      <FieldShell label="Features" hint={plan?.companies ? `This changes what ${plan.companies} ${plan.companies === 1 ? 'company' : 'companies'} can use, at once.` : undefined}>
        {MODULE_KEYS.map(key => {
          const core = CORE_MODULES.includes(key);
          return <Check key={key} label={MODULE_META[key].label} checked={core || modules.includes(key)} disabled={core} onPress={() => toggle(key)} />;
        })}
      </FieldShell>
      <Check label="Show as most popular" checked={highlight} onPress={() => setHighlight(v => !v)} />
      <Check label="Sell this plan" checked={isActive} onPress={() => setActive(v => !v)} />
      <View style={styles.save}>
        <Button label="Save plan" onPress={save} loading={saving} />
      </View>
    </Sheet>
  );
}

function Check({ label, checked, disabled, onPress }: { label: string; checked: boolean; disabled?: boolean; onPress: () => void }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <PressableScale onPress={onPress} disabled={disabled} accessibilityRole="checkbox" accessibilityState={{ checked, disabled }} accessibilityLabel={label} style={[styles.check, disabled && styles.off]}>
      <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={21} color={checked ? theme.colors.primary : theme.colors.textFaint} />
      <Text style={styles.checkText}>{disabled ? `${label} (always)` : label}</Text>
    </PressableScale>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    count: { color: theme.colors.textMuted, fontSize: 13, marginBottom: 10 },
    row: { flexDirection: 'row' },
    check: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
    off: { opacity: 0.55 },
    checkText: { color: theme.colors.text, fontSize: 14.5 },
    save: { marginTop: 14 },
  });
