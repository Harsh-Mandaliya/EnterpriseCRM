import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Button } from '@/components/common/Button';
import { HeroHeader } from '@/components/graphics/HeroHeader';
import type { AppStackParamList } from '@/navigation/types';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import type { Role } from '@/types';
import { MODULE_META, ROUTE_MODULE } from '@/utils/modules';

export const APP_ROLE_LABEL: Record<Role, string> = { OWNER: 'Owner', ADMIN: 'Admin', MANAGER: 'Manager', SALES: 'Salesperson', EMPLOYEE: 'Employee' };

/** Covers a page whose feature the company or the role does not have. */
export function LockedPage({ route, onHome, onPlans }: { route: string; onHome: () => void; onPlans?: () => void }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const module = ROUTE_MODULE[route as keyof AppStackParamList];
  const label = module ? MODULE_META[module].label : 'This page';
  return (
    <View style={styles.cover}>
      <HeroHeader title={label} onBack={onHome} />
      <View style={styles.body}>
        <View style={styles.icon}>
          <Ionicons name="lock-closed-outline" size={26} color={theme.colors.primary} />
        </View>
        <Text style={styles.title}>{label} is not switched on for you</Text>
        <Text style={styles.text}>{onPlans ? 'See which features your plan has, or ask for this one.' : 'Ask your company owner or admin if you need it.'}</Text>
        <Button label={onPlans ? 'See plan & billing' : 'Back to home'} onPress={onPlans ?? onHome} style={styles.button} />
      </View>
    </View>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    cover: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: theme.colors.background },
    body: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
    icon: { width: 60, height: 60, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primaryLight, marginBottom: 14 },
    title: { color: theme.colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
    text: { color: theme.colors.textMuted, fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 6, maxWidth: 360 },
    button: { marginTop: 18, minWidth: 220 },
  });
