import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { getApiErrorMessage } from '@/api/client';
import { createUser, deleteUser, listUsers, updateUser } from '@/api/users.api';
import { Button } from '@/components/common/Button';
import { ActionButton } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { ScreenState } from '@/components/common/ScreenState';
import { Sheet } from '@/components/common/Sheet';
import { StatusBadge } from '@/components/common/StatusBadge';
import { ChoiceField, InputField } from '@/components/form/fields';
import { rules, useForm } from '@/hooks/useForm';
import { useAppSelector } from '@/hooks/useRedux';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { PasswordStrength } from '@/screens/auth/components/PasswordStrength';
import { passwordProblems } from '@/screens/auth/ResetPasswordScreen';
import { Chips, HeaderButton, PlatformPage, ROLE_META, ROLE_ORDER, SearchBox, useLoad } from '@/screens/platform/PlatformKit';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import type { Role, TeamUser } from '@/types';
import { confirmAction } from '@/utils/confirm';

/** Same rule as the server: only the owner manages admins, nobody the owner. */
const canManage = (me: Role | undefined, target: Role) => target !== 'OWNER' && (me === 'OWNER' || (me === 'ADMIN' && target !== 'ADMIN'));

/** Owner and Admin: the people of the company, their roles and access. */
export function UserManagementScreen() {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const me = useAppSelector(state => state.auth.user);
  const { data, error, busy, reload } = useLoad(listUsers, []);
  useRefreshOnFocus(reload);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<Role | 'ALL'>('ALL');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<TeamUser | null>(null);

  const text = query.trim().toLowerCase();
  const shown = (data ?? []).filter(u => (role === 'ALL' || u.role === role) && `${u.name} ${u.email}`.toLowerCase().includes(text));
  const roles = ROLE_ORDER.filter(r => canManage(me?.role, r));

  return (
    <PlatformPage
      title="People"
      subtitle={data ? `${data.length} ${data.length === 1 ? 'person' : 'people'} · ${data.filter(u => u.isActive).length} active` : undefined}
      icon="people-outline"
      right={<HeaderButton icon="person-add-outline" label="Add person" text="Add" onPress={() => setAdding(true)} />}
      toolbar={
        <>
          <SearchBox value={query} onChange={setQuery} placeholder="Search name or e-mail" />
          <Chips label="Role" value={role} onChange={setRole} options={[{ value: 'ALL', label: 'Everyone' }, ...ROLE_ORDER.map(value => ({ value, label: ROLE_META[value].plural }))]} />
        </>
      }
      loaded={Boolean(data)}
      error={error}
      busy={busy}
      onReload={reload}
    >
      {shown.length === 0 ? <ScreenState kind="empty" title="Nobody found" message="Try another name or role, or add a person." /> : null}
      <ResponsiveGrid gap={14}>
        {shown.map(u => (
          <View key={u.id} style={[styles.card, !u.isActive && styles.inactive]}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{u.name.slice(0, 1).toUpperCase()}</Text>
            </View>
            <View style={styles.body}>
              <Text style={styles.name} numberOfLines={1}>
                {u.name}
              </Text>
              <Text style={styles.muted} numberOfLines={1}>
                {u.email}
              </Text>
              <View style={styles.badges}>
                <StatusBadge label={ROLE_META[u.role].label} tone={ROLE_META[u.role].tone} />
                {u.isActive ? null : <StatusBadge label="Deactivated" tone="danger" />}
              </View>
            </View>
            {u.id !== me?.id && canManage(me?.role, u.role) ? (
              <Pressable onPress={() => setEditing(u)} accessibilityRole="button" accessibilityLabel={`Edit ${u.name}`} hitSlop={8} style={styles.edit}>
                <Ionicons name="create-outline" size={19} color={theme.colors.primary} />
              </Pressable>
            ) : null}
          </View>
        ))}
      </ResponsiveGrid>
      {adding ? <AddSheet roles={roles} onClose={() => setAdding(false)} onDone={reload} /> : null}
      {editing ? <EditSheet user={editing} roles={roles} onClose={() => setEditing(null)} onDone={reload} /> : null}
    </PlatformPage>
  );
}

const roleOptions = (roles: Role[]) => roles.map(value => ({ value, label: ROLE_META[value].label }));

