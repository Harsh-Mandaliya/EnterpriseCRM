import axios from 'axios';

import { BASE_URL } from '@/api/client';
import { getPlatformToken } from '@/storage/secureStorage';
import type { Role } from '@/types';
import type { ModuleKey } from '@/utils/modules';

/* ============================================================
   MASTER ADMIN API (/platform)
   Its own client: the company client would attach the company
   token and try to refresh it.
============================================================ */

export type StaffCounts = Record<Role, number> & { total: number; active: number };

export interface RecordCounts {
  customers: number;
  leads: number;
  deals: number;
  dealsWon: number;
  quotations: number;
  invoices: number;
  tasks: number;
  tasksDone: number;
  teams: number;
}

export interface MonthRevenue {
  /** YYYY-MM */
  month: string;
  revenue: number;
}

export interface PlatformAdmin {
  id: string;
  name: string;
  email: string;
  lastLoginAt: string | null;
}

export interface PlatformOverview {
  companies: { total: number; newLast30Days: number; withoutLocation: number };
  staff: StaffCounts;
  records: RecordCounts;
  revenue: { currency: string; revenue: number; invoiced: number }[];
  monthlyRevenue: MonthRevenue[];
  states: { state: string | null; companies: number; staff: number; revenue: number; cities: { city: string; companies: number }[] }[];
  newest: { id: string; name: string; code: string; state: string | null; city: string | null; createdAt: string }[];
}

export interface PlatformCompanyRow {
  id: string;
  name: string;
  code: string;
  state: string | null;
  city: string | null;
  currency: string;
  createdAt: string;
  owner: { name: string; email: string; phone: string | null } | null;
  staff: StaffCounts;
  revenue: number;
  invoiced: number;
  subscription: PlanState;
}

export interface PlatformPerson {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  jobTitle: string | null;
  role: Role;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  company?: { id: string; name: string };
}

export interface PlatformCompany extends Omit<PlatformCompanyRow, 'owner'> {
  lastActivityAt: string | null;
  suspendedReason: string | null;
  contact: { legalName: string | null; address: string | null; gstin: string | null; phone: string | null; email: string | null };
  records: RecordCounts;
  monthlyRevenue: MonthRevenue[];
  leaders: PlatformPerson[];
}

