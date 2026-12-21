import { Schema, model, Types } from 'mongoose';

import { applyJsonShape } from '@/models/shared';
import type { RoleName } from '@/utils/permissions';

/* ============================================================
   WHAT A COMPANY BOUGHT AND MAY USE
   See modules/platform/access.ts for how these combine.
============================================================ */

/** Everything that can be switched. Mirrored in crm-mobile-expo/src/utils/modules.ts. */
export const MODULES = [
  'customers', 'leads', 'deals', 'products', 'quotations', 'invoices', 'calendar',
  'reports', 'targets', 'teams', 'attendance', 'ai', 'importexport', 'branding',
] as const;
export type ModuleKey = (typeof MODULES)[number];

/** In every plan, so a company is never locked out of its own data. */
export const CORE_MODULES: readonly ModuleKey[] = ['customers', 'leads'];

/** The OWNER always keeps what the company has. */
export const LIMITED_ROLES = ['ADMIN', 'MANAGER', 'SALES', 'EMPLOYEE'] as const satisfies readonly RoleName[];
export type LimitedRole = (typeof LIMITED_ROLES)[number];

/* ---------------- plan ---------------- */

export interface PlanDoc {
  _id: Types.ObjectId;
  name: string;
  tagline: string | null;
  /** Rupees per user per month, before GST. 0 = free plan. */
  pricePerUser: number;
  maxUsers: number;
  modules: ModuleKey[];
  highlight: boolean;
  isActive: boolean;
  createdAt: Date;
}

const planSchema = new Schema<PlanDoc>(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 40 },
    tagline: { type: String, trim: true, maxlength: 120, default: null },
    pricePerUser: { type: Number, required: true, min: 0 },
    maxUsers: { type: Number, required: true, min: 1 },
    modules: { type: [{ type: String, enum: MODULES }], default: [] },
    highlight: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
applyJsonShape(planSchema);
export const Plan = model<PlanDoc>('Plan', planSchema);

/* ---------------- subscription ---------------- */

export const SUBSCRIPTION_STATUSES = ['TRIAL', 'ACTIVE', 'CANCELLED'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export interface SubscriptionDoc {
  _id: Types.ObjectId;
  companyId: Types.ObjectId;
  planId: Types.ObjectId;
  status: SubscriptionStatus;
  /** Users paid for; 0 = the plan's own limit. */
  seats: number;
  startsAt: Date;
  /** End of the trial or paid period. null = no end (given free of charge). */
  endsAt: Date | null;
}

const subscriptionSchema = new Schema<SubscriptionDoc>(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true, unique: true },
    planId: { type: Schema.Types.ObjectId, ref: 'Plan', required: true, index: true },
    status: { type: String, enum: SUBSCRIPTION_STATUSES, required: true },
    seats: { type: Number, default: 0, min: 0 },
    startsAt: { type: Date, default: () => new Date() },
    endsAt: { type: Date, default: null },
  },
  { timestamps: true },
);
applyJsonShape(subscriptionSchema);
export const Subscription = model<SubscriptionDoc>('Subscription', subscriptionSchema);

/* ---------------- switches ---------------- */

export interface CompanyAccessDoc {
  _id: Types.ObjectId;
  companyId: Types.ObjectId;
  /** Given as an extra, on top of the plan. */
  modulesOn: ModuleKey[];
  /** Taken away, whatever the plan says. */
  modulesOff: ModuleKey[];
  /** Hidden from one role; can only take away from what the role may do. */
  rolesOff: Partial<Record<LimitedRole, ModuleKey[]>>;
}

const moduleList = { type: [{ type: String, enum: MODULES }], default: [] };
const companyAccessSchema = new Schema<CompanyAccessDoc>(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true, unique: true },
    modulesOn: moduleList,
    modulesOff: moduleList,
    rolesOff: Object.fromEntries(LIMITED_ROLES.map(role => [role, moduleList])),
  },
  { timestamps: true },
);
applyJsonShape(companyAccessSchema);
export const CompanyAccess = model<CompanyAccessDoc>('CompanyAccess', companyAccessSchema);

/* ---------------- our invoices to companies ---------------- */

