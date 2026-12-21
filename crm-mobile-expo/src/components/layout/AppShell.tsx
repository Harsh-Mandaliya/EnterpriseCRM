import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Image, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { APP_LOGO } from '@/components/brand/AppSplash';
import type { Menu, MenuItem } from '@/components/layout/menu';
import { ShellContext } from '@/components/layout/ShellContext';
import { motion, useReducedMotion } from '@/components/motion/motion';
import { getPreference, setPreference } from '@/storage/secureStorage';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';

const SIDEBAR_FROM = 1024;
const WIDE = 248;
const NARROW = 72;
const COLLAPSED_KEY = 'sidebar_collapsed';

interface Props {
  menu: Menu;
  brand: { name: string; caption: string; logoUrl?: string | null };
  person: { name: string; role: string };
  /** The screen on show. */
  route: string;
  onNavigate: (item: MenuItem) => void;
  onSignOut: () => void;
  children: ReactNode;
}

/**
 * The frame around every signed-in screen.
 *   desktop  sidebar that can be folded to icons
 *   phone    bottom bar with the main pages, the rest in a drawer
 */
export function AppShell({ menu, brand, person, route, onNavigate, onSignOut, children }: Props) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    getPreference<boolean>(COLLAPSED_KEY).then(saved => setCollapsed(Boolean(saved)));
  }, []);

  const sidebar = width >= SIDEBAR_FROM;
  const sideWidth = collapsed ? NARROW : WIDE;
  const items = useMemo(() => menu.sections.flatMap(s => s.items), [menu]);
  const quick = [menu.home, ...menu.quick].map(r => items.find(i => i.route === r)).filter((i): i is MenuItem => Boolean(i));
  // Forms and detail pages have their own buttons at the bottom.
  const menuPage = items.some(i => i.route === route);
  const bar = !sidebar && menuPage;

  const shell = useMemo(
    () => ({ width: sidebar ? width - sideWidth : width, sidebar, menuPage }),
    [menuPage, sidebar, sideWidth, width],
  );
  const pageInsets = useMemo(() => ({ ...insets, bottom: bar ? 0 : insets.bottom }), [bar, insets]);

  const go = (item: MenuItem) => {
    setOpen(false);
    onNavigate(item);
  };
  const toggle = () => {
    setCollapsed(!collapsed);
    setPreference(COLLAPSED_KEY, !collapsed);
  };

  const side = (mini: boolean) => (
    <SideMenu menu={menu} brand={brand} person={person} route={route} mini={mini} onNavigate={go} onSignOut={onSignOut} />
  );

  return (
    <ShellContext.Provider value={shell}>
      <View style={styles.frame}>
        {sidebar ? (
          <View style={[styles.sidebar, { width: sideWidth }]}>
            {side(collapsed)}
            <Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={collapsed ? 'Expand menu' : 'Collapse menu'} hitSlop={8} style={styles.fold}>
              <Ionicons name={collapsed ? 'chevron-forward' : 'chevron-back'} size={14} color={theme.colors.textMuted} />
            </Pressable>
          </View>
        ) : null}

        <View style={styles.page}>
          <SafeAreaInsetsContext.Provider value={pageInsets}>
            <View style={styles.page}>{children}</View>
          </SafeAreaInsetsContext.Provider>

          {bar ? (
            <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 6) }]} accessibilityRole="tablist">
              {quick.map(item => (
                <BarButton key={item.route} icon={item.icon} label={item.route === menu.home ? 'Home' : item.label} active={item.route === route} onPress={() => go(item)} />
              ))}
              <BarButton icon="menu-outline" label="Menu" active={!quick.some(i => i.route === route)} onPress={() => setOpen(true)} />
            </View>
          ) : null}
        </View>

        <Drawer open={open && !sidebar} onClose={() => setOpen(false)}>
          {side(false)}
        </Drawer>
      </View>
    </ShellContext.Provider>
  );
}

