import type { Types } from 'mongoose';

import { Company, CompanyAccess, CompanyRequest, Plan, PlanInvoice, PlatformAdmin, PlatformLog, RefreshToken, Subscription, User } from '@/models';
import { LIMITED_ROLES, MODULES, type LimitedRole, type ModuleKey, type PAY_METHODS, type PlanDoc, type PlanInvoiceDoc, type SubscriptionStatus } from '@/models/Subscription.model';
import { entitlementsFor, entitlementsOf, forgetEntitlements, freePlanOf, type Entitlements } from '@/modules/platform/access';
import { ApiError } from '@/utils/apiError';

/* ============================================================
   MASTER ADMIN — plans, switches, invoices, requests
   No payment gateway: invoices are paid by UPI, bank transfer
   and so on, and marked as paid here.
============================================================ */

const round = (n: number) => Math.round(n * 100) / 100;
const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export function addMonths(date: Date, months: number): Date {
  const next = new Date(date);
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  // 31 January + 1 month = 28 February, not 3 March.
  next.setUTCDate(Math.min(day, new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate()));
  return next;
}

const log = (adminId: string, companyId: unknown, text: string) => PlatformLog.create({ adminId, companyId: companyId ?? null, text: text.slice(0, 300) });

async function companyOr404(id: string) {
  const company = await Company.findById(id).select('name status').lean();
  if (!company) throw ApiError.notFound('Company not found');
  return company;
}
async function planOr404(id: string) {
  const plan = await Plan.findById(id).lean();
  if (!plan) throw ApiError.notFound('Plan not found');
  return plan;
}

export const planState = (e: Entitlements) => ({
  planId: e.planId,
  plan: e.planName,
  status: e.status,
  endsAt: e.endsAt,
  seats: e.seats,
  lapsed: e.lapsed,
  userLimit: e.userLimit === Number.MAX_SAFE_INTEGER ? null : e.userLimit,
  suspended: e.suspended,
});

/* ---------------- plans ---------------- */

const planOut = (p: PlanDoc, companies = 0) => ({
  id: p._id.toString(),
  name: p.name,
  tagline: p.tagline,
  pricePerUser: p.pricePerUser,
  maxUsers: p.maxUsers,
  modules: p.modules,
  highlight: p.highlight,
  isActive: p.isActive,
  companies,
});

export async function listPlans() {
  const [plans, used] = await Promise.all([
    Plan.find().sort({ pricePerUser: 1, createdAt: 1 }).lean(),
    Subscription.aggregate<{ _id: Types.ObjectId; n: number }>([{ $group: { _id: '$planId', n: { $sum: 1 } } }]),
  ]);
  return plans.map(p => planOut(p, used.find(u => u._id.equals(p._id))?.n ?? 0));
}

export type PlanInput = Pick<PlanDoc, 'name' | 'pricePerUser' | 'maxUsers' | 'modules' | 'highlight' | 'isActive'> & { tagline?: string | null };

export async function savePlan(adminId: string, input: Partial<PlanInput>, id?: string) {
  const plan = id ? await Plan.findById(id) : new Plan();
  if (!plan) throw ApiError.notFound('Plan not found');
  // Companies whose plan ends fall back to the free plan, so one must stay.
  const staysFree = (input.pricePerUser ?? plan.pricePerUser) === 0 && (input.isActive ?? plan.isActive);
  if (id && plan.pricePerUser === 0 && plan.isActive && !staysFree && (await Plan.countDocuments({ pricePerUser: 0, isActive: true })) === 1) {
    throw ApiError.badRequest('Keep one active free plan: companies whose plan ends move to it');
  }
  plan.set(input);
  try {
    await plan.save();
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw ApiError.conflict('A plan with this name already exists');
    throw err;
  }
  if (plan.highlight) await Plan.updateMany({ _id: { $ne: plan._id } }, { highlight: false });
  forgetEntitlements();
  await log(adminId, null, `${id ? 'Changed' : 'Created'} the plan ${plan.name}`);
  return planOut(plan.toObject({ transform: false }) as PlanDoc);
}

