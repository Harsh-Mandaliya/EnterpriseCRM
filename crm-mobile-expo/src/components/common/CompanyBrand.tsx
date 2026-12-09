import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import { APP_LOGO } from '@/components/brand/AppSplash';

/**
 * Company logo + display name from the active theme. Falls back to
 * the app logo when the company has none or it fails to load.
 */
export function CompanyBrand({
  size = 40,
  showName = true,
  subtitle,
  logoUrl,
  displayName,
}: {
  size?: number;
  showName?: boolean;
  subtitle?: string;
  /** Override (e.g. live preview while editing). */
  logoUrl?: string | null;
  displayName?: string;
}) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [failed, setFailed] = useState(false);

  const name = displayName ?? theme.brand.displayName;
  const logo = logoUrl !== undefined ? logoUrl : theme.brand.logoUrl;


  return (
    <View style={styles.row} accessibilityRole="header" accessibilityLabel={name}>
      {logo && !failed ? (
        <Image
          source={{ uri: logo }}
          onError={() => setFailed(true)}
          style={[styles.logo, { width: size, height: size, borderRadius: theme.radius.md }]}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
      ) : (
        <Image
          source={APP_LOGO}
          style={[styles.logo, { width: size, height: size, borderRadius: theme.radius.md }]}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
      )}

      {showName ? (
        <View style={styles.texts}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          {subtitle ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    logo: {
      backgroundColor: theme.colors.surface,
    },
    badge: {
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.primary,
    },
    initials: {
      color: theme.colors.onPrimary,
      fontWeight: '800',
    },
    texts: {
      marginLeft: theme.spacing.sm,
      flexShrink: 1,
    },
    name: {
      color: theme.colors.text,
      fontSize: 17,
      fontWeight: '800',
    },
    subtitle: {
      color: theme.colors.textMuted,
      fontSize: 12,
      marginTop: 2,
    },
  });
}