export interface PlatformActivity {
  id: string;
  action: string;
  targetType: string;
  label: string | null;
  actor: { name: string; role: Role } | null;
  at: string;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/* ---- plans, features, billing (v1.8) ---- */

export interface PlanState {
  planId: string | null;
  plan: string;
  status: 'TRIAL' | 'ACTIVE' | 'CANCELLED' | 'NONE';
  endsAt: string | null;
  seats: number;
  lapsed: boolean;
  /** null = no limit */
  userLimit: number | null;
  suspended: boolean;
}
export interface Plan {
  id: string;
  name: string;
  tagline: string | null;
  pricePerUser: number;
  maxUsers: number;
  modules: ModuleKey[];
  highlight: boolean;
  isActive: boolean;
  companies: number;
}
export type PlanInput = Omit<Plan, 'id' | 'companies'>;
export type SwitchState = 'plan' | 'on' | 'off';
export interface ModuleSwitch {
  key: ModuleKey;
  plan: boolean;
  set: SwitchState;
  has: boolean;
}
export type LimitedRole = Exclude<Role, 'OWNER'>;
export interface CompanyAccess extends PlanState {
  id: string;
  name: string;
  modules: ModuleSwitch[];
  rolesOff: Record<LimitedRole, ModuleKey[]>;
}
export interface AccessRow extends PlanState {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
  modules: ModuleSwitch[];
}
export type PayMethod = 'UPI' | 'BANK_TRANSFER' | 'CARD' | 'CHEQUE' | 'CASH';
export interface PlanInvoice {
  id: string;
  number: string;
  company: { id: string; name: string };
  plan: string;
  pricePerUser: number;
  seats: number;
  months: number;
  subtotal: number;
  taxRate: number;
  tax: number;
  total: number;
  status: 'OPEN' | 'PAID' | 'VOID';
  method: PayMethod | null;
  reference: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  paidAt: string | null;
  createdAt: string;
}
export interface CompanyRequest {
  id: string;
  company: { id: string; name: string };
  by: string;
  kind: 'FEATURE' | 'PLAN' | 'OTHER';
  module: ModuleKey | null;
  plan: { id: string; name: string } | null;
  seats: number | null;
  message: string | null;
  status: 'OPEN' | 'APPROVED' | 'DECLINED';
  reply: string | null;
  decidedAt: string | null;
  createdAt: string;
}
export interface PlatformRevenue {
  received: number;
  open: { count: number; total: number };
  monthlyRecurring: number;
  companies: { paying: number; trial: number; complimentary: number; ended: number };
  months: MonthRevenue[];
  byPlan: { plan: string; companies: number }[];
  endingSoon: { id: string; name: string; plan: string; status: PlanState['status']; endsAt: string }[];
  openRequests: number;
}
export interface LogRow {
  id: string;
  text: string;
  by: string;
  at: string;
}

export type CompanySort = 'newest' | 'name' | 'revenue' | 'staff';

let onExpired: (() => void) | null = null;
export const setOnPlatformExpired = (handler: () => void) => {
  onExpired = handler;
};

async function call<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, input: { params?: object; body?: unknown } = {}): Promise<T> {
  const token = await getPlatformToken();
  try {
    const { data } = await axios.request<T>({
      method,
      url: `${BASE_URL}/platform${path}`,
      params: input.params,
      data: input.body,
      timeout: 15000,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    return data;
  } catch (err) {
    // A refused sign-in is an answer for the form, not an ended session.
    if (path !== '/auth/login' && axios.isAxiosError(err) && err.response?.status === 401) onExpired?.();
    throw err;
  }
}

export const platformLogin = (email: string, password: string) =>
  call<{ accessToken: string; admin: PlatformAdmin }>('POST', '/auth/login', { body: { email: email.trim().toLowerCase(), password } });
export const platformLogout = () => call<void>('POST', '/auth/logout');
export const platformMe = () => call<PlatformAdmin>('GET', '/me');
export const platformChangePassword = (currentPassword: string, newPassword: string) =>
  call<{ accessToken: string }>('POST', '/auth/change-password', { body: { currentPassword, newPassword } });

export const getOverview = () => call<PlatformOverview>('GET', '/overview');
export const listCompanies = (params: { search?: string; state?: string; sort?: CompanySort; page?: number }) =>
  call<Paged<PlatformCompanyRow>>('GET', '/companies', { params });
export const getCompany = (id: string) => call<PlatformCompany>('GET', `/companies/${id}`);
export const listActivity = (id: string, page = 1) => call<Paged<PlatformActivity>>('GET', `/companies/${id}/activity`, { params: { page } });
export const listPeople = (params: { companyId?: string; role?: Role; search?: string; page?: number }) =>
  call<Paged<PlatformPerson>>('GET', '/people', { params });

export const listPlans = () => call<Plan[]>('GET', '/plans');
export const savePlan = (input: Partial<PlanInput>, id?: string) => call<Plan>(id ? 'PATCH' : 'POST', id ? `/plans/${id}` : '/plans', { body: input });
export const listAccess = () => call<AccessRow[]>('GET', '/access');
export const getAccess = (id: string) => call<CompanyAccess>('GET', `/companies/${id}/access`);
export const setModule = (companyIds: string[], module: ModuleKey, state: SwitchState) => call<{ changed: number }>('PUT', '/access', { body: { companyIds, module, state } });
export const setRoleModule = (id: string, role: LimitedRole, module: ModuleKey, allowed: boolean) => call<CompanyAccess>('PUT', `/companies/${id}/roles`, { body: { role, module, allowed } });
export const setSubscription = (id: string, body: { planId: string; status: 'TRIAL' | 'ACTIVE' | 'CANCELLED'; seats: number; endsAt: string | null }) => call<PlanState>('PUT', `/companies/${id}/subscription`, { body });
export const setCompanyStatus = (id: string, status: 'ACTIVE' | 'SUSPENDED', reason?: string) => call<PlanState>('PUT', `/companies/${id}/status`, { body: { status, ...(reason ? { reason } : {}) } });
export const getRevenue = () => call<PlatformRevenue>('GET', '/revenue');
export const listPlanInvoices = (params: { companyId?: string; status?: PlanInvoice['status']; page?: number }) => call<Paged<PlanInvoice>>('GET', '/invoices', { params });
export const createPlanInvoice = (body: { companyId: string; planId: string; seats: number; months: number; taxRate: number }) => call<PlanInvoice>('POST', '/invoices', { body });
export const payPlanInvoice = (id: string, method: PayMethod, reference?: string) => call<PlanInvoice>('POST', `/invoices/${id}/pay`, { body: { method, ...(reference ? { reference } : {}) } });
export const voidPlanInvoice = (id: string) => call<PlanInvoice>('POST', `/invoices/${id}/void`);
export const listRequests = (params: { status?: CompanyRequest['status']; page?: number }) => call<Paged<CompanyRequest>>('GET', '/requests', { params });
export const decideRequest = (id: string, status: 'APPROVED' | 'DECLINED', reply?: string) => call<CompanyRequest>('POST', `/requests/${id}/decide`, { body: { status, ...(reply ? { reply } : {}) } });
export const listLog = (page = 1) => call<Paged<LogRow>>('GET', '/log', { params: { page } });

/** "work.lead.status_changed" → "Lead status changed" */
export function activityText(row: Pick<PlatformActivity, 'action' | 'label'>): string {
  const words = row.action.replace(/^work\./, '').replace(/[._]/g, ' ').replace(/^auth /, '');
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}${row.label ? ` · ${row.label}` : ''}`;
}
