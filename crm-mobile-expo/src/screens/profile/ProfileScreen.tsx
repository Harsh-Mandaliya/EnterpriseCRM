import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { ActionButton, InfoRow, Panel, type IconName } from '@/components/common/Panel';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { StatusBadge } from '@/components/common/StatusBadge';
import { PressableScale } from '@/components/motion/PressableScale';
import { useAppDispatch, useAppSelector } from '@/hooks/useRedux';
import { useResponsive } from '@/hooks/useResponsive';
import type { AppStackParamList } from '@/navigation/types';
import { logout } from '@/redux/slices/authSlice';
import { dateOf, PlatformPage, ROLE_META } from '@/screens/platform/PlatformKit';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import { confirmAction } from '@/utils/confirm';

type Props = NativeStackScreenProps<AppStackParamList, 'Profile'>;

/** Every role: who I am here, and the settings of my own account. */
export function ProfileScreen({ navigation }: Props) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const dispatch = useAppDispatch();
  const { width } = useResponsive();
  const me = useAppSelector(state => state.auth.user);
  if (!me) return null;

  const links: { route: 'AccountDetails' | 'ChangePassword' | 'ThemeSettings'; icon: IconName; title: string; text: string }[] = [
    { route: 'AccountDetails', icon: 'person-circle-outline', title: 'Account details', text: 'Your name, phone, job title and sign-in e-mail' },
    ...(me.authProvider === 'GOOGLE' ? [] : [{ route: 'ChangePassword' as const, icon: 'lock-closed-outline' as const, title: 'Change password', text: 'Signs out your other devices' }]),
    { route: 'ThemeSettings', icon: 'color-palette-outline', title: 'Theme', text: 'Colours, light or dark' },
  ];

  const signOut = async () => {
    if (await confirmAction('Sign out?', 'You will need your password to sign in again.', 'Sign out')) dispatch(logout());
  };

  return (
    <PlatformPage title="My profile" subtitle="Your own account" icon="person-circle-outline" onBack={navigation.canGoBack() ? navigation.goBack : undefined} loaded error={null} busy={false} onReload={() => undefined}>
      <ResponsiveGrid columns={width >= 760 ? 2 : 1} gap={14}>
        <View style={styles.card}>
          <View style={styles.person}>
            <View style={styles.avatar}>
              <Text style={styles.initial}>{me.name.slice(0, 1).toUpperCase()}</Text>
            </View>
            <View style={styles.names}>
              <Text style={styles.name}>{me.name}</Text>
              <Text style={styles.muted}>{me.email}</Text>
              <View style={styles.badge}>
                <StatusBadge label={ROLE_META[me.role].label} tone={ROLE_META[me.role].tone} />
              </View>
            </View>
          </View>
          <InfoRow icon="business-outline" label="Company" value={me.company?.name} />
          <InfoRow icon="briefcase-outline" label="Job title" value={me.jobTitle} />
          <InfoRow icon="call-outline" label="Phone" value={me.phone} />
          <InfoRow icon="calendar-outline" label="Since" value={dateOf(me.createdAt)} />
        </View>

        <Panel title="Settings" icon="settings-outline">
          {links.map(l => (
            <PressableScale key={l.route} onPress={() => navigation.navigate(l.route)} accessibilityRole="button" accessibilityLabel={l.title} style={styles.link}>
              <Ionicons name={l.icon} size={20} color={theme.colors.primary} />
              <View style={styles.names}>
                <Text style={styles.linkTitle}>{l.title}</Text>
                <Text style={styles.muted}>{l.text}</Text>
              </View>
              <Ionicons name="chevron-forward" size={17} color={theme.colors.textFaint} />
            </PressableScale>
          ))}
          <View style={styles.signOut}>
            <ActionButton label="Sign out" icon="log-out-outline" variant="danger" onPress={signOut} />
          </View>
        </Panel>
      </ResponsiveGrid>
    </PlatformPage>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    card: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: 16, marginBottom: 14 },
    person: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 12 },
    avatar: { width: 64, height: 64, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primaryLight },
    initial: { color: theme.colors.primary, fontSize: 26, fontWeight: '800' },
    names: { flex: 1, minWidth: 0 },
    name: { color: theme.colors.text, fontSize: 19, fontWeight: '800' },
    muted: { color: theme.colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 1 },
    badge: { marginTop: 7 },
    link: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    linkTitle: { color: theme.colors.text, fontSize: 15, fontWeight: '700' },
    signOut: { flexDirection: 'row', marginTop: 16 },
  });
