import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { PlatformCompaniesScreen } from '@/screens/platform/PlatformCompaniesScreen';
import { PlatformCompanyScreen } from '@/screens/platform/PlatformCompanyScreen';
import { PlatformHomeScreen } from '@/screens/platform/PlatformHomeScreen';
import { PlatformPasswordScreen } from '@/screens/platform/PlatformPasswordScreen';
import { PlatformPeopleScreen } from '@/screens/platform/PlatformPeopleScreen';
import type { Role } from '@/types';

export type PlatformStackParamList = {
  PlatformHome: undefined;
  /** state: a state name, or 'none' for companies without a location */
  PlatformCompanies: { state?: string } | undefined;
  PlatformCompany: { id: string; name: string };
  PlatformPeople: { role?: Role; companyId?: string; companyName?: string } | undefined;
  PlatformPassword: undefined;
};

const Stack = createNativeStackNavigator<PlatformStackParamList>();

/** Master admin: every company, read-only. */
export function PlatformNavigator() {
  return (
    <Stack.Navigator initialRouteName="PlatformHome" screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
      <Stack.Screen name="PlatformHome" component={PlatformHomeScreen} />
      <Stack.Screen name="PlatformCompanies" component={PlatformCompaniesScreen} />
      <Stack.Screen name="PlatformCompany" component={PlatformCompanyScreen} />
      <Stack.Screen name="PlatformPeople" component={PlatformPeopleScreen} />
      <Stack.Screen name="PlatformPassword" component={PlatformPasswordScreen} />
    </Stack.Navigator>
  );
}
