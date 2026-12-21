import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';

/** A short form over the page: from the bottom on phones, centred on wide screens. */
export function Sheet({ open, title, onClose, error, children }: { open: boolean; title: string; onClose: () => void; error?: string | null; children: ReactNode }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const wide = useWindowDimensions().width >= 640;
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.frame, wide && styles.center]}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.card, wide ? styles.cardWide : { paddingBottom: insets.bottom }]}>
          <View style={styles.head}>
            <Text style={styles.title} accessibilityRole="header">
              {title}
            </Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close form">
              <Ionicons name="close" size={22} color={theme.colors.textMuted} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {error ? (
              <Text style={styles.error} accessibilityRole="alert">
                {error}
              </Text>
            ) : null}
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    frame: { flex: 1, justifyContent: 'flex-end' },
    center: { justifyContent: 'center', alignItems: 'center', padding: 24 },
    backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: theme.colors.overlay },
    card: { maxHeight: '92%', backgroundColor: theme.colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
    cardWide: { width: 520, maxWidth: '100%', borderRadius: 20 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 18, borderBottomWidth: 1, borderBottomColor: theme.colors.border },
    title: { flex: 1, color: theme.colors.text, fontSize: 18, fontWeight: '800' },
    body: { padding: 18 },
    error: { color: theme.colors.danger, backgroundColor: theme.colors.dangerSoft, borderRadius: 10, padding: 11, fontSize: 14, lineHeight: 19, marginBottom: 14 },
  });
