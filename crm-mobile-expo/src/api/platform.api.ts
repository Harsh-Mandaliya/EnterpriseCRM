import axios from 'axios';

import { BASE_URL } from '@/api/client';
import { getPlatformToken } from '@/storage/secureStorage';
import type { Role } from '@/types';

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

export type CompanySort = 'newest' | 'name' | 'revenue' | 'staff';

let onExpired: (() => void) | null = null;
export const setOnPlatformExpired = (handler: () => void) => {
  onExpired = handler;
};

async function call<T>(method: 'GET' | 'POST', path: string, input: { params?: object; body?: unknown } = {}): Promise<T> {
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

/** "work.lead.status_changed" → "Lead status changed" */
export function activityText(row: Pick<PlatformActivity, 'action' | 'label'>): string {
  const words = row.action.replace(/^work\./, '').replace(/[._]/g, ' ').replace(/^auth /, '');
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}${row.label ? ` · ${row.label}` : ''}`;
}
