import { NextFunction, Response, Router } from 'express';
import { z } from 'zod';

import { AuthedRequest, requireAuth } from '@/middlewares/auth.middleware';
import { requireRole } from '@/middlewares/rbac.middleware';
import { validate } from '@/middlewares/validate.middleware';
import * as service from '@/modules/quotations/quotations.service';
import { objectId } from '@/utils/objectId';
import { CAN_MANAGE_BUSINESS_DATA } from '@/utils/permissions';
import { invoiceScope } from '@/utils/scope';
import { track } from '@/utils/track';

const lineItem = z.object({
  productId: objectId.optional(),
  description: z.string().trim().min(1),
  quantity: z.number().min(0.01),
  unitPrice: z.number().min(0),
});
const body = {
  customerId: objectId,
  opportunityId: objectId.optional(),
  lineItems: z.array(lineItem).min(1, 'Add at least one line item'),
  taxRate: z.number().min(0).max(100).optional(),
  validUntil: z.string().datetime(),
  notes: z.string().trim().max(1000).optional(),
};
const id = z.object({ id: objectId });

const createSchema = z.object({ body: z.object(body).strict() });
const updateSchema = z.object({ params: id, body: z.object(body).omit({ opportunityId: true }).partial().strict() });
const statusSchema = z.object({ params: id, body: z.object({ status: z.enum(['SENT', 'ACCEPTED', 'REJECTED']) }).strict() });
const idSchema = z.object({ params: id });

type Handler = (req: AuthedRequest, res: Response) => Promise<unknown>;
const run = (handler: Handler) => (req: AuthedRequest, res: Response, next: NextFunction) => handler(req, res).catch(next);
// Same visibility as invoices: what I created, or for a customer I may see.
const scopeOf = (req: AuthedRequest) => invoiceScope(req.user!);

const router = Router();
router.use(requireAuth);
// Quotations and orders are sales documents: employees have no access at all.
router.use(requireRole(...CAN_MANAGE_BUSINESS_DATA));

router.get('/', run(async (req, res) => {
  const q = req.query;
  res.json(
    await service.list(
      req.user!.companyId,
      { status: typeof q.status === 'string' ? q.status : undefined, customerId: typeof q.customerId === 'string' ? q.customerId : undefined, orders: q.orders === 'true' },
      await scopeOf(req),
    ),
  );
}));

router.get('/:id', validate(idSchema), run(async (req, res) => res.json(await service.getOne(req.user!.companyId, req.params.id, await scopeOf(req)))));

router.post('/', validate(createSchema), run(async (req, res) => {
  const quote = await service.create(req.user!.companyId, req.user!.userId, req.body);
  await track(req.user!, 'quotation.created', 'Quotation', { id: quote.id, label: quote.number }, { total: quote.total });
  res.status(201).json(quote);
}));

router.patch('/:id', validate(updateSchema), run(async (req, res) => res.json(await service.update(req.user!.companyId, req.params.id, req.body, await scopeOf(req)))));

router.patch('/:id/status', validate(statusSchema), run(async (req, res) => {
  const quote = await service.setStatus(req.user!.companyId, req.params.id, req.body.status, await scopeOf(req));
  await track(req.user!, `quotation.${String(req.body.status).toLowerCase()}`, 'Quotation', { id: quote.id, label: quote.orderNumber ?? quote.number }, { total: quote.total });
  res.json(quote);
}));

router.post('/:id/invoice', validate(idSchema), run(async (req, res) => {
  const result = await service.toInvoice(req.user!.companyId, req.user!.userId, req.params.id, await scopeOf(req));
  await track(req.user!, 'invoice.created', 'Invoice', { id: result.invoice.id, label: result.invoice.invoiceNumber }, { total: result.invoice.total, from: result.quotation.orderNumber });
  res.status(201).json(result);
}));

router.delete('/:id', validate(idSchema), run(async (req, res) => {
  await service.remove(req.user!.companyId, req.params.id, await scopeOf(req));
  res.status(204).send();
}));

export default router;
