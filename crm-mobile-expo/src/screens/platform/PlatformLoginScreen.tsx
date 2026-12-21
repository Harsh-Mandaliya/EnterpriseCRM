import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { Button } from '@/components/common/Button';
import { InputField } from '@/components/form/fields';
import { rules } from '@/hooks/useForm';
import { useAppDispatch, useAppSelector } from '@/hooks/useRedux';
import type { AuthStackParamList } from '@/navigation/AuthNavigator';
import { clearPlatformError, platformLogin } from '@/redux/slices/platformSlice';
import { AuthLayout } from '@/screens/auth/components/AuthLayout';
import { hasEdgeSpaces } from '@/screens/auth/components/PasswordStrength';
import { useTheme } from '@/theme/ThemeProvider';

type Props = NativeStackScreenProps<AuthStackParamList, 'MasterAdminLogin'>;

/** Sign-in for the people who run EnterpriseCRM itself. */
export function PlatformLoginScreen({ navigation }: Props) {
  const theme = useTheme();
  const dispatch = useAppDispatch();
  const { isSubmitting, error } = useAppSelector(state => state.platform);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useFocusEffect(
    useCallback(() => {
      dispatch(clearPlatformError());
    }, [dispatch]),
  );

  const emailError = rules.required('E-mail')(email) ?? rules.email(email);
  const passwordError = password ? undefined : 'Enter your password';

  function submit() {
    setSubmitted(true);
    if (emailError || passwordError || isSubmitting) return;
    dispatch(platformLogin({ email, password }));
  }

  const edit = (set: (v: string) => void) => (value: string) => {
    set(value);
    if (error) dispatch(clearPlatformError());
  };

  return (
    <AuthLayout
      title="Master admin"
      subtitle="For the people who run EnterpriseCRM. Company staff use the normal sign-in."
      footer={
        <Pressable onPress={() => navigation.navigate('Login')} accessibilityRole="link" hitSlop={8} style={styles.back}>
          <Text style={{ color: theme.colors.primary, fontSize: 14, fontWeight: '700' }}>Back to company sign-in</Text>
        </Pressable>
      }
    >
      {error ? (
        <View style={[styles.alert, { backgroundColor: theme.colors.dangerSoft }]} accessibilityRole="alert" accessibilityLiveRegion="assertive">
          <Ionicons name="alert-circle" size={18} color={theme.colors.danger} />
          <Text style={{ flex: 1, fontSize: 14, lineHeight: 19, color: theme.colors.danger }}>{error}</Text>
        </View>
      ) : null}
      <InputField label="E-mail" icon="mail-outline" value={email} onChangeText={edit(setEmail)} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" error={submitted ? emailError : undefined} />
      <InputField
        label="Password"
        icon="lock-closed-outline"
        value={password}
        onChangeText={edit(setPassword)}
        secureTextEntry={!showPassword}
        autoCapitalize="none"
        autoComplete="current-password"
        returnKeyType="go"
        onSubmitEditing={submit}
        error={submitted ? passwordError : undefined}
        hint={password && hasEdgeSpaces(password) ? 'Your password starts or ends with a space' : undefined}
        suffix={
          <Pressable onPress={() => setShowPassword(v => !v)} hitSlop={10} accessibilityRole="button" accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}>
            <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={theme.colors.textMuted} />
          </Pressable>
        }
      />
      <Button label="Sign in as master admin" onPress={submit} loading={isSubmitting} />
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  alert: { flexDirection: 'row', gap: 8, borderRadius: 12, padding: 12, marginBottom: 14, alignItems: 'flex-start' },
  back: { alignSelf: 'center', marginTop: 22 },
});