/* ---------------- subscription and status ---------------- */

export async function setSubscription(adminId: string, companyId: string, input: { planId: string; status: SubscriptionStatus; seats: number; endsAt: string | null }) {
  const [company, plan] = await Promise.all([companyOr404(companyId), planOr404(input.planId)]);
  await Subscription.updateOne(
    { companyId: company._id },
    { $set: { planId: plan._id, status: input.status, seats: input.seats, endsAt: input.endsAt ? new Date(input.endsAt) : null } },
    { upsert: true },
  );
  forgetEntitlements(companyId);
  await log(adminId, company._id, `${company.name}: ${plan.name} plan, ${input.status.toLowerCase()}${input.endsAt ? ` until ${input.endsAt.slice(0, 10)}` : ''}`);
  return planState(await entitlementsFor(companyId));
}

export async function setStatus(adminId: string, companyId: string, status: 'ACTIVE' | 'SUSPENDED', reason?: string) {
  const company = await companyOr404(companyId);
  await Company.updateOne({ _id: company._id }, { $set: { status, suspendedReason: status === 'SUSPENDED' ? (reason ?? null) : null } });
  forgetEntitlements(companyId);
  if (status === 'SUSPENDED') {
    const users = await User.find({ companyId: company._id }).distinct('_id');
    await RefreshToken.updateMany({ userId: { $in: users }, revokedAt: null }, { revokedAt: new Date() });
  }
  await log(adminId, company._id, `${status === 'SUSPENDED' ? 'Paused' : 'Reopened'} ${company.name}${reason ? `: ${reason}` : ''}`);
  return planState(await entitlementsFor(companyId));
}

/* ---------------- switches ---------------- */

export type SwitchState = 'plan' | 'on' | 'off';

const accessOut = (e: Entitlements, access: { modulesOn: ModuleKey[]; modulesOff: ModuleKey[]; rolesOff: Partial<Record<LimitedRole, ModuleKey[]>> } | null) => ({
  modules: MODULES.map(key => ({
    key,
    /** What the plan alone gives. */
    plan: e.planModules.has(key),
    set: (access?.modulesOff.includes(key) ? 'off' : access?.modulesOn.includes(key) ? 'on' : 'plan') as SwitchState,
    has: e.modules.has(key),
  })),
  rolesOff: Object.fromEntries(LIMITED_ROLES.map(role => [role, access?.rolesOff?.[role] ?? []])) as Record<LimitedRole, ModuleKey[]>,
});

export async function getAccess(companyId: string) {
  const company = await companyOr404(companyId);
  const [e, access] = await Promise.all([entitlementsFor(companyId), CompanyAccess.findOne({ companyId }).lean()]);
  return { id: companyId, name: company.name, ...planState(e), ...accessOut(e, access) };
}

/** Every company's switches, for the "by feature" view. */
export async function listAccess() {
  const [companies, subs, plans, accesses, free] = await Promise.all([
    Company.find().select('name city state status').sort({ name: 1 }).lean(),
    Subscription.find().lean(),
    Plan.find().lean(),
    CompanyAccess.find().lean(),
    freePlanOf(),
  ]);
  const subOf = new Map(subs.map(s => [s.companyId.toString(), s]));
  const planOf = new Map(plans.map(p => [p._id.toString(), p]));
  const accessOf = new Map(accesses.map(a => [a.companyId.toString(), a]));
  return companies.map(c => {
    const id = c._id.toString();
    const sub = subOf.get(id) ?? null;
    const access = accessOf.get(id) ?? null;
    const e = entitlementsOf(sub, sub ? (planOf.get(sub.planId.toString()) ?? null) : null, free, access, c);
    return { id, name: c.name, city: c.city ?? null, state: c.state ?? null, ...planState(e), modules: accessOut(e, access).modules };
  });
}

