import type { Types } from 'mongoose';

import { Company } from '@/models/Company.model';
import {
  CompanyAccess,
  CORE_MODULES,
  LIMITED_ROLES,
  MODULES,
  Plan,
  Subscription,
  type CompanyAccessDoc,
  type LimitedRole,
  type ModuleKey,
  type PlanDoc,
  type SubscriptionDoc,
  type SubscriptionStatus,
} from '@/models/Subscription.model';
import { ApiError } from '@/utils/apiError';
import type { RoleName } from '@/utils/permissions';

/* ============================================================
   THE THIRD GATE
   ------------------------------------------------------------
   1. Who are you?         requireAuth (token + account)
   2. Which company?       every query is limited to companyId
   3. What may you use?    here:

     (the plan has the module OR it was given as an extra)
     AND it was not switched off for the company
     AND it is not hidden from the role
     AND the role itself may do it (utils/permissions)

   Extras work only while the plan is running. A company whose
   trial or paid period ended drops to the free plan; nothing is
   deleted and everything returns when it pays.
============================================================ */

export const TRIAL_DAYS = 30;
/** A paid plan keeps working this long after its period, to renew. */
const GRACE_MS = 7 * 86_400_000;

export interface Entitlements {
  planId: string | null;
  planName: string;
  status: SubscriptionStatus | 'NONE';
  endsAt: Date | null;
  seats: number;
  /** Trial over, period over or cancelled. */
  lapsed: boolean;
  /** What the plan alone gives. */
  planModules: Set<ModuleKey>;
  /** What the company has, after the switches. */
  modules: Set<ModuleKey>;
  rolesOff: Partial<Record<LimitedRole, ModuleKey[]>>;
  userLimit: number;
  suspended: boolean;
  suspendedReason: string | null;
}

type Sub = Pick<SubscriptionDoc, 'status' | 'endsAt' | 'seats'>;
type PlanPart = Pick<PlanDoc, '_id' | 'name' | 'modules' | 'maxUsers'>;

/** Pure, so every combination can be tested without a database. */
export function entitlementsOf(
  sub: Sub | null,
  plan: PlanPart | null,
  freePlan: PlanPart | null,
  access: Pick<CompanyAccessDoc, 'modulesOn' | 'modulesOff' | 'rolesOff'> | null,
  company: { status?: string; suspendedReason?: string | null } = {},
  now = Date.now(),
): Entitlements {
  const lapsed = Boolean(
    sub && (sub.status === 'CANCELLED' || (sub.endsAt && sub.endsAt.getTime() + (sub.status === 'ACTIVE' ? GRACE_MS : 0) < now)),
  );
  const current = lapsed ? freePlan : plan;
  // No subscription at all (a database without plans): nothing is limited.
  const planModules = new Set<ModuleKey>(!sub ? MODULES : [...CORE_MODULES, ...(current?.modules ?? [])]);
  const modules = new Set<ModuleKey>([...planModules, ...(lapsed ? [] : (access?.modulesOn ?? []))]);
  for (const off of access?.modulesOff ?? []) modules.delete(off);

  return {
    planId: plan?._id.toString() ?? null,
    planName: plan?.name ?? 'No plan',
    status: sub?.status ?? 'NONE',
    endsAt: sub?.endsAt ?? null,
    seats: sub?.seats ?? 0,
    lapsed,
    planModules,
    modules,
    rolesOff: access?.rolesOff ?? {},
    userLimit: !sub ? Number.MAX_SAFE_INTEGER : (!lapsed && sub.seats) || current?.maxUsers || 1,
    suspended: company.status === 'SUSPENDED',
    suspendedReason: company.suspendedReason ?? null,
  };
}

/* ---------------- lookup, cached ---------------- */

const CACHE_MS = 30_000;
const cache = new Map<string, { at: number; value: Entitlements }>();

/** Call after anything that changes a company's plan, switches or status. */
export const forgetEntitlements = (companyId?: string) => (companyId ? cache.delete(companyId) : cache.clear());

/**
 * Read on every request, so kept in memory for 30 seconds. With several
 * server processes a change reaches the others within that time.
 */
