import { Types, type Model } from 'mongoose';

import { Activity, AuditLog, Company, Customer, Invoice, Lead, Opportunity, Payment, Quotation, Team, User } from '@/models';
import { entitlementsFor } from '@/modules/platform/access';
import { planState } from '@/modules/platform/billing.service';
import { ApiError } from '@/utils/apiError';
import { ROLES, type RoleName } from '@/utils/permissions';

/* ============================================================
   MASTER ADMIN — read-only view over every company
   ------------------------------------------------------------
   Revenue = money actually received (COMPLETED payments), in
   each company's own currency. Different currencies are never
   added together.
============================================================ */

type RoleCounts = Record<RoleName, number>;

interface Totals {
  revenue: number;
  invoiced: number;
  staff: RoleCounts & { total: number; active: number };
  records: { customers: number; leads: number; deals: number; dealsWon: number; quotations: number; invoices: number; tasks: number; tasksDone: number; teams: number };
}

const emptyTotals = (): Totals => ({
  revenue: 0,
  invoiced: 0,
  staff: { ...(Object.fromEntries(ROLES.map(r => [r, 0])) as RoleCounts), total: 0, active: 0 },
  records: { customers: 0, leads: 0, deals: 0, dealsWon: 0, quotations: 0, invoices: 0, tasks: 0, tasksDone: 0, teams: 0 },
});

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const sumIf = (field: string, value: unknown) => ({ $sum: { $cond: [{ $eq: [`$${field}`, value] }, 1, 0] } });

/**
 * Figures per company id: for the given companies, or for all of them.
 * shortcut: "all" counts every record on each call (overview, sorting by
 * money or staff); keep daily totals per company once there are thousands.
 */
async function totalsByCompany(ids?: Types.ObjectId[]): Promise<Map<string, Totals>> {
  const match = { $match: ids ? { companyId: { $in: ids } } : {} };
  const count = (m: Model<any>, extra: Record<string, unknown> = {}) =>
    m.aggregate<{ _id: Types.ObjectId } & Record<string, number>>([match, { $group: { _id: '$companyId', n: { $sum: 1 }, ...extra } }]);

  const [users, customers, leads, deals, quotations, invoices, tasks, teams, payments] = await Promise.all([
    User.aggregate<{ _id: { c: Types.ObjectId; role: RoleName }; n: number; active: number }>([
      match,
      { $group: { _id: { c: '$companyId', role: '$role' }, n: { $sum: 1 }, active: sumIf('isActive', true) } },
    ]),
    count(Customer),
    count(Lead),
    count(Opportunity, { won: sumIf('stage', 'WON') }),
    count(Quotation),
    count(Invoice, { billed: { $sum: { $cond: [{ $in: ['$status', ['DRAFT', 'CANCELLED']] }, 0, '$total'] } } }),
    count(Activity, { done: sumIf('status', 'COMPLETED') }),
    count(Team),
    Payment.aggregate<{ _id: Types.ObjectId; sum: number }>([
      { $match: { ...match.$match, status: 'COMPLETED' } },
      { $group: { _id: '$companyId', sum: { $sum: '$amount' } } },
    ]),
  ]);

  const map = new Map<string, Totals>();
  const of = (id: unknown) => {
    const key = String(id);
    if (!map.has(key)) map.set(key, emptyTotals());
    return map.get(key)!;
  };

  for (const u of users) {
    const { staff } = of(u._id.c);
    staff[u._id.role] += u.n;
    staff.total += u.n;
    staff.active += u.active;
  }
  for (const r of customers) of(r._id).records.customers = r.n;
  for (const r of leads) of(r._id).records.leads = r.n;
  for (const r of deals) Object.assign(of(r._id).records, { deals: r.n, dealsWon: r.won });
  for (const r of quotations) of(r._id).records.quotations = r.n;
  for (const r of invoices) {
    of(r._id).records.invoices = r.n;
    of(r._id).invoiced = r.billed;
  }
  for (const r of tasks) Object.assign(of(r._id).records, { tasks: r.n, tasksDone: r.done });
  for (const r of teams) of(r._id).records.teams = r.n;
  for (const r of payments) of(r._id).revenue = r.sum;
  return map;
}

