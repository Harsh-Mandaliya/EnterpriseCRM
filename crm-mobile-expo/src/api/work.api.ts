import { apiClient } from '@/api/client';
import type { Invoice, Role } from '@/types';

/* ============================================================
   v1.6 — attendance, leave, quotations / sales orders, targets
============================================================ */

export type AttendanceStatus = 'PRESENT' | 'HALF_DAY' | 'LEAVE' | 'ABSENT';

export interface AttendanceRecord {
  id: string;
  date: string;
  status: AttendanceStatus;
  checkInAt: string | null;
  checkOutAt: string | null;
  note: string | null;
}

export interface MyAttendance {
  today: string;
  todayRecord: AttendanceRecord | null;
  records: AttendanceRecord[];
  summary: { present: number; halfDay: number; leave: number };
}

export interface TeamAttendance {
  date: string;
  members: { userId: string; name: string; role: Role; jobTitle: string; status: AttendanceStatus; checkInAt: string | null; checkOutAt: string | null; note: string | null }[];
  summary: { total: number; present: number; leave: number; absent: number };
}

export interface LeaveRequest {
  id: string;
  userId: string;
  user?: { id: string; name: string; role: Role };
  fromDate: string;
  toDate: string;
  days: number;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  decidedBy?: { id: string; name: string };
  decisionNote: string | null;
  createdAt: string;
}

export const getMyAttendance = async () => (await apiClient.get<MyAttendance>('/attendance/me')).data;
export const getTeamAttendance = async (date?: string) => (await apiClient.get<TeamAttendance>('/attendance', { params: { date } })).data;
export const checkIn = async (note?: string) => (await apiClient.post<AttendanceRecord>('/attendance/check-in', note ? { note } : {})).data;
export const checkOut = async () => (await apiClient.post<AttendanceRecord>('/attendance/check-out', {})).data;
export const listLeave = async () => (await apiClient.get<LeaveRequest[]>('/attendance/leave')).data;
export const requestLeave = async (input: { fromDate: string; toDate: string; reason: string }) => (await apiClient.post<LeaveRequest>('/attendance/leave', input)).data;
export const decideLeave = async (id: string, status: 'APPROVED' | 'REJECTED', note?: string) =>
  (await apiClient.patch<LeaveRequest>(`/attendance/leave/${id}`, { status, ...(note ? { note } : {}) })).data;

/* ---------------- quotations / sales orders ---------------- */

export type QuotationStatus = 'DRAFT' | 'SENT' | 'ACCEPTED' | 'REJECTED' | 'INVOICED';

export interface Quotation {
  id: string;
  number: string;
  orderNumber: string | null;
  customerId: string;
  customer?: { id: string; name: string; email?: string | null; phone?: string | null; gstin?: string | null; address?: string | null };
  createdBy?: { id: string; name: string; role: Role };
  lineItems: { productId?: string | null; description: string; quantity: number; unitPrice: number }[];
  taxRate: number;
  subtotal: number;
  tax: number;
  total: number;
  validUntil: string;
  notes: string | null;
  status: QuotationStatus;
  expired?: boolean;
  acceptedAt: string | null;
  invoiceId: string | null;
  createdAt: string;
}

export const listQuotations = async (orders = false) => (await apiClient.get<Quotation[]>('/quotations', { params: orders ? { orders: 'true' } : undefined })).data;
export const createQuotation = async (input: {
  customerId: string;
  lineItems: { productId?: string; description: string; quantity: number; unitPrice: number }[];
  taxRate?: number;
  validUntil: string;
  notes?: string;
}) => (await apiClient.post<Quotation>('/quotations', input)).data;
export const setQuotationStatus = async (id: string, status: 'SENT' | 'ACCEPTED' | 'REJECTED') => (await apiClient.patch<Quotation>(`/quotations/${id}/status`, { status })).data;
export const invoiceQuotation = async (id: string) => (await apiClient.post<{ quotation: Quotation; invoice: Invoice }>(`/quotations/${id}/invoice`, {})).data;
export const deleteQuotation = async (id: string) => {
  await apiClient.delete(`/quotations/${id}`);
};

/* ---------------- sales targets ---------------- */

export interface TargetRow {
  userId: string;
  name: string;
  role: Role;
  target: number;
  achieved: number;
  deals: number;
  percent: number | null;
}

export interface Targets {
  month: string;
  rows: TargetRow[];
  total: { target: number; achieved: number; percent: number | null };
}

export const getTargets = async (month?: string) => (await apiClient.get<Targets>('/targets', { params: { month } })).data;
export const setTarget = async (userId: string, month: string, amount: number) => {
  await apiClient.put('/targets', { userId, month, amount });
};