export async function setModule(adminId: string, companyIds: string[], module: ModuleKey, state: SwitchState) {
  const companies = await Company.find({ _id: { $in: companyIds } }).select('name').lean();
  if (companies.length !== new Set(companyIds).size) throw ApiError.notFound('Company not found');
  const change =
    state === 'on'
      ? { $addToSet: { modulesOn: module }, $pull: { modulesOff: module } }
      : state === 'off'
        ? { $addToSet: { modulesOff: module }, $pull: { modulesOn: module } }
        : { $pull: { modulesOn: module, modulesOff: module } };
  await CompanyAccess.bulkWrite(companies.map(c => ({ updateOne: { filter: { companyId: c._id }, update: change, upsert: true } })) as never);
  for (const c of companies) {
    forgetEntitlements(c._id.toString());
    await log(adminId, c._id, `${c.name}: ${module} ${state === 'plan' ? 'follows the plan' : `switched ${state}`}`);
  }
  return { changed: companies.length };
}

export async function setRoleModule(adminId: string, companyId: string, role: LimitedRole, module: ModuleKey, allowed: boolean) {
  const company = await companyOr404(companyId);
  await CompanyAccess.updateOne({ companyId: company._id }, { [allowed ? '$pull' : '$addToSet']: { [`rolesOff.${role}`]: module } }, { upsert: true });
  forgetEntitlements(companyId);
  await log(adminId, company._id, `${company.name}: ${module} ${allowed ? 'shown to' : 'hidden from'} ${role}`);
  return getAccess(companyId);
}

/* ---------------- invoices ---------------- */

const invoiceOut = (i: PlanInvoiceDoc, companyName?: string) => ({
  id: i._id.toString(),
  number: i.number,
  company: { id: i.companyId.toString(), name: companyName ?? '' },
  plan: i.planName,
  pricePerUser: i.pricePerUser,
  seats: i.seats,
  months: i.months,
  subtotal: i.subtotal,
  taxRate: i.taxRate,
  tax: i.tax,
  total: i.total,
  status: i.status,
  method: i.method,
  reference: i.reference,
  periodStart: i.periodStart,
  periodEnd: i.periodEnd,
  paidAt: i.paidAt,
  createdAt: i.createdAt,
});

async function nextNumber() {
  const prefix = `CRM-${new Date().getFullYear()}-`;
  const last = await PlanInvoice.findOne({ number: { $regex: `^${prefix}` } }).sort({ number: -1 }).collation({ locale: 'en', numericOrdering: true }).select('number').lean();
  return `${prefix}${String((last ? Number(last.number.slice(prefix.length)) : 0) + 1).padStart(4, '0')}`;
}

export async function createInvoice(adminId: string, input: { companyId: string; planId: string; seats: number; months: number; taxRate: number }) {
  const [company, plan] = await Promise.all([companyOr404(input.companyId), planOr404(input.planId)]);
  if (plan.pricePerUser === 0) throw ApiError.badRequest('The free plan needs no invoice');
  if (input.seats > plan.maxUsers) throw ApiError.badRequest(`${plan.name} allows at most ${plan.maxUsers} users`);
  const people = await User.countDocuments({ companyId: company._id, isActive: true });
  if (input.seats < people) throw ApiError.badRequest(`${company.name} has ${people} active users; invoice at least that many`);

  const subtotal = round(plan.pricePerUser * input.seats * input.months);
  const tax = round((subtotal * input.taxRate) / 100);
  for (let attempt = 0; ; attempt += 1) {
    try {
      const invoice = await PlanInvoice.create({
        number: await nextNumber(),
        companyId: company._id,
        planId: plan._id,
        planName: plan.name,
        pricePerUser: plan.pricePerUser,
        seats: input.seats,
        months: input.months,
        subtotal,
        taxRate: input.taxRate,
        tax,
        total: round(subtotal + tax),
      });
      await log(adminId, company._id, `Invoice ${invoice.number} for ${company.name}: ${inr(invoice.total)}`);
      return invoiceOut(invoice, company.name);
    } catch (err) {
      // Another invoice took the number at the same moment.
      if ((err as { code?: number }).code !== 11000 || attempt >= 5) throw err;
    }
  }
}

