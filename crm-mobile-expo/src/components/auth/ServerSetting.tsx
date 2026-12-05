import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { apiServerOrigin, checkApiServer, defaultApiServerOrigin, normalizeServer, saveApiServer } from '@/api/client';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';

/**
 * Login screen, phone only: which server the app talks to. An
 * installed APK has an address built in; when the computer running
 * the backend gets a new Wi-Fi address, it is changed here.
 */
export function ServerSetting() {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [current, setCurrent] = useState(apiServerOrigin());
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [state, setState] = useState<'idle' | 'checking' | 'failed'>('idle');

  if (Platform.OS === 'web') return null;

  const save = async () => {
    const origin = normalizeServer(value);
    setState('checking');
    if (!(await checkApiServer(origin))) {
      setState('failed');
      return;
    }
    await saveApiServer(origin);
    setCurrent(origin);
    setState('idle');
    setOpen(false);
  };

  const reset = async () => {
    await saveApiServer(null);
    setCurrent(defaultApiServerOrigin());
    setState('idle');
    setOpen(false);
  };

  return (
    <View style={styles.wrap}>
      {!open ? (
        <Pressable
          onPress={() => {
            setValue(current.replace(/^https?:\/\//, ''));
            setOpen(true);
          }}
          accessibilityRole="button"
          accessibilityLabel={`Server ${current}. Change`}
          hitSlop={8}
          style={styles.row}
        >
          <Ionicons name="server-outline" size={13} color={theme.colors.textMuted} />
          <Text style={styles.small} numberOfLines={1}>
            Server: {current.replace(/^https?:\/\//, '')}
          </Text>
          <Text style={[styles.small, styles.link]}>Change</Text>
        </Pressable>
      ) : (
        <View style={styles.box}>
          <Text style={styles.label}>Server address</Text>
          <TextInput
            underlineColorAndroid="transparent"
            value={value}
            onChangeText={v => {
              setValue(v);
              setState('idle');
            }}
            placeholder="e.g. 192.168.1.20:4000"
            placeholderTextColor={theme.colors.textFaint}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            style={styles.input}
            accessibilityLabel="Server address"
          />
          <Text style={[styles.small, state === 'failed' && { color: theme.colors.danger }]}>
            {state === 'failed'
              ? 'No CRM server answered there. Check the address, that the backend is running, and that this phone is on the same Wi-Fi.'
              : 'The computer running the backend: its Wi-Fi address and port 4000.'}
          </Text>
          <View style={styles.buttons}>
            <Pressable onPress={save} disabled={state === 'checking' || !value.trim()} accessibilityRole="button" style={[styles.btn, { backgroundColor: theme.colors.primary }]}>
              <Text style={[styles.btnText, { color: theme.colors.onPrimary }]}>{state === 'checking' ? 'Checking…' : 'Test & save'}</Text>
            </Pressable>
            <Pressable onPress={reset} accessibilityRole="button" style={styles.btn}>
              <Text style={[styles.btnText, { color: theme.colors.primary }]}>Use built-in</Text>
            </Pressable>
            <Pressable onPress={() => setOpen(false)} accessibilityRole="button" style={styles.btn}>
              <Text style={[styles.btnText, { color: theme.colors.textMuted }]}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    wrap: { marginTop: 14, alignItems: 'center' },
    row: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' },
    small: { color: theme.colors.textMuted, fontSize: 12, flexShrink: 1 },
    link: { color: theme.colors.primary, fontWeight: '700' },
    box: { width: '100%', borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.lg, padding: 12, gap: 8, backgroundColor: theme.colors.surface },
    label: { color: theme.colors.text, fontSize: 13, fontWeight: '700' },
    input: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, paddingHorizontal: 12, paddingVertical: 9, color: theme.colors.text, fontSize: 14 },
    buttons: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
    btn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: theme.radius.md },
    btnText: { fontSize: 13, fontWeight: '800' },
  });
}
