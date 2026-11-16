import { NextFunction, Response, Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';

import { AuthedRequest, requireAuth } from '@/middlewares/auth.middleware';
import { requireRole } from '@/middlewares/rbac.middleware';
import { validate } from '@/middlewares/validate.middleware';
import { Opportunity, SalesTarget, User } from '@/models';
import { ApiError } from '@/utils/apiError';
import { objectId } from '@/utils/objectId';
import { visibleUserIds } from '@/utils/scope';
import { track } from '@/utils/track';

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');
const listSchema = z.object({ query: z.object({ month: month.optional() }) });
const setSchema = z.object({ body: z.object({ userId: objectId, month, amount: z.number().min(0).max(1e12) }).strict() });

type Handler = (req: AuthedRequest, res: Response) => Promise<unknown>;
const run = (handler: Handler) => (req: AuthedRequest, res: Response, next: NextFunction) => handler(req, res).catch(next);

const router = Router();
router.use(requireAuth);

/**
 * Target against achieved (deals won in the month) for everyone the
 * caller may see who sells: a rep sees only their own row.
 */
router.get('/', validate(listSchema), run(async (req, res) => {
  const user = req.user!;
  const m = (req.query.month as string | undefined) ?? new Date().toISOString().slice(0, 7);
  const [y, mo] = m.split('-').map(Number);
  const from = new Date(y, mo - 1, 1);
  const to = new Date(y, mo, 1);

  const ids = await visibleUserIds(user);
  const people = await User.find({ companyId: user.companyId, isActive: true, role: { $in: ['MANAGER', 'SALES'] }, ...(ids ? { _id: { $in: ids } } : {}) })
    .select('name role')
    .sort({ name: 1 })
    .lean();
  const userIds = people.map(p => p._id);

  const [targets, won] = await Promise.all([
    SalesTarget.find({ companyId: user.companyId, month: m, userId: { $in: userIds } }).lean(),
    // Aggregations do not cast strings to ObjectId.
    Opportunity.aggregate([
      { $match: { companyId: new Types.ObjectId(user.companyId), stage: 'WON', ownerId: { $in: userIds }, updatedAt: { $gte: from, $lt: to } } },
      { $group: { _id: '$ownerId', total: { $sum: '$amount' }, deals: { $sum: 1 } } },
    ]),
  ]);
  const targetOf = new Map(targets.map(t => [t.userId.toString(), t.amount]));
  const wonOf = new Map(won.map(w => [String(w._id), w]));

  const rows = people.map(p => {
    const id = p._id.toString();
    const target = targetOf.get(id) ?? 0;
    const achieved = Number(wonOf.get(id)?.total ?? 0);
    return { userId: id, name: p.name, role: p.role, target, achieved, deals: wonOf.get(id)?.deals ?? 0, percent: target > 0 ? Math.round((achieved / target) * 100) : null };
  });
  const sum = (k: 'target' | 'achieved') => rows.reduce((s, r) => s + r[k], 0);
  res.json({ month: m, rows, total: { target: sum('target'), achieved: sum('achieved'), percent: sum('target') > 0 ? Math.round((sum('achieved') / sum('target')) * 100) : null } });
}));

/** Set (or change) one person's target. A manager only for their own team. */
router.put('/', requireRole('OWNER', 'ADMIN', 'MANAGER'), validate(setSchema), run(async (req, res) => {
  const user = req.user!;
  const { userId, month: m, amount } = req.body as { userId: string; month: string; amount: number };

  const ids = await visibleUserIds(user);
  const person = await User.findOne({ _id: userId, companyId: user.companyId, isActive: true, role: { $in: ['MANAGER', 'SALES'] }, ...(ids ? { _id: { $in: ids.filter(i => i.toString() === userId) } } : {}) })
    .select('name')
    .lean();
  if (!person) throw ApiError.notFound('Sales person not found');

  const target = await SalesTarget.findOneAndUpdate(
    { companyId: user.companyId, userId, month: m },
    { $set: { amount, setById: user.userId } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  await track(user, 'target.set', 'SalesTarget', { id: target!.id, label: person.name }, { month: m, amount });
  res.json(target!.toJSON());
}));

export default router;