function AddSheet({ roles, onClose, onDone }: { roles: Role[]; onClose: () => void; onDone: () => void }) {
  const form = useForm<{ name: string; email: string; password: string; role: Role }>(
    { name: '', email: '', password: '', role: 'SALES' },
    {
      name: rules.minLength('Name', 2),
      email: value => rules.required('E-mail')(value) ?? rules.email(value),
      password: value => {
        const problems = passwordProblems(value);
        return problems.length ? `Needs ${problems.join(', ')}` : undefined;
      },
    },
  );
  const { values, setField } = form;
  const submit = form.handleSubmit(async v => {
    await createUser({ name: v.name.trim(), email: v.email.trim().toLowerCase(), password: v.password, role: v.role });
    onDone();
    onClose();
  }, "Couldn't add this person.");

  return (
    <Sheet open title="Add a person" onClose={onClose} error={form.formError}>
      <InputField label="Name" required icon="person-outline" value={values.name} onChangeText={v => setField('name', v)} onBlur={() => form.touch('name')} error={form.errorFor('name')} autoCapitalize="words" maxLength={100} />
      <InputField label="E-mail" required icon="mail-outline" value={values.email} onChangeText={v => setField('email', v)} onBlur={() => form.touch('email')} error={form.errorFor('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
      <InputField label="First password" required icon="lock-closed-outline" value={values.password} onChangeText={v => setField('password', v)} onBlur={() => form.touch('password')} error={form.errorFor('password')} secureTextEntry autoCapitalize="none" autoCorrect={false} hint="Give it to them; they can change it under My profile" />
      <PasswordStrength password={values.password} />
      <ChoiceField label="Role" options={roleOptions(roles)} value={values.role} onChange={v => setField('role', v)} />
      <Button label="Add person" onPress={submit} loading={form.submitting} />
    </Sheet>
  );
}

function EditSheet({ user, roles, onClose, onDone }: { user: TeamUser; roles: Role[]; onClose: () => void; onDone: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const [name, setName] = useState(user.name);
  const [role, setRole] = useState<Role>(user.role);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const run = async (action: () => Promise<unknown>) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await action();
      onDone();
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save the change.'));
    } finally {
      setSaving(false);
    }
  };

  const save = () => {
    if (name.trim().length < 2) return setError('Name needs at least 2 characters');
    run(() => updateUser(user.id, { name: name.trim(), ...(role !== user.role ? { role } : {}) }));
  };
  const toggle = async () => {
    if (user.isActive && !(await confirmAction(`Deactivate ${user.name}?`, 'They are signed out and cannot sign in. Their records stay.', 'Deactivate'))) return;
    run(() => updateUser(user.id, { isActive: !user.isActive }));
  };
  const remove = async () => {
    if (await confirmAction(`Remove ${user.name}?`, 'The account is deleted and cannot be brought back. To keep it, deactivate instead.', 'Remove')) run(() => deleteUser(user.id));
  };

  return (
    <Sheet open title={user.name} onClose={onClose} error={error}>
      <Text style={[styles.muted, { marginBottom: 14 }]}>{user.email}</Text>
      <InputField label="Name" required icon="person-outline" value={name} onChangeText={setName} maxLength={100} />
      <ChoiceField label="Role" options={roleOptions(roles)} value={role} onChange={setRole} />
      <Button label="Save" onPress={save} loading={saving} />
      <View style={styles.actions}>
        <ActionButton label={user.isActive ? 'Deactivate' : 'Activate'} icon={user.isActive ? 'pause-outline' : 'play-outline'} variant="outline" disabled={saving} onPress={toggle} />
        <ActionButton label="Remove" icon="trash-outline" variant="danger" disabled={saving} onPress={remove} />
      </View>
    </Sheet>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    card: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: 14, marginBottom: 14 },
    inactive: { opacity: 0.7 },
    avatar: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primaryLight },
    avatarText: { color: theme.colors.primary, fontSize: 18, fontWeight: '800' },
    body: { flex: 1, minWidth: 0 },
    name: { color: theme.colors.text, fontSize: 15.5, fontWeight: '700' },
    muted: { color: theme.colors.textMuted, fontSize: 13, marginTop: 1 },
    badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 7 },
    edit: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primaryLight },
    actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  });
