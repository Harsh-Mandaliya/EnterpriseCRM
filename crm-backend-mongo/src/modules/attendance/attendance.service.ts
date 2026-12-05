import { Types } from 'mongoose';

import { Attendance, Company, LeaveRequest, User } from '@/models';
import type { AuthUser } from '@/middlewares/auth.middleware';
import { notify } from '@/modules/notifications/notifications.service';
import { ApiError } from '@/utils/apiError';
import { visibleUserIds } from '@/utils/scope';

const HALF_DAY_HOURS = 4;
const MAX_LEAVE_DAYS = 31;

/** Today's date (YYYY-MM-DD) where the company is, not where the server is. */
export async function companyToday(companyId: string, at = new Date()): Promise<string> {
  const company = await Company.findById(companyId).select('timezone').lean();
  // en-CA formats as YYYY-MM-DD.
  return at.toLocaleDateString('en-CA', { timeZone: company?.timezone || 'Asia/Kolkata' });
}

/** Every date from `from` to `to`, inclusive. */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

/* ============================================================
   CHECK IN / OUT (own record only)
============================================================ */

export async function checkIn(user: AuthUser, note?: string) {
  const date = await companyToday(user.companyId);
  try {
    const row = await Attendance.create({ companyId: user.companyId, userId: user.userId, date, status: 'PRESENT', checkInAt: new Date(), note: note || null });
    return row.toJSON() as Record<string, any>;
  } catch (err) {
    // Unique (company, user, date): already checked in, or on approved leave today.
    if ((err as { code?: number }).code === 11000) {
      const existing = await Attendance.findOne({ companyId: user.companyId, userId: user.userId, date }).lean();
      throw ApiError.conflict(existing?.status === 'LEAVE' ? 'You are on approved leave today' : 'You have already checked in today');
    }
    throw err;
  }
}

export async function checkOut(user: AuthUser) {
  const date = await companyToday(user.companyId);
  const row = await Attendance.findOne({ companyId: user.companyId, userId: user.userId, date });
  if (!row || !row.checkInAt) throw ApiError.badRequest('Check in first');
  if (row.checkOutAt) throw ApiError.conflict('You have already checked out today');
  row.checkOutAt = new Date();
  const hours = (row.checkOutAt.getTime() - row.checkInAt.getTime()) / 3_600_000;
  row.status = hours < HALF_DAY_HOURS ? 'HALF_DAY' : 'PRESENT';
  await row.save();
  return row.toJSON() as Record<string, any>;
}

/** My month: today's row plus every row of the month. */
export async function myAttendance(user: AuthUser, month?: string) {
  const today = await companyToday(user.companyId);
  const prefix = month ?? today.slice(0, 7);
  const rows = await Attendance.find({ companyId: user.companyId, userId: user.userId, date: { $regex: `^${prefix}` } }).sort({ date: -1 });
  const list = rows.map(r => r.toJSON());
  return {
    today,
    todayRecord: list.find(r => r.date === today) ?? null,
    records: list,
    summary: {
      present: list.filter(r => r.status === 'PRESENT').length,
      halfDay: list.filter(r => r.status === 'HALF_DAY').length,
      leave: list.filter(r => r.status === 'LEAVE').length,
    },
  };
}

/* ============================================================
   TEAM VIEW (who is in today) — hierarchy scoped
============================================================ */

export async function teamAttendance(user: AuthUser, date?: string) {
  const day = date ?? (await companyToday(user.companyId));
  const ids = await visibleUserIds(user);
  const people = await User.find({ companyId: user.companyId, isActive: true, ...(ids ? { _id: { $in: ids } } : {}) })
    .select('name role jobTitle')
    .sort({ name: 1 })
    .lean();
  const rows = await Attendance.find({ companyId: user.companyId, date: day, userId: { $in: people.map(p => p._id) } }).lean();
  const byUser = new Map(rows.map(r => [r.userId.toString(), r]));

  const members = people.map(p => {
    const r = byUser.get(p._id.toString());
    return {
      userId: p._id.toString(),
      name: p.name,
      role: p.role,
      jobTitle: p.jobTitle ?? '',
      status: r?.status ?? 'ABSENT',
      checkInAt: r?.checkInAt ?? null,
      checkOutAt: r?.checkOutAt ?? null,
      note: r?.note ?? null,
    };
  });
  const count = (s: string) => members.filter(m => m.status === s).length;
  return { date: day, members, summary: { total: members.length, present: count('PRESENT') + count('HALF_DAY'), leave: count('LEAVE'), absent: count('ABSENT') } };
}

/* ============================================================
   LEAVE REQUESTS & APPROVALS
============================================================ */

function shape(doc: any) {
  const json = doc.toJSON();
  if (json.userId && typeof json.userId === 'object') {
    json.user = { id: json.userId.id ?? json.userId._id?.toString(), name: json.userId.name, role: json.userId.role };
    json.userId = json.user.id;
  }
  if (json.decidedById && typeof json.decidedById === 'object') {
    json.decidedBy = { id: json.decidedById.id ?? json.decidedById._id?.toString(), name: json.decidedById.name };
    json.decidedById = json.decidedBy.id;
  }
  json.days = datesBetween(json.fromDate, json.toDate).length;
  return json;
}

const POPULATE = [
  { path: 'userId', select: 'name role' },
  { path: 'decidedById', select: 'name' },
];

