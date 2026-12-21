import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { type IconName } from '@/components/common/Panel';
import { useShell } from '@/components/layout/ShellContext';
import { PressableScale } from '@/components/motion/PressableScale';
import { useAppSelector } from '@/hooks/useRedux';
import { useResponsive } from '@/hooks/useResponsive';
import type { AppStackParamList } from '@/navigation/types';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import type { Role } from '@/types';
import { canOpen } from '@/utils/modules';

type Route = keyof AppStackParamList;
export interface WorkspaceItem {
  title: string;
  hint: string;
  icon: IconName;
  route: Route;
  params?: object;
}

const item = (title: string, hint: string, icon: IconName, route: Route, params?: object): WorkspaceItem => ({ title, hint, icon, route, params });

/**
 * The core components of each role, in the agreed order. Every route
 * listed for a role is registered in that role's navigator, and the
 * server decides what the screen may show.
 */
export const ROLE_COMPONENTS: Record<Role, { title: string; items: WorkspaceItem[] }> = {
  OWNER: {
    title: 'Owner workspace',
    items: [
      item('Business Dashboard', 'Pipeline, win rate, trends', 'speedometer-outline', 'Analytics'),
      item('Financial Management', 'Invoices, payments, money owed', 'wallet-outline', 'InvoiceList'),
      item('Sales Analytics', 'Deals by stage and forecast', 'trending-up-outline', 'Pipeline'),
      item('User & Role Management', 'People, roles, access', 'people-outline', 'UserManagement'),
      item('Department Management', 'Teams, managers, members', 'business-outline', 'Teams'),
      item('Business Reports', 'Sales, money, team — as PDF', 'bar-chart-outline', 'Reports'),
      item('AI Business Insights', 'Briefing, risks, win chances', 'sparkles-outline', 'AiCenter'),
      item('Company Settings', 'Profile, branding, company code', 'settings-outline', 'ThemeSettings'),
    ],
  },
  ADMIN: {
    title: 'Admin workspace',
    items: [
      item('Admin Dashboard', 'Company figures and trends', 'speedometer-outline', 'Analytics'),
      item('User Management', 'Add, edit, deactivate people', 'people-outline', 'UserManagement'),
      item('Role & Permission Management', 'Who can do and see what', 'shield-checkmark-outline', 'RolesPermissions'),
      item('Department Management', 'Teams, managers, members', 'business-outline', 'Teams'),
      item('Customer Management', 'All customers', 'briefcase-outline', 'CustomerList'),
      item('Product & Inventory Management', 'Price list and stock', 'cube-outline', 'ProductList'),
      item('Orders & Invoices', 'Quotations, sales orders, bills', 'receipt-outline', 'Quotations', { tab: 'orders' }),
      item('System Configuration', 'Theme, branding, preferences', 'settings-outline', 'ThemeSettings'),
    ],
  },
  MANAGER: {
    title: 'Manager workspace',
    items: [
      item('Manager Dashboard', 'Team pipeline and trends', 'speedometer-outline', 'Analytics'),
      item('Sales Team Management', 'My team and its members', 'people-outline', 'Teams'),
      item('Employee Management', 'Who did what, per person', 'person-circle-outline', 'TeamActivity'),
      item('Task Assignment', 'Give and follow up tasks', 'checkbox-outline', 'Activities'),
      item('Attendance Management', 'Who is in today', 'finger-print-outline', 'Attendance', { tab: 'team' }),
      item('Lead & Deal Monitoring', 'Team leads and pipeline', 'git-branch-outline', 'Pipeline'),
      item('Performance Tracking', 'Targets against deals won', 'flag-outline', 'Targets'),
      item('Approvals', 'Leave requests to decide', 'shield-checkmark-outline', 'Attendance', { tab: 'approvals' }),
      item('Reports', 'Team reports as PDF', 'bar-chart-outline', 'Reports'),
    ],
  },
  SALES: {
    title: 'Sales workspace',
    items: [
      item('Sales Dashboard', 'My pipeline and trends', 'speedometer-outline', 'Analytics'),
      item('Lead Management', 'New and open leads', 'person-add-outline', 'LeadList'),
      item('Customer Management', 'My customers', 'briefcase-outline', 'CustomerList'),
      item('Sales Pipeline', 'Deals by stage', 'git-branch-outline', 'Pipeline'),
      item('Opportunity Management', 'Board of open deals', 'albums-outline', 'OpportunitiesBoard'),
      item('Quotations & Proposals', 'Quote a customer', 'document-text-outline', 'Quotations', { tab: 'quotes' }),
      item('Sales Orders', 'Accepted quotations to invoice', 'cart-outline', 'Quotations', { tab: 'orders' }),
      item('Follow-ups & Activities', 'Calls, meetings, tasks', 'call-outline', 'Activities'),
      item('Sales Targets', 'My target this month', 'flag-outline', 'Targets'),
      item('Sales Reports', 'My numbers as PDF', 'bar-chart-outline', 'Reports'),
    ],
  },
  EMPLOYEE: {
    title: 'Employee workspace',
    items: [
      item('My Tasks', 'What I have to do', 'checkbox-outline', 'Activities'),
      item('Assigned Customers', 'Customers shared with me', 'briefcase-outline', 'CustomerList'),
      item('Daily Activities', 'What I did, day by day', 'time-outline', 'TeamActivity'),
      item('Attendance', 'Check in, check out, leave', 'finger-print-outline', 'Attendance'),
      item('Calendar & Reminders', 'Meetings and deadlines', 'calendar-outline', 'Calendar'),
      item('Work Reports', 'My work as PDF', 'bar-chart-outline', 'Reports'),
      item('Notifications', 'What needs attention', 'notifications-outline', 'NotificationList'),
      item('My Performance', 'My figures and trends', 'ribbon-outline', 'Analytics'),
    ],
  },
};