export const PLAN_INVOICE_STATUSES = ['OPEN', 'PAID', 'VOID'] as const;
export const PAY_METHODS = ['UPI', 'BANK_TRANSFER', 'CARD', 'CHEQUE', 'CASH'] as const;

export interface PlanInvoiceDoc {
  _id: Types.ObjectId;
  /** CRM-2026-0001 */
  number: string;
  companyId: Types.ObjectId;
  planId: Types.ObjectId;
  /** Kept as sold, also when the plan is renamed later. */
  planName: string;
  pricePerUser: number;
  seats: number;
  months: number;
  subtotal: number;
  taxRate: number;
  tax: number;
  total: number;
  status: (typeof PLAN_INVOICE_STATUSES)[number];
  method: (typeof PAY_METHODS)[number] | null;
  reference: string | null;
  periodStart: Date | null;
  periodEnd: Date | null;
  paidAt: Date | null;
  createdAt: Date;
}

const planInvoiceSchema = new Schema<PlanInvoiceDoc>(
  {
    number: { type: String, required: true, unique: true },
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true },
    planId: { type: Schema.Types.ObjectId, ref: 'Plan', required: true },
    planName: { type: String, required: true },
    pricePerUser: { type: Number, required: true },
    seats: { type: Number, required: true },
    months: { type: Number, required: true },
    subtotal: { type: Number, required: true },
    taxRate: { type: Number, required: true },
    tax: { type: Number, required: true },
    total: { type: Number, required: true },
    status: { type: String, enum: PLAN_INVOICE_STATUSES, default: 'OPEN' },
    method: { type: String, enum: [...PAY_METHODS, null], default: null },
    reference: { type: String, trim: true, maxlength: 120, default: null },
    periodStart: { type: Date, default: null },
    periodEnd: { type: Date, default: null },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true },
);
planInvoiceSchema.index({ companyId: 1, createdAt: -1 });
planInvoiceSchema.index({ status: 1, createdAt: -1 });
applyJsonShape(planInvoiceSchema);
export const PlanInvoice = model<PlanInvoiceDoc>('PlanInvoice', planInvoiceSchema);

/* ---------------- requests from companies ---------------- */

export const REQUEST_KINDS = ['FEATURE', 'PLAN', 'OTHER'] as const;
export const REQUEST_STATUSES = ['OPEN', 'APPROVED', 'DECLINED'] as const;

export interface CompanyRequestDoc {
  _id: Types.ObjectId;
  companyId: Types.ObjectId;
  userId: Types.ObjectId;
  kind: (typeof REQUEST_KINDS)[number];
  module: ModuleKey | null;
  planId: Types.ObjectId | null;
  seats: number | null;
  message: string | null;
  status: (typeof REQUEST_STATUSES)[number];
  reply: string | null;
  decidedAt: Date | null;
  createdAt: Date;
}

const companyRequestSchema = new Schema<CompanyRequestDoc>(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    kind: { type: String, enum: REQUEST_KINDS, required: true },
    module: { type: String, enum: [...MODULES, null], default: null },
    planId: { type: Schema.Types.ObjectId, ref: 'Plan', default: null },
    seats: { type: Number, default: null },
    message: { type: String, trim: true, maxlength: 1000, default: null },
    status: { type: String, enum: REQUEST_STATUSES, default: 'OPEN' },
    reply: { type: String, trim: true, maxlength: 1000, default: null },
    decidedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
companyRequestSchema.index({ status: 1, createdAt: -1 });
companyRequestSchema.index({ companyId: 1, createdAt: -1 });
applyJsonShape(companyRequestSchema);
export const CompanyRequest = model<CompanyRequestDoc>('CompanyRequest', companyRequestSchema);

/* ---------------- what the master admins did ---------------- */

export interface PlatformLogDoc {
  _id: Types.ObjectId;
  adminId: Types.ObjectId;
  companyId: Types.ObjectId | null;
  text: string;
  createdAt: Date;
}

const platformLogSchema = new Schema<PlatformLogDoc>(
  {
    adminId: { type: Schema.Types.ObjectId, ref: 'PlatformAdmin', required: true },
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', default: null },
    text: { type: String, required: true, maxlength: 300 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
platformLogSchema.index({ createdAt: -1 });
applyJsonShape(platformLogSchema);
export const PlatformLog = model<PlatformLogDoc>('PlatformLog', platformLogSchema);