function BarButton({ icon, label, active, onPress }: { icon: MenuItem['icon']; label: string; active: boolean; onPress: () => void }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const color = active ? theme.colors.primary : theme.colors.textMuted;
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={label} style={styles.barButton}>
      <View style={[styles.barIcon, active && { backgroundColor: theme.colors.primaryLight }]}>
        <Ionicons name={active ? (icon.replace('-outline', '') as MenuItem['icon']) : icon} size={20} color={color} />
      </View>
      <Text style={[styles.barLabel, { color }, active && { fontWeight: '800' }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function SideMenu({ menu, brand, person, route, mini, onNavigate, onSignOut }: Omit<Props, 'children'> & { mini: boolean }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const [hovered, setHovered] = useState<string | null>(null);
  return (
    <View style={[styles.menu, { paddingTop: insets.top }]}>
      <View style={[styles.brand, mini && styles.centered]}>
        <Image source={brand.logoUrl ? { uri: brand.logoUrl } : APP_LOGO} style={styles.logo} resizeMode="contain" accessibilityIgnoresInvertColors />
        {mini ? null : (
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.brandName} numberOfLines={2}>
              {brand.name}
            </Text>
            <Text style={styles.brandCaption} numberOfLines={1}>
              {brand.caption}
            </Text>
          </View>
        )}
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.links} showsVerticalScrollIndicator={false}>
        {menu.sections.map((section, i) => (
          <View key={section.title} style={mini && i > 0 ? styles.miniSection : null}>
            {mini ? null : <Text style={styles.sectionTitle}>{section.title}</Text>}
            {section.items.map(item => {
              const active = item.route === route;
              return (
                <Pressable
                  key={item.route}
                  onPress={() => onNavigate(item)}
                  onHoverIn={() => setHovered(item.route)}
                  onHoverOut={() => setHovered(null)}
                  accessibilityRole="link"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={item.label}
                  style={[styles.link, mini && styles.centered, hovered === item.route && { backgroundColor: theme.colors.surfaceAlt }, active && { backgroundColor: theme.colors.primary }]}
                >
                  <Ionicons name={item.icon} size={18} color={active ? theme.colors.onPrimary : theme.colors.textSecondary} />
                  {mini ? null : (
                    <Text style={[styles.linkText, active && { color: theme.colors.onPrimary, fontWeight: '700' }]} numberOfLines={1}>
                      {item.label}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </View>
        ))}
      </ScrollView>

      <View style={[styles.foot, mini && styles.centered, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        {mini ? null : (
          <>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{person.name.slice(0, 1).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.personName} numberOfLines={1}>
                {person.name}
              </Text>
              <Text style={styles.brandCaption} numberOfLines={1}>
                {person.role}
              </Text>
            </View>
          </>
        )}
        <Pressable onPress={onSignOut} accessibilityRole="button" accessibilityLabel="Sign out" hitSlop={8} style={styles.signOut}>
          <Ionicons name="log-out-outline" size={19} color={theme.colors.textMuted} />
        </Pressable>
      </View>
    </View>
  );
}

function Drawer({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const styles = useThemedStyles(makeStyles);
  const reduced = useReducedMotion();
  const slide = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!open) return;
    slide.setValue(reduced ? 1 : 0);
    Animated.timing(slide, { toValue: 1, duration: 200, easing: motion.easing.out, useNativeDriver: motion.useNativeDriver }).start();
  }, [open, reduced, slide]);
  return (
    <Modal visible={open} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View style={[styles.backdrop, { opacity: slide }]}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close menu" />
      </Animated.View>
      <Animated.View style={[styles.drawer, { transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [-300, 0] }) }] }]}>{children}</Animated.View>
    </Modal>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    frame: { flex: 1, flexDirection: 'row', backgroundColor: theme.colors.background },
    page: { flex: 1, minWidth: 0 },
    sidebar: { backgroundColor: theme.colors.surface, borderRightWidth: 1, borderRightColor: theme.colors.border, zIndex: 2 },
    fold: {
      position: 'absolute',
      right: -13,
      top: 24,
      width: 26,
      height: 26,
      borderRadius: 13,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surface,
      borderWidth: 1,
      borderColor: theme.colors.border,
    },
    menu: { flex: 1, backgroundColor: theme.colors.surface },
    centered: { justifyContent: 'center', paddingHorizontal: 0 },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 16, minHeight: 72 },
    logo: { width: 40, height: 32, borderRadius: 6 },
    brandName: { color: theme.colors.text, fontSize: 14.5, fontWeight: '800', lineHeight: 18 },
    brandCaption: { color: theme.colors.textMuted, fontSize: 12, marginTop: 1 },
    links: { paddingHorizontal: 12, paddingBottom: 16 },
    miniSection: { borderTopWidth: 1, borderTopColor: theme.colors.border, marginTop: 8, paddingTop: 8 },
    sectionTitle: { color: theme.colors.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.9, textTransform: 'uppercase', marginTop: 14, marginBottom: 5, paddingHorizontal: 12 },
    link: { flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 40, borderRadius: 10, paddingHorizontal: 12, marginBottom: 2 },
    linkText: { flex: 1, color: theme.colors.textSecondary, fontSize: 14, fontWeight: '600' },
    foot: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: theme.colors.border },
    avatar: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primaryLight },
    avatarText: { color: theme.colors.primary, fontWeight: '800', fontSize: 15 },
    personName: { color: theme.colors.text, fontSize: 13.5, fontWeight: '700' },
    signOut: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
    bar: { flexDirection: 'row', backgroundColor: theme.colors.surface, borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: 6, paddingHorizontal: 4 },
    barButton: { flex: 1, minWidth: 0, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
    barIcon: { width: 48, height: 27, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    barLabel: { fontSize: 11, fontWeight: '600', marginTop: 2 },
    backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: theme.colors.overlay },
    drawer: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 284, maxWidth: '86%', backgroundColor: theme.colors.surface },
  });