export async function requestLeave(user: AuthUser, input: { fromDate: string; toDate: string; reason: string }) {
  if (input.toDate < input.fromDate) throw ApiError.badRequest('The last day cannot be before the first day');
  if (datesBetween(input.fromDate, input.toDate).length > MAX_LEAVE_DAYS) throw ApiError.badRequest(`Leave can be at most ${MAX_LEAVE_DAYS} days per request`);

  const overlap = await LeaveRequest.exists({
    companyId: user.companyId,
    userId: user.userId,
    status: { $in: ['PENDING', 'APPROVED'] },
    fromDate: { $lte: input.toDate },
    toDate: { $gte: input.fromDate },
  });
  if (overlap) throw ApiError.conflict('You already have leave asked or approved for these dates');

  const leave = await LeaveRequest.create({ companyId: user.companyId, userId: user.userId, ...input });
  await leave.populate(POPULATE);
  return shape(leave);
}

/** Mine, plus (for Owner / Admin / Manager) the people I am responsible for. */
export async function listLeave(user: AuthUser, status?: string) {
  const ids = await visibleUserIds(user);
  const filter: Record<string, unknown> = { companyId: user.companyId };
  if (ids) filter.userId = { $in: ids };
  if (status) filter.status = status;
  const rows = await LeaveRequest.find(filter).populate(POPULATE).sort({ createdAt: -1 }).limit(200);
  return rows.map(shape);
}

/**
 * Approve or reject. Only Owner / Admin / Manager, only for people in
 * their scope, and never their own request (the Owner has nobody above).
 */
export async function decideLeave(user: AuthUser, id: string, decision: 'APPROVED' | 'REJECTED', note?: string) {
  const ids = await visibleUserIds(user);
  const leave = await LeaveRequest.findOne({ _id: id, companyId: user.companyId, ...(ids ? { userId: { $in: ids } } : {}) });
  if (!leave) throw ApiError.notFound('Leave request not found');
  if (leave.status !== 'PENDING') throw ApiError.conflict(`This request is already ${leave.status.toLowerCase()}`);
  if (leave.userId.toString() === user.userId && user.role !== 'OWNER') throw ApiError.forbidden('You cannot decide your own leave request');

  leave.status = decision;
  leave.decidedById = new Types.ObjectId(user.userId);
  leave.decidedAt = new Date();
  leave.decisionNote = note || null;
  await leave.save();

  if (decision === 'APPROVED') {
    // Mark the days; a day already worked (checked in) is left as it is.
    await Attendance.bulkWrite(
      datesBetween(leave.fromDate, leave.toDate).map(date => ({
        updateOne: {
          filter: { companyId: leave.companyId, userId: leave.userId, date },
          update: { $setOnInsert: { status: 'LEAVE', checkInAt: null, checkOutAt: null, note: leave.reason } },
          upsert: true,
        },
      })),
    );
  }

  await notify(user.companyId, leave.userId.toString(), {
    type: 'SYSTEM',
    title: `Leave ${decision === 'APPROVED' ? 'approved' : 'rejected'}`,
    message: `${leave.fromDate} to ${leave.toDate}${note ? ` — ${note}` : ''}`,
  });

  await leave.populate(POPULATE);
  return shape(leave);
}

/* ============================================================
   ATTENDANCE SIGNALS for alerts and the AI briefing
============================================================ */

/** Not checked in by this hour (company time) on a working day counts as missing. */
export const CHECK_IN_BY_HOUR = 10;

/** Hour and weekday where the company is (0 = Sunday). */
async function companyClock(companyId: string, at = new Date()) {
  const company = await Company.findById(companyId).select('timezone').lean();
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: company?.timezone || 'Asia/Kolkata', hour: 'numeric', hourCycle: 'h23', weekday: 'short' }).formatToParts(at);
  const hour = Number(parts.find(p => p.type === 'hour')?.value ?? 0);
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.find(p => p.type === 'weekday')?.value ?? 'Mon');
  return { hour, weekday };
}

/**
 * Today's attendance as the signed-in user may see it:
 *  - me: my own status;
 *  - team (Owner / Admin / Manager): who else is in, on leave or missing;
 *  - pendingLeave: requests from people in my scope waiting for my decision.
 * `late` is true once the check-in hour has passed on a working day,
 * so nobody is flagged before the day has properly started.
 */
export async function attendanceSignals(user: AuthUser, at = new Date()) {
  const [{ hour, weekday }, team] = await Promise.all([companyClock(user.companyId, at), teamAttendance(user, await companyToday(user.companyId, at))]);
  const late = weekday !== 0 && hour >= CHECK_IN_BY_HOUR;
  const me = team.members.find(m => m.userId === user.userId) ?? null;
  const leads = user.role === 'OWNER' || user.role === 'ADMIN' || user.role === 'MANAGER';
  const others = leads ? team.members.filter(m => m.userId !== user.userId) : [];

  let pendingLeave = 0;
  if (leads) {
    const ids = await visibleUserIds(user);
    pendingLeave = await LeaveRequest.countDocuments({
      companyId: user.companyId,
      status: 'PENDING',
      userId: { $ne: user.userId, ...(ids ? { $in: ids } : {}) },
    });
  }

  return {
    date: team.date,
    late,
    me: me ? { status: me.status, checkInAt: me.checkInAt } : null,
    team: leads
      ? {
          total: others.length,
          present: others.filter(m => m.status === 'PRESENT' || m.status === 'HALF_DAY').length,
          leave: others.filter(m => m.status === 'LEAVE').length,
          missing: others.filter(m => m.status === 'ABSENT').map(m => m.name),
        }
      : null,
    pendingLeave,
  };
}
