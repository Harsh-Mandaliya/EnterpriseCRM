import { Router, type NextFunction, type Response } from 'express';
import { z } from 'zod';

import { requireAuth, type AuthedRequest } from '@/middlewares/auth.middleware';
import { requireRole } from '@/middlewares/rbac.middleware';
import { validate } from '@/middlewares/validate.middleware';
import { MODULES } from '@/models/Subscription.model';
import * as billing from '@/modules/platform/billing.service';
import { objectId } from '@/utils/objectId';
import { track } from '@/utils/track';

/* The company's own Plan & billing page: see the plan, ask for more. */

const message = z.string().trim().max(1000, 'At most 1000 characters').optional();
const requestSchema = z.object({
  body: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('FEATURE'), module: z.enum(MODULES), message }).strict(),
    z.object({ kind: z.literal('PLAN'), planId: objectId, seats: z.number().int().min(1, 'At least 1 user').max(100_000), message }).strict(),
    z.object({ kind: z.literal('OTHER'), message: z.string().trim().min(5, 'Tell us what you need').max(1000, 'At most 1000 characters') }).strict(),
  ]),
});

const router = Router();
router.use(requireAuth, requireRole('OWNER', 'ADMIN'));

router.get('/', async (req: AuthedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await billing.companyBilling(req.user!.companyId));
  } catch (err) {
    next(err);
  }
});

router.post('/requests', validate(requestSchema), async (req: AuthedRequest, res: Response, next: NextFunction) => {
  try {
    const request = await billing.createRequest(req.user!, req.body);
    await track(req.user!, 'request.sent', 'CompanyRequest', { id: request.id, label: request.module ?? request.plan?.name ?? 'Message' });
    res.status(201).json(request);
  } catch (err) {
    next(err);
  }
});

export default router;
