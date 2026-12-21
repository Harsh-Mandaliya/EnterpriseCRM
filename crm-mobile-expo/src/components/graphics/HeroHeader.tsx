import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { NativeStackHeaderProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useShell } from '@/components/layout/ShellContext';
import { PressableScale } from '@/components/motion/PressableScale';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * The bar at the top of every screen: back, title, actions.
 * Flat and calm, so the page itself has the attention.
 */
export function HeroHeader({
  title,
  subtitle,
  onBack,
  right,
}: {
  title: string;
  subtitle?: string;
  /** Kept for the callers; the sidebar already shows the page's icon. */
  icon?: IconName;
  onBack?: () => void;
  right?: React.ReactNode;
  compact?: boolean;
}) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { menuPage, sidebar } = useShell();

  return (
    <View style={[styles.wrap, sidebar && styles.wide, { paddingTop: insets.top + 10 }]} accessibilityRole="header">
      {onBack && !menuPage ? (
        <Pressable onPress={onBack} hitSlop={8} accessibilityRole="button" accessibilityLabel="Go back" style={styles.lead}>
          <Ionicons name="arrow-back" size={20} color={theme.colors.text} />
        </Pressable>
      ) : null}
      <View style={styles.titles}>
        <Text style={[styles.title, sidebar && { fontSize: 22 }]} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? <View style={styles.right}>{right}</View> : null}
    </View>
  );
}

/** Button in the header: an icon, or an icon with a word. */
export function HeaderButton({ icon, label, text, badge, onPress, disabled }: { icon: IconName; label: string; text?: string; badge?: number; onPress: () => void; disabled?: boolean }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <PressableScale onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} style={[styles.button, text ? styles.buttonWide : null]}>
      <Ionicons name={icon} size={18} color={theme.colors.primary} />
      {text ? <Text style={styles.buttonText}>{text}</Text> : null}
      {badge ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge > 9 ? '9+' : badge}</Text>
        </View>
      ) : null}
    </PressableScale>
  );
}

/** The same bar for screens that let the navigator draw their header. */
export function StackHeader({ options, route, navigation, back }: NativeStackHeaderProps) {
  return <HeroHeader title={options.title ?? route.name} onBack={back ? navigation.goBack : undefined} />;
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    wrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 14,
      paddingBottom: 12,
      backgroundColor: theme.colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: theme.colors.border,
    },
    wide: { paddingHorizontal: 24, minHeight: 72 },
    lead: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surfaceAlt },
    titles: { flex: 1, minWidth: 0 },
    title: { color: theme.colors.text, fontSize: 19, fontWeight: '800', letterSpacing: -0.3 },
    subtitle: { color: theme.colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 1 },
    right: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    button: { minWidth: 40, height: 40, borderRadius: 12, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primaryLight },
    buttonWide: { paddingHorizontal: 13 },
    buttonText: { color: theme.colors.primary, fontSize: 13, fontWeight: '700' },
    badge: { position: 'absolute', top: -5, right: -5, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.danger },
    badgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  });