/** Received money per month, oldest first, months without money included. */
async function monthlyRevenue(match: Record<string, unknown>, timezone: string, months = 6) {
  // Month labels in the company's own time zone.
  const [year, month] = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit' })
    .format(new Date())
    .split('-')
    .map(Number);
  const labels = Array.from({ length: months }, (_, i) => new Date(Date.UTC(year, month - months + i, 1)).toISOString().slice(0, 7));
  const rows = await Payment.aggregate<{ _id: string; sum: number }>([
    // One spare day covers every time zone; the label decides the month.
    { $match: { ...match, status: 'COMPLETED', paidAt: { $gte: new Date(Date.UTC(year, month - months, 0)) } } },
    { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$paidAt', timezone } }, sum: { $sum: '$amount' } } },
  ]);
  return labels.map(label => ({ month: label, revenue: rows.find(r => r._id === label)?.sum ?? 0 }));
}

const add = (into: Totals, from: Totals) => {
  for (const key of Object.keys(into.staff) as (keyof Totals['staff'])[]) into.staff[key] += from.staff[key];
  for (const key of Object.keys(into.records) as (keyof Totals['records'])[]) into.records[key] += from.records[key];
};

/* ---------------- overview ---------------- */

export async function getOverview() {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [companies, byCompany] = await Promise.all([
    Company.find().select('name slug state city currency createdAt').sort({ createdAt: -1 }).lean(),
    totalsByCompany(),
  ]);

  const all = emptyTotals();
  const revenue = new Map<string, { currency: string; revenue: number; invoiced: number }>();
  const states = new Map<string, { state: string | null; companies: number; staff: number; revenue: number; cities: Map<string, number> }>();

  for (const company of companies) {
    const t = byCompany.get(company._id.toString()) ?? emptyTotals();
    add(all, t);

    const currency = company.currency ?? 'INR';
    const money = revenue.get(currency) ?? { currency, revenue: 0, invoiced: 0 };
    money.revenue += t.revenue;
    money.invoiced += t.invoiced;
    revenue.set(currency, money);

    const key = company.state ?? '';
    const row = states.get(key) ?? { state: company.state ?? null, companies: 0, staff: 0, revenue: 0, cities: new Map<string, number>() };
    row.companies += 1;
    row.staff += t.staff.total;
    if (currency === 'INR') row.revenue += t.revenue;
    if (company.city) row.cities.set(company.city, (row.cities.get(company.city) ?? 0) + 1);
    states.set(key, row);
  }

  const inrIds = companies.filter(c => (c.currency ?? 'INR') === 'INR').map(c => c._id);
  return {
    companies: {
      total: companies.length,
      newLast30Days: companies.filter(c => c.createdAt >= since).length,
      withoutLocation: companies.filter(c => !c.state).length,
    },
    staff: all.staff,
    records: all.records,
    revenue: [...revenue.values()].sort((a, b) => b.revenue - a.revenue),
    /** INR companies only. */
    monthlyRevenue: await monthlyRevenue({ companyId: { $in: inrIds } }, 'Asia/Kolkata'),
    states: [...states.values()]
      .map(s => ({ ...s, cities: [...s.cities].map(([city, count]) => ({ city, companies: count })).sort((a, b) => b.companies - a.companies) }))
      .sort((a, b) => Number(b.state !== null) - Number(a.state !== null) || b.companies - a.companies || String(a.state).localeCompare(String(b.state))),
    newest: companies.slice(0, 5).map(c => ({ id: c._id.toString(), name: c.name, code: c.slug, state: c.state ?? null, city: c.city ?? null, createdAt: c.createdAt })),
  };
}

/* ---------------- companies ---------------- */

export interface CompanyQuery {
  search?: string;
  /** 'none' = companies that have not filled in their location. */
  state?: string;
  city?: string;
  sort: 'newest' | 'name' | 'revenue' | 'staff';
  page: number;
  pageSize: number;
}

export async function listCompanies(q: CompanyQuery) {
  const filter: Record<string, unknown> = {};
  if (q.search) {
    const like = { $regex: escapeRegex(q.search), $options: 'i' };
    filter.$or = [{ name: like }, { slug: like }, { city: like }];
  }
  if (q.state) filter.state = q.state === 'none' ? null : q.state;
  if (q.city) filter.city = { $regex: `^${escapeRegex(q.city)}$`, $options: 'i' };

  const fields = 'name slug state city currency status createdAt';
  const start = (q.page - 1) * q.pageSize;
  // Newest and name are sorted by the database, so only one page is counted.
  const byDatabase = q.sort === 'newest' || q.sort === 'name';
  const [found, total] = await Promise.all([
    byDatabase
      ? Company.find(filter)
          .sort(q.sort === 'name' ? { name: 1, _id: 1 } : { createdAt: -1, _id: 1 })
          .collation({ locale: 'en', strength: 2 })
          .skip(start)
          .limit(q.pageSize)
          .select(fields)
          .lean()
      : Company.find(filter).select(fields).lean(),
    Company.countDocuments(filter).collation({ locale: 'en', strength: 2 }),
  ]);
  const byCompany = await totalsByCompany(byDatabase ? found.map(c => c._id) : undefined);
  const amount = (c: (typeof found)[number]) => {
    const t = byCompany.get(c._id.toString());
    return (q.sort === 'staff' ? t?.staff.total : t?.revenue) ?? 0;
  };
  const companies = byDatabase ? found : found.sort((a, b) => amount(b) - amount(a) || a.name.localeCompare(b.name)).slice(start, start + q.pageSize);

  const [owners, plans] = await Promise.all([
    User.find({ role: 'OWNER', companyId: { $in: companies.map(c => c._id) } }).select('companyId name email phone').lean(),
    Promise.all(companies.map(c => entitlementsFor(c._id.toString()))),
  ]);

  const items = companies.map((c, i) => {
    const id = c._id.toString();
    const t = byCompany.get(id) ?? emptyTotals();
    const owner = owners.find(o => o.companyId.toString() === id);
    return {
      id,
      name: c.name,
      code: c.slug,
      state: c.state ?? null,
      city: c.city ?? null,
      currency: c.currency ?? 'INR',
      createdAt: c.createdAt,
      owner: owner ? { name: owner.name, email: owner.email, phone: owner.phone ?? null } : null,
      staff: t.staff,
      revenue: t.revenue,
      invoiced: t.invoiced,
      subscription: planState(plans[i]),
    };
  });

  return { items, total, page: q.page, pageSize: q.pageSize };
}

async function findCompany(id: string) {
  const company = await Company.findById(id).lean();
  if (!company) throw ApiError.notFound('Company not found');
  return company;
}

export async function getCompany(id: string) {
  const company = await findCompany(id);
  const [totals, months, leaders, last, plan] = await Promise.all([
    totalsByCompany([company._id]),
    monthlyRevenue({ companyId: company._id }, company.timezone ?? 'Asia/Kolkata'),
    User.find({ companyId: company._id, role: { $in: ['OWNER', 'ADMIN'] } }).sort({ role: -1, name: 1 }).lean(),
    AuditLog.findOne({ companyId: company._id }).sort({ createdAt: -1 }).select('createdAt').lean(),
    entitlementsFor(id),
  ]);
  return {
    id,
    subscription: planState(plan),
    suspendedReason: plan.suspendedReason,
    name: company.name,
    code: company.slug,
    state: company.state ?? null,
    city: company.city ?? null,
    currency: company.currency ?? 'INR',
    createdAt: company.createdAt,
    lastActivityAt: last?.createdAt ?? null,
    contact: {
      legalName: company.billing?.legalName ?? null,
      address: company.billing?.address ?? null,
      gstin: company.billing?.gstin ?? null,
      phone: company.billing?.phone ?? null,
      email: company.billing?.email ?? null,
    },
    ...(totals.get(id) ?? emptyTotals()),
    monthlyRevenue: months,
    leaders: leaders.map(person),
  };
}

/* ---------------- people ---------------- */

function person(u: { _id: Types.ObjectId; name: string; email: string; phone?: string; jobTitle?: string; role: RoleName; isActive: boolean; lastLoginAt?: Date; createdAt: Date }) {
  return {
    id: u._id.toString(),
    name: u.name,
    email: u.email,
    phone: u.phone || null,
    jobTitle: u.jobTitle || null,
    role: u.role,
    isActive: u.isActive,
    lastLoginAt: u.lastLoginAt ?? null,
    createdAt: u.createdAt,
  };
}

export async function listPeople(q: { companyId?: string; role?: RoleName; search?: string; page: number; pageSize: number }) {
  const filter: Record<string, unknown> = {};
  if (q.companyId) filter.companyId = (await findCompany(q.companyId))._id;
  if (q.role) filter.role = q.role;
  if (q.search) {
    const like = { $regex: escapeRegex(q.search), $options: 'i' };
    filter.$or = [{ name: like }, { email: like }, { jobTitle: like }];
  }

  const [users, total] = await Promise.all([
    User.find(filter).sort({ name: 1, _id: 1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).lean(),
    User.countDocuments(filter),
  ]);
  const companies = await Company.find({ _id: { $in: users.map(u => u.companyId) } }).select('name').lean();
  const nameOf = new Map(companies.map(c => [c._id.toString(), c.name]));
  return {
    items: users.map(u => ({ ...person(u), company: { id: u.companyId.toString(), name: nameOf.get(u.companyId.toString()) ?? '—' } })),
    total,
    page: q.page,
    pageSize: q.pageSize,
  };
}

/* ---------------- what they are doing ---------------- */

export async function listActivity(companyId: string, q: { page: number; pageSize: number }) {
  const company = await findCompany(companyId);
  const filter = { companyId: company._id };
  const [rows, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1, _id: -1 }).skip((q.page - 1) * q.pageSize).limit(q.pageSize).lean(),
    AuditLog.countDocuments(filter),
  ]);
  const actors = await User.find({ _id: { $in: rows.map(r => r.actorId).filter(Boolean) }, companyId: company._id }).select('name role').lean();
  const actorOf = new Map(actors.map(a => [a._id.toString(), { name: a.name, role: a.role }]));
  return {
    items: rows.map(r => ({
      id: r._id.toString(),
      action: r.action,
      targetType: r.targetType,
      label: typeof r.metadata?.label === 'string' ? r.metadata.label : null,
      actor: actorOf.get(String(r.actorId)) ?? null,
      at: r.createdAt,
    })),
    total,
    page: q.page,
    pageSize: q.pageSize,
  };
}