/** Paid: the plan starts now, or after the period already paid for. */
export async function payInvoice(adminId: string, id: string, input: { method: (typeof PAY_METHODS)[number]; reference?: string }) {
  // Atomic, so two clicks cannot extend the plan twice.
  const invoice = await PlanInvoice.findOneAndUpdate(
    { _id: id, status: 'OPEN' },
    { $set: { status: 'PAID', method: input.method, reference: input.reference ?? null, paidAt: new Date() } },
    { new: true },
  );
  if (!invoice) throw (await PlanInvoice.exists({ _id: id })) ? ApiError.conflict('This invoice is already paid or cancelled') : ApiError.notFound('Invoice not found');

  const sub = await Subscription.findOne({ companyId: invoice.companyId }).lean();
  const now = new Date();
  const renews = sub?.status === 'ACTIVE' && sub.endsAt && sub.endsAt > now && sub.planId.equals(invoice.planId);
  const periodStart = renews ? sub.endsAt! : now;
  const periodEnd = addMonths(periodStart, invoice.months);
  await Subscription.updateOne(
    { companyId: invoice.companyId },
    { $set: { planId: invoice.planId, status: 'ACTIVE', seats: invoice.seats, endsAt: periodEnd, ...(renews ? {} : { startsAt: now }) } },
    { upsert: true },
  );
  invoice.set({ periodStart, periodEnd });
  await invoice.save();
  forgetEntitlements(invoice.companyId.toString());
  const company = await companyOr404(invoice.companyId.toString());
  await log(adminId, invoice.companyId, `${invoice.number} paid by ${company.name}: ${inr(invoice.total)}`);
  return invoiceOut(invoice, company.name);
}

export async function voidInvoice(adminId: string, id: string) {
  const invoice = await PlanInvoice.findOneAndUpdate({ _id: id, status: 'OPEN' }, { $set: { status: 'VOID' } }, { new: true });
  if (!invoice) throw (await PlanInvoice.exists({ _id: id })) ? ApiError.conflict('Only an unpaid invoice can be cancelled') : ApiError.notFound('Invoice not found');
  await log(adminId, invoice.companyId, `Cancelled invoice ${invoice.number}`);
  return invoiceOut(invoice);
}

