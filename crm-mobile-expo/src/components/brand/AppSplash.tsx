import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Image, StyleSheet, Text, View } from 'react-native';

import { useReducedMotion } from '@/components/motion/motion';
import { useTheme } from '@/theme/ThemeProvider';

export const APP_LOGO = require('../../../assets/logo.png');
/** Width / height of assets/logo.png. */
export const APP_LOGO_RATIO = 1178 / 755;

/** How long the start-up splash stays at least, so its animation can finish. */
export const SPLASH_MIN_MS = 1400;

/** Same colours as the native splash in app.json, so the hand-over is seamless. */
const BG_LIGHT = '#FFFFFF';
const BG_DARK = '#0B1120';

/**
 * Start-up screen shown while the session is restored: the logo rises
 * and settles, the name fades in, and a thin bar runs underneath.
 */
export function AppSplash() {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const logo = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const text = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const bar = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduced) return;
    Animated.sequence([
      Animated.spring(logo, { toValue: 1, friction: 6, tension: 60, useNativeDriver: true }),
      Animated.timing(text, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
    const loop = Animated.loop(
      Animated.timing(bar, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [bar, logo, reduced, text]);

  const dark = theme.isDark;
  const width = 220;

  return (
    <View
      style={[styles.root, { backgroundColor: dark ? BG_DARK : BG_LIGHT }]}
      accessibilityRole="progressbar"
      accessibilityLabel="Loading EnterpriseCRM Pro"
    >
      <Animated.View
        style={{
          opacity: logo,
          transform: [
            { translateY: logo.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) },
            { scale: logo.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] }) },
          ],
        }}
      >
        <Image source={APP_LOGO} style={{ width, height: width / APP_LOGO_RATIO }} resizeMode="contain" accessibilityIgnoresInvertColors />
      </Animated.View>

      <Animated.View
        style={{
          alignItems: 'center',
          opacity: text,
          transform: [{ translateY: text.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
        }}
      >
        <Text style={[styles.name, { color: dark ? '#F8FAFC' : '#0B1A4A' }]}>
          EnterpriseCRM <Text style={styles.pro}>Pro</Text>
        </Text>
        <Text style={[styles.tagline, { color: dark ? '#94A3B8' : '#5B6B8C' }]}>Sales · Billing · Teams</Text>
      </Animated.View>

      <View style={[styles.track, { backgroundColor: dark ? '#1E293B' : '#E3ECFB' }]}>
        <Animated.View
          style={[
            styles.thumb,
            {
              transform: [{ translateX: bar.interpolate({ inputRange: [0, 1], outputRange: [-60, 140] }) }],
            },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  name: { marginTop: 22, fontSize: 24, fontWeight: '800', letterSpacing: 0.3 },
  pro: { color: '#1E6BFF' },
  tagline: { marginTop: 6, fontSize: 13, fontWeight: '600', letterSpacing: 1.2, textTransform: 'uppercase' },
  track: { marginTop: 34, width: 140, height: 4, borderRadius: 2, overflow: 'hidden' },
  thumb: { width: 60, height: 4, borderRadius: 2, backgroundColor: '#1E9BFF' },
});
