import { Router, type NextFunction, type Response } from 'express';
import { z } from 'zod';

import { env } from '@/config/env';
import { rateLimit } from '@/middlewares/security.middleware';
import { validate } from '@/middlewares/validate.middleware';
import * as auth from '@/modules/platform/platform.auth';
import { requirePlatformAdmin, type PlatformRequest } from '@/modules/platform/platform.auth';
import * as billing from '@/modules/platform/billing.service';
import * as platform from '@/modules/platform/platform.service';
import { LIMITED_ROLES, MODULES, PAY_METHODS, PLAN_INVOICE_STATUSES, REQUEST_STATUSES, SUBSCRIPTION_STATUSES } from '@/models/Subscription.model';
import { dateField, money } from '@/utils/fields';
import { INDIA_STATES } from '@/utils/india';
import { newPasswordSchema } from '@/utils/password';
import { ROLES } from '@/utils/permissions';

/* ============================================================
   MASTER ADMIN API — /api/v1/platform
   Its own accounts and tokens. Sees every company, decides its
   plan and features; never changes a company's own records.
============================================================ */

const id = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');
const search = z.string().trim().max(80).optional();
const paging = { page: z.coerce.number().int().min(1).max(100000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) };

const loginSchema = z.object({
  body: z.object({
    email: z.string().trim().email('Enter a valid email'),
    password: z.string().min(1, 'Password is required').max(128, 'Password is too long. Remove any extra spaces and try again'),
  }),
});
const passwordSchema = z.object({
  body: z.object({ currentPassword: z.string().min(1, 'Current password is required').max(128), newPassword: newPasswordSchema }).strict(),
});
const companiesSchema = z.object({
  query: z.object({
    search,
    state: z.enum([...INDIA_STATES, 'none']).optional(),
    city: z.string().trim().max(80).optional(),
    sort: z.enum(['newest', 'name', 'revenue', 'staff']).default('newest'),
    ...paging,
  }),
});
const peopleSchema = z.object({ query: z.object({ search, companyId: id.optional(), role: z.enum(ROLES).optional(), ...paging }) });
const companySchema = z.object({ params: z.object({ id }) });
const activitySchema = z.object({ params: z.object({ id }), query: z.object(paging) });

