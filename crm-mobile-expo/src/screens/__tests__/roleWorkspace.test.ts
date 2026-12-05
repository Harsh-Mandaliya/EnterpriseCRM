import { describe, expect, it, jest } from '@jest/globals';
// Jest runs on Node; the app's tsconfig has no Node types, so declare the bits used here.
declare const require: (id: string) => any;
declare const __dirname: string;
const fs: { readFileSync(file: string, encoding: string): string } = require('fs');
const path: { join(...parts: string[]): string } = require('path');

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));

import { ROLE_COMPONENTS, SHARED_COMPONENTS } from '@/screens/dashboard/RoleWorkspace';
import type { Role } from '@/types';

const NAVIGATOR: Record<Role, string> = { OWNER: 'Owner', ADMIN: 'Admin', MANAGER: 'Manager', SALES: 'Sales', EMPLOYEE: 'Employee' };

/** Route names a role's navigator really registers. */
function routesOf(role: Role): Set<string> {
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'navigation', `${NAVIGATOR[role]}Navigator.tsx`), 'utf8');
  return new Set([...source.matchAll(/name="(\w+)"/g)].map(m => m[1]));
}

describe('role workspace', () => {
  const roles = Object.keys(ROLE_COMPONENTS) as Role[];

  it('every component of every role opens a screen that role has', () => {
    for (const role of roles) {
      const routes = routesOf(role);
      for (const item of [...ROLE_COMPONENTS[role].items, ...SHARED_COMPONENTS]) {
        expect(`${role}: ${item.title} → ${routes.has(item.route) ? item.route : 'MISSING ' + item.route}`).toBe(`${role}: ${item.title} → ${item.route}`);
      }
    }
  });

  it('lists the agreed components for each role, in order', () => {
    expect(ROLE_COMPONENTS.OWNER.items.map(i => i.title)).toEqual([
      'Business Dashboard', 'Financial Management', 'Sales Analytics', 'User & Role Management', 'Department Management', 'Business Reports', 'AI Business Insights', 'Company Settings',
    ]);
    expect(ROLE_COMPONENTS.ADMIN.items.map(i => i.title)).toEqual([
      'Admin Dashboard', 'User Management', 'Role & Permission Management', 'Department Management', 'Customer Management', 'Product & Inventory Management', 'Orders & Invoices', 'System Configuration',
    ]);
    expect(ROLE_COMPONENTS.SALES.items.map(i => i.title)).toEqual([
      'Sales Dashboard', 'Lead Management', 'Customer Management', 'Sales Pipeline', 'Opportunity Management', 'Quotations & Proposals', 'Sales Orders', 'Follow-ups & Activities', 'Sales Targets', 'Sales Reports',
    ]);
    expect(ROLE_COMPONENTS.EMPLOYEE.items.map(i => i.title)).toEqual([
      'My Tasks', 'Assigned Customers', 'Daily Activities', 'Attendance', 'Calendar & Reminders', 'Work Reports', 'Notifications', 'My Performance',
    ]);
    // "Approvals & Reports" is two tiles so each opens its own screen.
    expect(ROLE_COMPONENTS.MANAGER.items.map(i => i.title)).toEqual([
      'Manager Dashboard', 'Sales Team Management', 'Employee Management', 'Task Assignment', 'Attendance Management', 'Lead & Deal Monitoring', 'Performance Tracking', 'Approvals', 'Reports',
    ]);
  });

  it('keeps sales documents and admin screens away from roles that must not have them', () => {
    const employee = routesOf('EMPLOYEE');
    for (const route of ['Quotations', 'Targets', 'LeadList', 'Pipeline', 'InvoiceForm', 'CustomerForm', 'UserManagement', 'RolesPermissions']) expect(employee.has(route)).toBe(false);
    for (const role of ['MANAGER', 'SALES'] as Role[]) expect(routesOf(role).has('RolesPermissions')).toBe(false);
  });
});
