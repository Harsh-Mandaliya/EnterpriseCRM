import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { platformChangePassword } from '@/api/platform.api';
import { FormScreen, FormSection } from '@/components/form/FormScreen';
import { InfoRow, InputField } from '@/components/form/fields';
import { rules, useForm } from '@/hooks/useForm';
import type { PlatformStackParamList } from '@/navigation/PlatformNavigator';
import { passwordProblems } from '@/screens/auth/ResetPasswordScreen';
import { savePlatformToken } from '@/storage/secureStorage';

type Props = NativeStackScreenProps<PlatformStackParamList, 'PlatformPassword'>;
type Values = { currentPassword: string; newPassword: string; confirm: string };

export function PlatformPasswordScreen({ navigation }: Props) {
  const form = useForm<Values>(
    { currentPassword: '', newPassword: '', confirm: '' },
    {
      currentPassword: rules.required('Current password'),
      newPassword: (value, values) => {
        const problems = passwordProblems(value);
        if (problems.length) return `Needs ${problems.join(', ')}`;
        return value === values.currentPassword ? 'Choose a password different from the current one' : undefined;
      },
      confirm: (value, values) => (value === values.newPassword ? undefined : 'Passwords do not match'),
    },
  );

  const submit = form.handleSubmit(async v => {
    // Every older sign-in ends; this device keeps the new one.
    const { accessToken } = await platformChangePassword(v.currentPassword, v.newPassword);
    await savePlatformToken(accessToken);
    navigation.goBack();
  }, "Couldn't change the password.");

  const field = (key: keyof Values, label: string) => (
    <InputField label={label} required icon="key-outline" value={form.values[key]} onChangeText={v => form.setField(key, v)} onBlur={() => form.touch(key)} error={form.errorFor(key)} secureTextEntry autoCapitalize="none" autoCorrect={false} />
  );

  return (
    <FormScreen
      title="Change password"
      subtitle="Master admin account"
      icon="lock-closed-outline"
      onBack={navigation.goBack}
      onSecondary={navigation.goBack}
      submitLabel="Change password"
      onSubmit={submit}
      submitting={form.submitting}
      error={form.formError}
      completion={form.completion}
    >
      <FormSection title="Password" icon="lock-closed-outline">
        {field('currentPassword', 'Current password')}
        {field('newPassword', 'New password')}
        {field('confirm', 'Confirm new password')}
        <InfoRow icon="information-circle-outline" text="8 to 72 characters with an uppercase letter and a number. Your other devices will be signed out." />
      </FormSection>
    </FormScreen>
  );
}
