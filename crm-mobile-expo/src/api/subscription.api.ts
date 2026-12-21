import { apiClient } from '@/api/client';
import type { CompanyRequest, Plan, PlanInvoice, PlanState } from '@/api/platform.api';
import type { ModuleKey } from '@/utils/modules';

/** The company's own plan (Owner, Admin). */
export interface CompanyBilling extends PlanState {
  activeUsers: number;
  modules: { key: ModuleKey; has: boolean }[];
  plans: Omit<Plan, 'companies'>[];
  invoices: PlanInvoice[];
  requests: CompanyRequest[];
}

export async function getCompanyBilling(): Promise<CompanyBilling> {
  return (await apiClient.get<CompanyBilling>('/subscription')).data;
}

export type NewRequest = { kind: 'FEATURE'; module: ModuleKey; message?: string } | { kind: 'PLAN'; planId: string; seats: number; message?: string } | { kind: 'OTHER'; message: string };

export async function sendRequest(input: NewRequest): Promise<CompanyRequest> {
  return (await apiClient.post<CompanyRequest>('/subscription/requests', input)).data;
}
