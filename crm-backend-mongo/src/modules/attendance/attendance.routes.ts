import { NextFunction, Response, Router } from 'express';
import { z } from 'zod';

import { AuthedRequest, requireAuth } from '@/middlewares/auth.middleware';
import { requireRole } from '@/middlewares/rbac.middleware';
import { validate } from '@/middlewares/validate.middleware';
import * as service from '@/modules/attendance/attendance.service';
import { objectId } from '@/utils/objectId';
import { track } from '@/utils/track';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

const checkInSchema = z.object({ body: z.object({ note: z.string().trim().max(200).optional() }).strict() });
const leaveSchema = z.object({ body: z.object({ fromDate: day, toDate: day, reason: z.string().trim().min(3, 'Give a reason').max(300) }).strict() });
const decideSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({ status: z.enum(['APPROVED', 'REJECTED']), note: z.string().trim().max(200).optional() }).strict(),
});
const listSchema = z.object({
  query: z.object({ date: day.optional(), month: z.string().regex(/^\d{4}-\d{2}$/).optional(), status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional() }),
});

type Handler = (req: AuthedRequest, res: Response) => Promise<unknown>;
const run = (handler: Handler) => (req: AuthedRequest, res: Response, next: NextFunction) => handler(req, res).catch(next);

const router = Router();
router.use(requireAuth);

/* ---- my attendance (every role) ---- */
router.get('/me', validate(listSchema), run(async (req, res) => res.json(await service.myAttendance(req.user!, req.query.month as string | undefined))));

router.post('/check-in', validate(checkInSchema), run(async (req, res) => {
  const row = await service.checkIn(req.user!, req.body.note);
  await track(req.user!, 'attendance.checked_in', 'Attendance', { id: row.id, label: row.date });
  res.status(201).json(row);
}));

router.post('/check-out', run(async (req, res) => {
  const row = await service.checkOut(req.user!);
  await track(req.user!, 'attendance.checked_out', 'Attendance', { id: row.id, label: row.date }, { status: row.status });
  res.json(row);
}));

/* ---- team view: the service limits it to the people the caller may see ---- */
router.get('/', validate(listSchema), run(async (req, res) => res.json(await service.teamAttendance(req.user!, req.query.date as string | undefined))));

/* ---- leave ---- */
router.get('/leave', validate(listSchema), run(async (req, res) => res.json(await service.listLeave(req.user!, req.query.status as string | undefined))));

router.post('/leave', validate(leaveSchema), run(async (req, res) => {
  const leave = await service.requestLeave(req.user!, req.body);
  await track(req.user!, 'leave.requested', 'LeaveRequest', { id: leave.id, label: `${leave.fromDate} to ${leave.toDate}` }, { days: leave.days });
  res.status(201).json(leave);
}));

router.patch('/leave/:id', requireRole('OWNER', 'ADMIN', 'MANAGER'), validate(decideSchema), run(async (req, res) => {
  const leave = await service.decideLeave(req.user!, req.params.id, req.body.status, req.body.note);
  await track(req.user!, `leave.${String(req.body.status).toLowerCase()}`, 'LeaveRequest', { id: leave.id, label: leave.user?.name }, { days: leave.days });
  res.json(leave);
}));

export default router;
