import { Router, type NextFunction, type Response } from 'express';
import { z } from 'zod';

import { env } from '@/config/env';
import { rateLimit } from '@/middlewares/security.middleware';
import { validate } from '@/middlewares/validate.middleware';
import * as auth from '@/modules/platform/platform.auth';
import { requirePlatformAdmin, type PlatformRequest } from '@/modules/platform/platform.auth';
import * as platform from '@/modules/platform/platform.service';
import { INDIA_STATES } from '@/utils/india';
import { newPasswordSchema } from '@/utils/password';
import { ROLES } from '@/utils/permissions';

/* ============================================================
   MASTER ADMIN API — /api/v1/platform
   Read-only over companies. Its own accounts and tokens.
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

export default router;