/** Shared by every role (the rest of the shared core — sign-in, RBAC, audit log — works behind these). */
export const SHARED_COMPONENTS: WorkspaceItem[] = [
  item('Task Management', 'Tasks for me and my team', 'checkbox-outline', 'Activities'),
  item('Notifications', 'Alerts and reminders', 'notifications-outline', 'NotificationList'),
  item('Documents', 'Bills, quotations, orders', 'folder-open-outline', 'Documents'),
  item('Reports & Analytics', 'Reports as PDF', 'bar-chart-outline', 'Reports'),
  item('AI Assistant', 'Briefing and insights', 'sparkles-outline', 'AiCenter'),
  item('Audit Log', 'Who did what, and when', 'reader-outline', 'TeamActivity'),
  item('Attendance', 'Check in and leave', 'finger-print-outline', 'Attendance'),
  item('My Account', 'Details and password', 'person-circle-outline', 'AccountDetails'),
];

/** The role's components as tiles, then the shared tools. Used on every role's home. */
export function RoleWorkspace({ navigation }: { navigation: { navigate: (route: never, params?: never) => void } }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { width } = useResponsive();
  const user = useAppSelector(state => state.auth.user);
  const role = user?.role;
  // The sidebar already lists everything.
  const { sidebar } = useShell();
  if (!role || sidebar) return null;

  const tones = [theme.colors.primary, theme.colors.success, theme.colors.info, theme.colors.accent, theme.colors.warning, theme.colors.danger];
  const basis = width >= 1100 ? '23.5%' : width >= 700 ? '31.5%' : '47%';
  const go = (it: WorkspaceItem) => navigation.navigate(it.route as never, it.params as never);

  const Grid = ({ items, compact }: { items: WorkspaceItem[]; compact?: boolean }) => (
    <View style={styles.grid}>
      {items.map((it, i) => {
        const tone = tones[i % tones.length];
        return (
          // PressableScale styles its inner view, so this wrapper takes the grid size.
          <View key={it.title} style={[styles.cell, { flexBasis: basis }]}>
          <PressableScale onPress={() => go(it)} accessibilityRole="button" accessibilityLabel={`${it.title}. ${it.hint}`} style={styles.tile}>
            <View style={[styles.icon, { backgroundColor: `${tone}1F` }]}>
              <Ionicons name={it.icon} size={compact ? 16 : 19} color={tone} />
            </View>
            <Text style={styles.title} numberOfLines={2}>
              {it.title}
            </Text>
            {compact ? null : (
              <Text style={styles.hint} numberOfLines={2}>
                {it.hint}
              </Text>
            )}
          </PressableScale>
          </View>
        );
      })}
    </View>
  );

  // A shared tool already listed among the role's own components is not repeated.
  const own = ROLE_COMPONENTS[role].items.filter(i => canOpen(user, i.route));
  const shared = SHARED_COMPONENTS.filter(s => canOpen(user, s.route) && !own.some(o => o.route === s.route && JSON.stringify(o.params ?? null) === JSON.stringify(s.params ?? null)));

  return (
    <View style={styles.wrap}>
      <Text style={styles.section}>{ROLE_COMPONENTS[role].title}</Text>
      <Grid items={own} />
      <Text style={styles.section}>Shared tools</Text>
      <Grid items={shared} compact />
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    wrap: { width: '100%' },
    section: { color: theme.colors.textMuted, fontSize: 12, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase', marginTop: 18, marginBottom: 10 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    cell: { flexGrow: 1, minWidth: 140 },
    tile: { flex: 1, backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: 12 },
    icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
    title: { color: theme.colors.text, fontSize: 13.5, fontWeight: '800' },
    hint: { color: theme.colors.textMuted, fontSize: 11, marginTop: 2 },
  });
}