const text = (max: number) => z.string().trim().max(max, `At most ${max} characters`);
const planFields = {
  name: text(40).min(2, 'Name is too short'),
  tagline: text(120).nullable().optional(),
  pricePerUser: money.max(100_000, 'Price is too high'),
  maxUsers: z.number().int().min(1, 'At least 1 user').max(100_000, 'At most 1,00,000 users'),
  modules: z.array(z.enum(MODULES)).transform(list => [...new Set(list)]),
  highlight: z.boolean(),
  isActive: z.boolean(),
};
const seats = z.number().int('Whole number of users').min(1, 'At least 1 user').max(100_000);
const planSchema = z.object({ body: z.object({ ...planFields, highlight: planFields.highlight.default(false), isActive: planFields.isActive.default(true) }).strict() });
const planChangeSchema = z.object({ params: z.object({ id }), body: z.object(planFields).partial().strict() });
const subscriptionSchema = z.object({
  params: z.object({ id }),
  body: z.object({ planId: id, status: z.enum(SUBSCRIPTION_STATUSES), seats: z.number().int().min(0).max(100_000).default(0), endsAt: dateField.nullable().default(null) }).strict()
    .refine(b => b.status !== 'TRIAL' || b.endsAt, { message: 'A trial needs an end date', path: ['endsAt'] }),
});
const statusSchema = z.object({ params: z.object({ id }), body: z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']), reason: text(200).optional() }).strict() });
const switchSchema = z.object({ body: z.object({ companyIds: z.array(id).min(1, 'Choose a company').max(5000), module: z.enum(MODULES), state: z.enum(['plan', 'on', 'off']) }).strict() });
const roleSchema = z.object({ params: z.object({ id }), body: z.object({ role: z.enum(LIMITED_ROLES), module: z.enum(MODULES), allowed: z.boolean() }).strict() });
const invoicesSchema = z.object({ query: z.object({ companyId: id.optional(), status: z.enum(PLAN_INVOICE_STATUSES).optional(), ...paging }) });
const invoiceSchema = z.object({
  body: z.object({ companyId: id, planId: id, seats, months: z.number().int().min(1, 'At least 1 month').max(36, 'At most 36 months'), taxRate: z.number().min(0).max(100).default(18) }).strict(),
});
const paySchema = z.object({ params: z.object({ id }), body: z.object({ method: z.enum(PAY_METHODS), reference: text(120).optional() }).strict() });
const requestsSchema = z.object({ query: z.object({ status: z.enum(REQUEST_STATUSES).optional(), ...paging }) });
const decideSchema = z.object({ params: z.object({ id }), body: z.object({ status: z.enum(['APPROVED', 'DECLINED']), reply: text(1000).optional() }).strict() });
const pageSchema = z.object({ query: z.object(paging) });

/** Sends what the handler returns; errors go to the error handler. */
const send = (fn: (req: PlatformRequest) => Promise<unknown>) => async (req: PlatformRequest, res: Response, next: NextFunction) => {
  try {
    const result = await fn(req);
    if (result === undefined) res.status(204).end();
    else res.json(result);
  } catch (err) {
    next(err);
  }
};

const router = Router();

const guessLimiter = rateLimit({
  windowMs: env.rateLimit.authWindowMs,
  max: env.rateLimit.authMax,
  message: 'Too many sign-in attempts. Please wait and try again.',
});

router.post('/auth/login', guessLimiter, validate(loginSchema), send(req => auth.login(req.body.email, req.body.password)));

router.use(requirePlatformAdmin);

router.get('/me', send(req => auth.getAdmin(req.adminId!)));
router.post('/auth/logout', send(req => auth.logout(req.adminId!)));
router.post('/auth/change-password', guessLimiter, validate(passwordSchema), send(req => auth.changePassword(req.adminId!, req.body.currentPassword, req.body.newPassword)));

// validate() replaced req.query with the parsed, typed values.
router.get('/overview', send(() => platform.getOverview()));
router.get('/companies', validate(companiesSchema), send(req => platform.listCompanies(req.query as unknown as platform.CompanyQuery)));
router.get('/companies/:id', validate(companySchema), send(req => platform.getCompany(req.params.id)));
router.get('/companies/:id/activity', validate(activitySchema), send(req => platform.listActivity(req.params.id, req.query as never)));
router.get('/people', validate(peopleSchema), send(req => platform.listPeople(req.query as never)));

/* ---- plans, features, billing ---- */
router.get('/plans', send(() => billing.listPlans()));
router.post('/plans', validate(planSchema), send(req => billing.savePlan(req.adminId!, req.body)));
router.patch('/plans/:id', validate(planChangeSchema), send(req => billing.savePlan(req.adminId!, req.body, req.params.id)));

router.get('/access', send(() => billing.listAccess()));
router.put('/access', validate(switchSchema), send(req => billing.setModule(req.adminId!, req.body.companyIds, req.body.module, req.body.state)));
router.get('/companies/:id/access', validate(companySchema), send(req => billing.getAccess(req.params.id)));
router.put('/companies/:id/roles', validate(roleSchema), send(req => billing.setRoleModule(req.adminId!, req.params.id, req.body.role, req.body.module, req.body.allowed)));
router.put('/companies/:id/subscription', validate(subscriptionSchema), send(req => billing.setSubscription(req.adminId!, req.params.id, req.body)));
router.put('/companies/:id/status', validate(statusSchema), send(req => billing.setStatus(req.adminId!, req.params.id, req.body.status, req.body.reason)));

router.get('/revenue', send(() => billing.getRevenue()));
router.get('/invoices', validate(invoicesSchema), send(req => billing.listInvoices(req.query as never)));
router.post('/invoices', validate(invoiceSchema), send(req => billing.createInvoice(req.adminId!, req.body)));
router.post('/invoices/:id/pay', validate(paySchema), send(req => billing.payInvoice(req.adminId!, req.params.id, req.body)));
router.post('/invoices/:id/void', validate(companySchema), send(req => billing.voidInvoice(req.adminId!, req.params.id)));

router.get('/requests', validate(requestsSchema), send(req => billing.listRequests(req.query as never)));
router.post('/requests/:id/decide', validate(decideSchema), send(req => billing.decideRequest(req.adminId!, req.params.id, req.body.status, req.body.reply)));
router.get('/log', validate(pageSchema), send(req => billing.listLog(req.query as never)));

export default router;
