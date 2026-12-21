import type { IconName } from '@/components/common/Panel';
import type { PlatformStackParamList } from '@/navigation/PlatformNavigator';
import type { AppStackParamList } from '@/navigation/types';
import type { Role } from '@/types';

/* ============================================================
   MENUS — one place for the sidebar, the drawer and the bottom
   bar of every role. Items of a feature the company or the role
   does not have are left out (utils/modules).
============================================================ */

export interface MenuItem {
  label: string;
  icon: IconName;
  route: string;
  params?: object;
}
export interface MenuSection {
  title: string;
  items: MenuItem[];
}
export interface Menu {
  home: string;
  sections: MenuSection[];
  /** Routes in the phone's bottom bar, after Home. */
  quick: string[];
}

type AppRoute = keyof AppStackParamList;
const ALL: Role[] = ['OWNER', 'ADMIN', 'MANAGER', 'SALES', 'EMPLOYEE'];
const SELLERS: Role[] = ['OWNER', 'ADMIN', 'MANAGER', 'SALES'];
const ADMINS: Role[] = ['OWNER', 'ADMIN'];

const HOME: Record<Role, AppRoute> = {
  OWNER: 'Dashboard',
  ADMIN: 'AdminDashboard',
  MANAGER: 'ManagerDashboard',
  SALES: 'SalesDashboard',
  EMPLOYEE: 'EmployeeDashboard',
};

const COMPANY_MENU: { title: string; items: [label: string, icon: IconName, route: AppRoute | 'HOME', roles: Role[]][] }[] = [
  {
    title: 'Overview',
    items: [
      ['Dashboard', 'grid-outline', 'HOME', ALL],
      ['Analytics', 'pulse-outline', 'Analytics', ALL],
      ['AI assistant', 'sparkles-outline', 'AiCenter', ALL],
      ['Alerts', 'notifications-outline', 'NotificationList', ALL],
    ],
  },
  {
    title: 'Sales',
    items: [
      ['Leads', 'person-add-outline', 'LeadList', SELLERS],
      ['Customers', 'briefcase-outline', 'CustomerList', ALL],
      ['Pipeline', 'git-branch-outline', 'Pipeline', SELLERS],
      ['Targets', 'flag-outline', 'Targets', SELLERS],
    ],
  },
  {
    title: 'Money',
    items: [
      ['Quotations', 'document-text-outline', 'Quotations', SELLERS],
      ['Invoices', 'receipt-outline', 'InvoiceList', SELLERS],
      ['Payments', 'cash-outline', 'PaymentList', SELLERS],
      ['Products', 'cube-outline', 'ProductList', ALL],
      ['Documents', 'folder-open-outline', 'Documents', ALL],
    ],
  },
  {
    title: 'Work',
    items: [
      ['Tasks', 'checkbox-outline', 'Activities', ALL],
      ['Calendar', 'calendar-outline', 'Calendar', ALL],
      ['Attendance', 'finger-print-outline', 'Attendance', ALL],
      ['Reports', 'bar-chart-outline', 'Reports', ALL],
      ['Activity log', 'reader-outline', 'TeamActivity', ALL],
    ],
  },
  {
    title: 'Company',
    items: [
      ['People', 'people-outline', 'UserManagement', ADMINS],
      ['Teams', 'people-circle-outline', 'Teams', ALL],
      ['Roles & permissions', 'key-outline', 'RolesPermissions', ADMINS],
      ['Plan & billing', 'card-outline', 'PlanBilling', ADMINS],
      ['Company details', 'business-outline', 'CompanyBilling', ['OWNER']],
    ],
  },
  {
    title: 'Account',
    items: [
      ['Theme', 'color-palette-outline', 'ThemeSettings', ALL],
      ['My profile', 'person-circle-outline', 'Profile', ALL],
    ],
  },
];

const QUICK: Record<Role, AppRoute[]> = {
  OWNER: ['CustomerList', 'Pipeline', 'InvoiceList'],
  ADMIN: ['UserManagement', 'CustomerList', 'InvoiceList'],
  MANAGER: ['Pipeline', 'Activities', 'Attendance'],
  SALES: ['LeadList', 'Pipeline', 'CustomerList'],
  EMPLOYEE: ['Activities', 'Calendar', 'Attendance'],
};

export function companyMenu(role: Role, canOpen: (route: string) => boolean): Menu {
  const sections = COMPANY_MENU.map(section => ({
    title: section.title,
    items: section.items
      .filter(([, , route, roles]) => roles.includes(role) && canOpen(route))
      .map(([label, icon, route]) => ({ label, icon, route: route === 'HOME' ? HOME[role] : route })),
  })).filter(section => section.items.length > 0);
  return { home: HOME[role], sections, quick: QUICK[role].filter(canOpen) };
}

type PlatformRoute = keyof PlatformStackParamList;
const platform = (label: string, icon: IconName, route: PlatformRoute): MenuItem => ({ label, icon, route });

export const PLATFORM_MENU: Menu = {
  home: 'PlatformHome',
  sections: [
    {
      title: 'Overview',
      items: [
        platform('Dashboard', 'grid-outline', 'PlatformHome'),
        platform('Companies', 'business-outline', 'PlatformCompanies'),
        platform('Requests', 'mail-unread-outline', 'PlatformRequests'),
      ],
    },
    {
      title: 'Access',
      items: [platform('Features & roles', 'key-outline', 'PlatformAccess'), platform('People', 'people-outline', 'PlatformPeople')],
    },
    {
      title: 'Business',
      items: [platform('Revenue', 'trending-up-outline', 'PlatformRevenue'), platform('Plans', 'pricetags-outline', 'PlatformPlans')],
    },
    {
      title: 'More',
      items: [platform('Activity log', 'reader-outline', 'PlatformLog'), platform('My password', 'lock-closed-outline', 'PlatformPassword')],
    },
  ],
  quick: ['PlatformCompanies', 'PlatformRequests', 'PlatformRevenue'],
};