export async function entitlementsFor(companyId: string): Promise<Entitlements> {
  const hit = cache.get(companyId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

  const [sub, access, company, freePlan] = await Promise.all([
    Subscription.findOne({ companyId }).lean(),
    CompanyAccess.findOne({ companyId }).lean(),
    Company.findById(companyId).select('status suspendedReason').lean(),
    freePlanOf(),
  ]);
  const plan = sub ? await Plan.findById(sub.planId).lean() : null;
  const value = entitlementsOf(sub, plan, freePlan, access, company ?? {});
  if (cache.size >= 20_000) cache.clear();
  cache.set(companyId, { at: Date.now(), value });
  return value;
}

export const freePlanOf = () => Plan.findOne({ isActive: true, pricePerUser: 0 }).sort({ createdAt: 1 }).lean();

/** Module keys one person may use. */
export function modulesForRole(e: Entitlements, role: RoleName): ModuleKey[] {
  const hidden = role === 'OWNER' ? [] : (e.rolesOff[role as LimitedRole] ?? []);
  return MODULES.filter(m => e.modules.has(m) && !hidden.includes(m));
}

/* ---------------- request → module ---------------- */

const BY_ROUTE: Record<string, ModuleKey> = {
  customers: 'customers',
  leads: 'leads',
  opportunities: 'deals',
  products: 'products',
  quotations: 'quotations',
  invoices: 'invoices',
  payments: 'invoices',
  calendar: 'calendar',
  targets: 'targets',
  teams: 'teams',
  attendance: 'attendance',
  ai: 'ai',
};

/** The module a request belongs to, or null when everyone may use it. */
export function moduleOfRequest(method: string, url: string): ModuleKey | null {
  const [area, second] = url.replace(/^\/api\/v1\//, '').split(/[/?]/);
  if ((area === 'customers' || area === 'leads') && (second === 'import' || second === 'export')) return 'importexport';
  if (area === 'company') return second === 'branding' && method === 'PATCH' ? 'branding' : null;
  // The work log ("who did what") lives under /reports but is part of the basics,
  // and money owed ("receivables") comes with invoices.
  if (area === 'reports') return second === 'work-log' ? null : second === 'receivables' ? 'invoices' : 'reports';
  return BY_ROUTE[area] ?? null;
}

/** Refuses the request when the company is paused or lacks the module. */
export async function assertAccess(user: { companyId: string; role: RoleName }, method: string, url: string) {
  const e = await entitlementsFor(user.companyId);
  assertNotSuspended(e);
  const module = moduleOfRequest(method, url);
  if (!module || modulesForRole(e, user.role).includes(module)) return;
  throw new ApiError(403, e.modules.has(module) ? 'Your role does not have this feature' : "This feature is not part of your company's plan", { module });
}

export function assertNotSuspended(e: Entitlements) {
  if (e.suspended) {
    throw new ApiError(403, `Your company's account is paused${e.suspendedReason ? `: ${e.suspendedReason}` : ''}. Please contact support.`, { suspended: true });
  }
}

/** Refuses one more active user when the plan is full. */
export async function assertUserSlot(companyId: string, activeUsers: number) {
  const e = await entitlementsFor(companyId);
  if (activeUsers >= e.userLimit) {
    throw ApiError.forbidden(`Your plan allows ${e.userLimit} active user${e.userLimit === 1 ? '' : 's'}. Ask for more under Plan & billing.`);
  }
}

/* ---------------- plans and new companies ---------------- */

const SALES_TOOLS: ModuleKey[] = ['deals', 'products', 'quotations', 'invoices', 'calendar', 'importexport'];
const TEAM_TOOLS: ModuleKey[] = ['reports', 'targets', 'teams', 'attendance'];

/** Starting plans. Prices are examples; change them under Plans. */
const DEFAULT_PLANS: Omit<PlanDoc, '_id' | 'createdAt' | 'isActive'>[] = [
  { name: 'Free', tagline: 'Customers, leads and tasks', pricePerUser: 0, maxUsers: 3, highlight: false, modules: ['products', 'calendar'] },
  { name: 'Starter', tagline: 'Sell and bill', pricePerUser: 299, maxUsers: 10, highlight: false, modules: SALES_TOOLS },
  { name: 'Growth', tagline: 'Run a whole sales team', pricePerUser: 599, maxUsers: 50, highlight: true, modules: [...SALES_TOOLS, ...TEAM_TOOLS] },
  { name: 'Enterprise', tagline: 'Everything, with AI and your own branding', pricePerUser: 999, maxUsers: 500, highlight: false, modules: [...SALES_TOOLS, ...TEAM_TOOLS, 'ai', 'branding'] },
];

/** The plan with the most features: tried by new companies, kept by existing ones. */
const fullPlan = async () => (await Plan.find({ isActive: true }).lean()).sort((a, b) => b.modules.length - a.modules.length || b.pricePerUser - a.pricePerUser)[0] ?? null;

/**
 * Server start. Creates the starting plans in an empty database and gives
 * companies from before plans existed the full plan without an end date,
 * so nothing they use stops working.
 */
export async function ensurePlans(): Promise<void> {
  if ((await Plan.estimatedDocumentCount()) === 0) {
    // Two servers starting together: the second hits the unique name.
    await Plan.insertMany(DEFAULT_PLANS, { ordered: false }).catch((err: { code?: number }) => {
      if (err.code !== 11000) throw err;
    });
  }
  const plan = await fullPlan();
  if (!plan) return;
  const subscribed = await Subscription.distinct('companyId');
  const missing = await Company.find({ _id: { $nin: subscribed } }).select('_id').lean();
  for (const { _id } of missing) {
    await Subscription.updateOne({ companyId: _id }, { $setOnInsert: { companyId: _id, planId: plan._id, status: 'ACTIVE', endsAt: null } }, { upsert: true });
  }
}

/** A new company tries everything for 30 days. */
export async function startTrial(companyId: Types.ObjectId): Promise<void> {
  const plan = await fullPlan();
  if (!plan) return;
  await Subscription.create({ companyId, planId: plan._id, status: 'TRIAL', endsAt: new Date(Date.now() + TRIAL_DAYS * 86_400_000) });
}

export const isModule = (value: string): value is ModuleKey => (MODULES as readonly string[]).includes(value);
export { LIMITED_ROLES, MODULES };
