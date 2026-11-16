import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { ActionButton, Panel } from '@/components/common/Panel';
import { HeroHeader } from '@/components/graphics/HeroHeader';
import { useResponsive } from '@/hooks/useResponsive';
import type { AppStackParamList } from '@/navigation/types';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import type { Role } from '@/types';
import { can, type Action } from '@/utils/permissions';

type Props = NativeStackScreenProps<AppStackParamList, 'RolesPermissions'>;

const ROLES: { role: Role; short: string }[] = [
  { role: 'OWNER', short: 'Owner' },
  { role: 'ADMIN', short: 'Admin' },
  { role: 'MANAGER', short: 'Mgr' },
  { role: 'SALES', short: 'Sales' },
  { role: 'EMPLOYEE', short: 'Emp' },
];

/** Read from the same table the app uses to show or hide actions (utils/permissions). */
const ACTIONS: [Action, string][] = [
  ['lead.create', 'Create and edit leads'],
  ['lead.convert', 'Convert a lead to a customer and deal'],
  ['lead.assign', 'Assign leads to someone else'],
  ['deal.create', 'Create and move deals'],
  ['customer.create', 'Create and edit customers'],
  ['customer.reassign', 'Change a customer’s owner'],
  ['product.manage', 'Add and edit products'],
  ['invoice.create', 'Create invoices, quotations, orders'],
  ['payment.record', 'Record payments'],
  ['task.create', 'Create tasks'],
  ['task.assign', 'Assign tasks to others'],
  ['task.edit', 'Edit or delete any task'],
  ['event.create', 'Create calendar events'],
  ['data.export', 'Export data (CSV)'],
  ['team.manage', 'Manage users, roles and teams'],
];

/** Rules enforced by the server that are not simple yes/no switches. */
const EXTRA: [string, Role[]][] = [
  ['Approve leave, set sales targets', ['OWNER', 'ADMIN', 'MANAGER']],
  ['Company branding and theme', ['OWNER', 'ADMIN']],
  ['Company profile and billing details', ['OWNER']],
  ['Check in / out, ask for leave, own account', ['OWNER', 'ADMIN', 'MANAGER', 'SALES', 'EMPLOYEE']],
];

const SCOPE: [string, string][] = [
  ['Owner, Admin', 'Every record in the company'],
  ['Manager', 'Own records and those of their team members'],
  ['Sales', 'Own leads, deals, customers, quotations, invoices'],
  ['Employee', 'Own tasks, team tasks, calendar, customers shared with them (view only)'],
  ['Everyone', 'Never another company’s data'],
];

/** Owner / Admin: who can do what. Roles are fixed; a person’s role is changed in User management. */
export function RolesPermissionsScreen({ navigation }: Props) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const layout = useResponsive();

  const Row = ({ label, allowed }: { label: string; allowed: (role: Role) => boolean }) => (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      {ROLES.map(r => (
        <View key={r.role} style={styles.cell} accessible accessibilityLabel={`${r.short}: ${allowed(r.role) ? 'yes' : 'no'}`}>
          <Ionicons name={allowed(r.role) ? 'checkmark-circle' : 'remove'} size={17} color={allowed(r.role) ? theme.colors.success : theme.colors.textFaint} />
        </View>
      ))}
    </View>
  );

  return (
    <View style={styles.screen}>
      <HeroHeader title="Roles & permissions" subtitle="Who can do what, and what each role sees" icon="shield-checkmark-outline" onBack={navigation.canGoBack() ? navigation.goBack : undefined} />
      <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: layout.gutter }]}>
        <Panel title="What each role can do" icon="key-outline" subtitle="Enforced on the server for every request">
          <View style={styles.row}>
            <Text style={[styles.label, styles.head]}>Action</Text>
            {ROLES.map(r => (
              <Text key={r.role} style={[styles.cell, styles.head]}>
                {r.short}
              </Text>
            ))}
          </View>
          {ACTIONS.map(([action, label]) => (
            <Row key={action} label={label} allowed={role => can(role, action)} />
          ))}
          {EXTRA.map(([label, roles]) => (
            <Row key={label} label={label} allowed={role => roles.includes(role)} />
          ))}
        </Panel>

        <Panel title="What each role sees" icon="eye-outline" subtitle="The data scope behind every list and report">
          {SCOPE.map(([who, what]) => (
            <View key={who} style={styles.scope}>
              <Text style={styles.who}>{who}</Text>
              <Text style={styles.what}>{what}</Text>
            </View>
          ))}
        </Panel>

        <Panel title="Change someone’s role" icon="people-outline" subtitle="The five roles are fixed; assign one per person">
          <ActionButton label="Open user management" icon="people-outline" onPress={() => navigation.navigate('UserManagement')} />
        </Panel>
      </ScrollView>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.colors.background },
    content: { padding: 16, paddingBottom: 60, width: '100%', maxWidth: 820, alignSelf: 'center' },
    row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    label: { flex: 1, color: theme.colors.text, fontSize: 13, paddingRight: 6 },
    cell: { width: 44, alignItems: 'center', textAlign: 'center' },
    head: { color: theme.colors.textMuted, fontSize: 11, fontWeight: '800' },
    scope: { paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
    who: { color: theme.colors.text, fontSize: 13, fontWeight: '800' },
    what: { color: theme.colors.textMuted, fontSize: 13, marginTop: 2 },
  });
}