export async function listInvoices(q: { companyId?: string; status?: string; page: number; pageSize: number }) {
  const filter = { ...(q.companyId ? { companyId: q.companyId } : {}), ...(q.status ? { status: q.status } : {}) };
  const [items, total] = await Promise.all([
    PlanInvoice.find(filter).sort({ createdAt: -1, _id: -1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).lean(),
    PlanInvoice.countDocuments(filter),
  ]);
  const names = await namesOf(items.map(i => i.companyId));
  return { items: items.map(i => invoiceOut(i, names.get(i.companyId.toString()))), total, page: q.page, pageSize: q.pageSize };
}

const namesOf = async (ids: Types.ObjectId[]) => new Map((await Company.find({ _id: { $in: ids } }).select('name').lean()).map(c => [c._id.toString(), c.name]));

/* ---------------- our own revenue ---------------- */

export async function getRevenue() {
  const now = new Date();
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
  const [byStatus, months, subs, plans, openRequests] = await Promise.all([
    PlanInvoice.aggregate<{ _id: string; n: number; sum: number }>([{ $group: { _id: '$status', n: { $sum: 1 }, sum: { $sum: '$total' } } }]),
    PlanInvoice.aggregate<{ _id: string; sum: number }>([
      { $match: { status: 'PAID', paidAt: { $gte: new Date(first.getTime() - 86_400_000) } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$paidAt', timezone: 'Asia/Kolkata' } }, sum: { $sum: '$total' } } },
    ]),
    Subscription.find().lean(),
    Plan.find().lean(),
    CompanyRequest.countDocuments({ status: 'OPEN' }),
  ]);
  const of = (status: string) => byStatus.find(s => s._id === status) ?? { n: 0, sum: 0 };
  const planOf = new Map(plans.map(p => [p._id.toString(), p]));
  const live = subs.map(s => ({ s, plan: planOf.get(s.planId.toString()), e: entitlementsOf(s, planOf.get(s.planId.toString()) ?? null, null, null) }));
  // Paying = a paid period that is still running; plans given for free are not income.
  const paying = live.filter(({ s, e, plan }) => s.status === 'ACTIVE' && s.endsAt && !e.lapsed && plan && plan.pricePerUser > 0);
  const soon = now.getTime() + 14 * 86_400_000;
  const ending = live.filter(({ s, e }) => !e.lapsed && s.endsAt && s.endsAt.getTime() <= soon).sort((a, b) => a.s.endsAt!.getTime() - b.s.endsAt!.getTime()).slice(0, 10);
  const names = await namesOf(ending.map(x => x.s.companyId));

  return {
    received: round(of('PAID').sum),
    open: { count: of('OPEN').n, total: round(of('OPEN').sum) },
    /** Per month, before GST. */
    monthlyRecurring: round(paying.reduce((sum, { s, plan }) => sum + plan!.pricePerUser * s.seats, 0)),
    companies: {
      paying: paying.length,
      trial: live.filter(({ s, e }) => s.status === 'TRIAL' && !e.lapsed).length,
      complimentary: live.filter(({ s }) => s.status === 'ACTIVE' && !s.endsAt).length,
      ended: live.filter(({ e }) => e.lapsed).length,
    },
    months: Array.from({ length: 6 }, (_, i) => {
      const month = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + i, 1)).toISOString().slice(0, 7);
      return { month, revenue: round(months.find(m => m._id === month)?.sum ?? 0) };
    }),
    byPlan: plans.map(p => ({ plan: p.name, companies: live.filter(x => x.s.planId.equals(p._id) && !x.e.lapsed).length })).filter(p => p.companies),
    endingSoon: ending.map(({ s, plan }) => ({ id: s.companyId.toString(), name: names.get(s.companyId.toString()) ?? '—', plan: plan?.name ?? '—', status: s.status, endsAt: s.endsAt })),
    openRequests,
  };
}

/* ---------------- requests ---------------- */

async function requestsOut(filter: Record<string, unknown>, page: number, pageSize: number) {
  const [items, total] = await Promise.all([
    CompanyRequest.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    CompanyRequest.countDocuments(filter),
  ]);
  const [names, users, plans] = await Promise.all([
    namesOf(items.map(r => r.companyId)),
    User.find({ _id: { $in: items.map(r => r.userId) } }).select('name').lean(),
    Plan.find({ _id: { $in: items.map(r => r.planId).filter(Boolean) } }).select('name').lean(),
  ]);
  return {
    items: items.map(r => ({
      id: r._id.toString(),
      company: { id: r.companyId.toString(), name: names.get(r.companyId.toString()) ?? '—' },
      by: users.find(u => u._id.equals(r.userId))?.name ?? 'Former user',
      kind: r.kind,
      module: r.module,
      plan: r.planId ? { id: r.planId.toString(), name: plans.find(p => p._id.equals(r.planId!))?.name ?? '—' } : null,
      seats: r.seats,
      message: r.message,
      status: r.status,
      reply: r.reply,
      decidedAt: r.decidedAt,
      createdAt: r.createdAt,
    })),
    total,
    page,
    pageSize,
  };
}

export const listRequests = (q: { status?: string; page: number; pageSize: number }) => requestsOut(q.status ? { status: q.status } : {}, q.page, q.pageSize);

/** Approving a feature switches it on; approving a plan makes the invoice. */
export async function decideRequest(adminId: string, id: string, status: 'APPROVED' | 'DECLINED', reply?: string) {
  const request = await CompanyRequest.findOneAndUpdate({ _id: id, status: 'OPEN' }, { $set: { status, reply: reply ?? null, decidedAt: new Date() } }, { new: true });
  if (!request) throw (await CompanyRequest.exists({ _id: id })) ? ApiError.conflict('This request was already answered') : ApiError.notFound('Request not found');
  const companyId = request.companyId.toString();
  try {
    if (status === 'APPROVED' && request.kind === 'FEATURE' && request.module) await setModule(adminId, [companyId], request.module, 'on');
    if (status === 'APPROVED' && request.kind === 'PLAN' && request.planId) {
      await createInvoice(adminId, { companyId, planId: request.planId.toString(), seats: request.seats ?? 1, months: 12, taxRate: 18 });
    }
  } catch (err) {
    // Not done, so not approved: the request goes back to the list.
    await CompanyRequest.updateOne({ _id: request._id }, { $set: { status: 'OPEN', reply: null, decidedAt: null } });
    throw err;
  }
  await log(adminId, request.companyId, `${status === 'APPROVED' ? 'Approved' : 'Declined'} a request`);
  return (await requestsOut({ _id: request._id }, 1, 1)).items[0];
}

/* ---------------- log ---------------- */

export async function listLog(q: { page: number; pageSize: number }) {
  const [rows, total, admins] = await Promise.all([
    PlatformLog.find().sort({ createdAt: -1, _id: -1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).lean(),
    PlatformLog.estimatedDocumentCount(),
    PlatformAdmin.find().select('name').lean(),
  ]);
  return {
    items: rows.map(r => ({ id: r._id.toString(), text: r.text, by: admins.find(a => a._id.equals(r.adminId))?.name ?? '—', at: r.createdAt })),
    total,
    page: q.page,
    pageSize: q.pageSize,
  };
}

/* ============================================================
   COMPANY SIDE — Plan & billing (Owner, Admin)
============================================================ */

export async function companyBilling(companyId: string) {
  const [e, plans, invoices, requests, users] = await Promise.all([
    entitlementsFor(companyId),
    Plan.find({ isActive: true }).sort({ pricePerUser: 1 }).lean(),
    listInvoices({ companyId, page: 1, pageSize: 50 }),
    requestsOut({ companyId }, 1, 20),
    User.countDocuments({ companyId, isActive: true }),
  ]);
  return {
    ...planState(e),
    activeUsers: users,
    modules: MODULES.map(key => ({ key, has: e.modules.has(key) })),
    plans: plans.map(p => planOut(p)).map(({ companies: _hidden, ...p }) => p),
    invoices: invoices.items,
    requests: requests.items,
  };
}

export async function createRequest(user: { userId: string; companyId: string }, input: { kind: 'FEATURE' | 'PLAN' | 'OTHER'; module?: ModuleKey; planId?: string; seats?: number; message?: string }) {
  if (input.kind === 'FEATURE') {
    if ((await entitlementsFor(user.companyId)).modules.has(input.module!)) throw ApiError.conflict('Your company already has this feature');
  }
  if (input.kind === 'PLAN') {
    const plan = await planOr404(input.planId!);
    if (!plan.isActive || plan.pricePerUser === 0) throw ApiError.badRequest('This plan cannot be bought');
  }
  const same = { companyId: user.companyId, status: 'OPEN', kind: input.kind, module: input.module ?? null, planId: input.planId ?? null };
  if (input.kind !== 'OTHER' && (await CompanyRequest.exists(same))) throw ApiError.conflict('You already asked for this. We will answer soon.');
  if ((await CompanyRequest.countDocuments({ companyId: user.companyId, status: 'OPEN' })) >= 20) throw ApiError.conflict('Please wait for an answer to your open requests first');
  const request = await CompanyRequest.create({ ...same, userId: user.userId, seats: input.seats ?? null, message: input.message ?? null });
  return (await requestsOut({ _id: request._id }, 1, 1)).items[0];
}
