import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { PlatformAccessScreen } from '@/screens/platform/PlatformAccessScreen';
import { PlatformCompaniesScreen } from '@/screens/platform/PlatformCompaniesScreen';
import { PlatformCompanyScreen } from '@/screens/platform/PlatformCompanyScreen';
import { PlatformHomeScreen } from '@/screens/platform/PlatformHomeScreen';
import { PlatformLogScreen } from '@/screens/platform/PlatformLogScreen';
import { PlatformPasswordScreen } from '@/screens/platform/PlatformPasswordScreen';
import { PlatformPeopleScreen } from '@/screens/platform/PlatformPeopleScreen';
import { PlatformPlansScreen } from '@/screens/platform/PlatformPlansScreen';
import { PlatformRequestsScreen } from '@/screens/platform/PlatformRequestsScreen';
import { PlatformRevenueScreen } from '@/screens/platform/PlatformRevenueScreen';
import type { Role } from '@/types';

export type PlatformStackParamList = {
  PlatformHome: undefined;
  /** state: a state name, or 'none' for companies without a location */
  PlatformCompanies: { state?: string } | undefined;
  PlatformCompany: { id: string; name: string };
  PlatformPeople: { role?: Role; companyId?: string; companyName?: string } | undefined;
  PlatformPassword: undefined;
  PlatformRequests: undefined;
  /** companyId: opens that company's switches */
  PlatformAccess: { companyId?: string } | undefined;
  PlatformRevenue: { tab?: 'overview' | 'invoices' } | undefined;
  PlatformPlans: undefined;
  PlatformLog: undefined;
};

const Stack = createNativeStackNavigator<PlatformStackParamList>();

/** Master admin: every company, its plan and its features. */
export function PlatformNavigator() {
  return (
    <Stack.Navigator initialRouteName="PlatformHome" screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
      <Stack.Screen name="PlatformHome" component={PlatformHomeScreen} />
      <Stack.Screen name="PlatformCompanies" component={PlatformCompaniesScreen} />
      <Stack.Screen name="PlatformCompany" component={PlatformCompanyScreen} />
      <Stack.Screen name="PlatformPeople" component={PlatformPeopleScreen} />
      <Stack.Screen name="PlatformRequests" component={PlatformRequestsScreen} />
      <Stack.Screen name="PlatformAccess" component={PlatformAccessScreen} />
      <Stack.Screen name="PlatformRevenue" component={PlatformRevenueScreen} />
      <Stack.Screen name="PlatformPlans" component={PlatformPlansScreen} />
      <Stack.Screen name="PlatformLog" component={PlatformLogScreen} />
      <Stack.Screen name="PlatformPassword" component={PlatformPasswordScreen} />
    </Stack.Navigator>
  );
}
