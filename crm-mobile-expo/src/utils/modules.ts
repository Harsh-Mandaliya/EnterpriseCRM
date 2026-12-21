import type { IconName } from '@/components/common/Panel';
import { useAppSelector } from '@/hooks/useRedux';
import type { AppStackParamList } from '@/navigation/types';
import type { Me } from '@/types';

/* ============================================================
   FEATURES A COMPANY CAN HAVE
   Mirrors MODULES in crm-backend-mongo/src/models/Subscription.model.ts.
   The server refuses what is switched off; this only hides it.
============================================================ */

export type ModuleKey =
  | 'customers' | 'leads' | 'deals' | 'products' | 'quotations' | 'invoices' | 'calendar'
  | 'reports' | 'targets' | 'teams' | 'attendance' | 'ai' | 'importexport' | 'branding';

export const MODULE_META: Record<ModuleKey, { label: string; hint: string; icon: IconName }> = {
  customers: { label: 'Customers', hint: 'Customer records and history', icon: 'briefcase-outline' },
  leads: { label: 'Leads', hint: 'New enquiries and follow-up', icon: 'person-add-outline' },
  deals: { label: 'Deals & pipeline', hint: 'Deals by stage, board view', icon: 'git-branch-outline' },
  products: { label: 'Products', hint: 'Price list and stock', icon: 'cube-outline' },
  quotations: { label: 'Quotations & orders', hint: 'Quote, accept, turn into an order', icon: 'document-text-outline' },
  invoices: { label: 'Invoices & payments', hint: 'GST bills, receipts, money owed', icon: 'receipt-outline' },
  calendar: { label: 'Calendar', hint: 'Meetings, calls and reminders', icon: 'calendar-outline' },
  reports: { label: 'Reports & analytics', hint: 'Sales, money and team reports', icon: 'bar-chart-outline' },
  targets: { label: 'Sales targets', hint: 'Monthly targets per person', icon: 'flag-outline' },
  teams: { label: 'Teams', hint: 'Teams, managers and territories', icon: 'people-outline' },
  attendance: { label: 'Attendance & leave', hint: 'Check-in, leave and approvals', icon: 'finger-print-outline' },
  ai: { label: 'AI assistant', hint: 'Briefing, risks and win chances', icon: 'sparkles-outline' },
  importexport: { label: 'Import & export', hint: 'Bring in or take out CSV files', icon: 'swap-vertical-outline' },
  branding: { label: 'Own branding', hint: 'Your logo, colours and theme', icon: 'color-palette-outline' },
};
export const MODULE_KEYS = Object.keys(MODULE_META) as ModuleKey[];
/** In every plan. */
export const CORE_MODULES: ModuleKey[] = ['customers', 'leads'];

/** Which feature a screen belongs to. Screens not listed are open to everyone. */
export const ROUTE_MODULE: Partial<Record<keyof AppStackParamList, ModuleKey>> = {
  CustomerList: 'customers',
  CustomerDetail: 'customers',
  CustomerForm: 'customers',
  LeadList: 'leads',
  LeadDetail: 'leads',
  LeadForm: 'leads',
  Pipeline: 'deals',
  OpportunitiesBoard: 'deals',
  DealForm: 'deals',
  ProductList: 'products',
  ProductForm: 'products',
  Quotations: 'quotations',
  InvoiceList: 'invoices',
  InvoiceDetail: 'invoices',
  Documents: 'invoices',
  PaymentList: 'invoices',
  PaymentForm: 'invoices',
  Calendar: 'calendar',
  EventForm: 'calendar',
  Reports: 'reports',
  Analytics: 'reports',
  Targets: 'targets',
  Teams: 'teams',
  Attendance: 'attendance',
  AiCenter: 'ai',
};

/** Older servers send no `access`: nothing is hidden then. */
export const hasModule = (user: Pick<Me, 'access'> | null | undefined, module: ModuleKey | undefined) =>
  !module || !user?.access || user.access.modules.includes(module);

export const canOpen = (user: Pick<Me, 'access'> | null | undefined, route: string) =>
  hasModule(user, ROUTE_MODULE[route as keyof AppStackParamList]);

/** `const has = useModules(); has('invoices')` */
export function useModules(): (module: ModuleKey) => boolean {
  const user = useAppSelector(state => state.auth.user);
  return module => hasModule(user, module);
}
