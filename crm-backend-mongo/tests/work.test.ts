import { api, createMember, registerCompany, startTestServer, type TestContext } from './setup';

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { datesBetween } from '@/modules/attendance/attendance.service';

let ctx: TestContext;
let client: ReturnType<typeof api>;

type Member = Awaited<ReturnType<typeof createMember>>;
let owner: Awaited<ReturnType<typeof registerCompany>>;
let manager: Member;
let rep: Member; // in the manager's team
let repOutside: Member;
let employee: Member; // in the manager's team
let other: Awaited<ReturnType<typeof registerCompany>>; // another company

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

before(async () => {
  ctx = await startTestServer();
  client = api(ctx.baseUrl);
  owner = await registerCompany(client, 'Work Module Traders');
  other = await registerCompany(client, 'Other Work Traders');
  manager = await createMember(client, owner.accessToken, 'MANAGER');
  rep = await createMember(client, owner.accessToken, 'SALES');
  repOutside = await createMember(client, owner.accessToken, 'SALES');
  employee = await createMember(client, owner.accessToken, 'EMPLOYEE');
  const team = await client.post('/teams', { name: 'Field team', managerId: manager.id, memberIds: [rep.id, employee.id] }, owner.accessToken);
  assert.equal(team.status, 201, JSON.stringify(team.body));
});

after(async () => {
  await ctx.close();
});

describe('attendance', () => {
  test('check in once, then check out once', async () => {
    const first = await client.post('/attendance/check-in', { note: 'On time' }, employee.accessToken);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.body.status, 'PRESENT');
    assert.equal((await client.post('/attendance/check-in', {}, employee.accessToken)).status, 409);

    const out = await client.post('/attendance/check-out', {}, employee.accessToken);
    assert.equal(out.status, 200);
    assert.ok(out.body.checkOutAt);
    assert.equal(out.body.status, 'HALF_DAY'); // under four hours
    assert.equal((await client.post('/attendance/check-out', {}, employee.accessToken)).status, 409);
    assert.equal((await client.post('/attendance/check-out', {}, rep.accessToken)).status, 400); // never checked in

    const mine = await client.get('/attendance/me', employee.accessToken);
    assert.equal(mine.body.records.length, 1);
    assert.equal(mine.body.todayRecord.note, 'On time');
    assert.equal((await client.get('/attendance/me')).status, 401);
  });

  test('team view follows the hierarchy and stays inside the company', async () => {
    const names = async (token: string) => (await client.get('/attendance', token)).body.members.map((m: { userId: string }) => m.userId).sort();

    assert.equal((await names(owner.accessToken)).length, 5);
    assert.deepEqual(await names(manager.accessToken), [manager.id, rep.id, employee.id].sort());
    assert.deepEqual(await names(rep.accessToken), [rep.id]);
    assert.deepEqual(await names(employee.accessToken), [employee.id]);

    const seenByOwner = (await client.get('/attendance', owner.accessToken)).body;
    assert.equal(seenByOwner.members.find((m: { userId: string }) => m.userId === employee.id).status, 'HALF_DAY');
    assert.equal(seenByOwner.members.find((m: { userId: string }) => m.userId === rep.id).status, 'ABSENT');
    assert.equal((await client.get('/attendance', other.accessToken)).body.members.length, 1);
  });
});

describe('leave requests and approvals', () => {
  test('ask for leave; overlapping or backwards dates are refused', async () => {
    const ask = await client.post('/attendance/leave', { fromDate: day(3), toDate: day(4), reason: 'Family function' }, employee.accessToken);
    assert.equal(ask.status, 201, JSON.stringify(ask.body));
    assert.equal(ask.body.status, 'PENDING');
    assert.equal(ask.body.days, 2);

    assert.equal((await client.post('/attendance/leave', { fromDate: day(4), toDate: day(6), reason: 'Overlap' }, employee.accessToken)).status, 409);
    assert.equal((await client.post('/attendance/leave', { fromDate: day(9), toDate: day(8), reason: 'Backwards' }, employee.accessToken)).status, 400);
    assert.equal((await client.post('/attendance/leave', { fromDate: 'tomorrow', toDate: day(8), reason: 'Bad date' }, employee.accessToken)).status, 400);
  });

  test('only someone above, in scope, may decide — and not their own', async () => {
    const [request] = (await client.get<{ id: string }[]>('/attendance/leave', employee.accessToken)).body;
    const decide = (token: string, id = request.id) => client.patch(`/attendance/leave/${id}`, { status: 'APPROVED', note: 'Enjoy' }, token);

    assert.equal((await decide(employee.accessToken)).status, 403); // role
    assert.equal((await decide(repOutside.accessToken)).status, 403); // role
    assert.equal((await decide(other.accessToken)).status, 404); // another company

    // The outside rep is not in the manager's team: invisible to the manager.
    const outside = await client.post('/attendance/leave', { fromDate: day(10), toDate: day(10), reason: 'Personal work' }, repOutside.accessToken);
    assert.equal((await decide(manager.accessToken, outside.body.id)).status, 404);
    assert.equal((await client.get('/attendance/leave', manager.accessToken)).body.some((l: { id: string }) => l.id === outside.body.id), false);

    // A manager cannot approve their own leave; the owner can.
    const own = await client.post('/attendance/leave', { fromDate: day(12), toDate: day(12), reason: 'Doctor visit' }, manager.accessToken);
    assert.equal((await decide(manager.accessToken, own.body.id)).status, 403);
    assert.equal((await decide(owner.accessToken, own.body.id)).status, 200);

    const approved = await decide(manager.accessToken);
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    assert.equal(approved.body.status, 'APPROVED');
    assert.equal(approved.body.decidedBy.name.length > 0, true);
    assert.equal((await decide(owner.accessToken)).status, 409); // already decided

    // Approved days show as leave, and the employee is told.
    const onLeave = (await client.get(`/attendance?date=${day(3)}`, manager.accessToken)).body;
    assert.equal(onLeave.members.find((m: { userId: string }) => m.userId === employee.id).status, 'LEAVE');
    const alerts = (await client.get('/notifications', employee.accessToken)).body;
    assert.ok(JSON.stringify(alerts).includes('Leave approved'));
  });

  test('datesBetween is inclusive', () => {
    assert.deepEqual(datesBetween('2026-02-27', '2026-03-01'), ['2026-02-27', '2026-02-28', '2026-03-01']);
  });
});

describe('quotations and sales orders', () => {
  let customerId: string;
  const body = () => ({
    customerId,
    lineItems: [{ description: 'Cotton roll', quantity: 10, unitPrice: 1000 }],
    taxRate: 5,
    validUntil: new Date(Date.now() + 10 * 86_400_000).toISOString(),
  });

  test('quotation → sent → accepted (sales order) → invoice, once', async () => {
    customerId = (await client.post('/customers', { name: 'Quote Buyer' }, rep.accessToken)).body.id;

    const quote = await client.post('/quotations', body(), rep.accessToken);
    assert.equal(quote.status, 201, JSON.stringify(quote.body));
    assert.equal(quote.body.number, 'QT-0001');
    assert.equal(quote.body.total, 10500);
    assert.equal(quote.body.status, 'DRAFT');
    const id = quote.body.id;

    // Still editable as a quotation: totals follow the items.
    const edited = await client.patch(`/quotations/${id}`, { lineItems: [{ description: 'Cotton roll', quantity: 20, unitPrice: 1000 }] }, rep.accessToken);
    assert.equal(edited.body.total, 21000);

    assert.equal((await client.post(`/quotations/${id}/invoice`, {}, rep.accessToken)).status, 409); // not accepted yet
    assert.equal((await client.patch(`/quotations/${id}/status`, { status: 'SENT' }, rep.accessToken)).body.status, 'SENT');

    const accepted = await client.patch(`/quotations/${id}/status`, { status: 'ACCEPTED' }, rep.accessToken);
    assert.equal(accepted.body.status, 'ACCEPTED');
    assert.equal(accepted.body.orderNumber, 'SO-0001');

    // An order's figures are fixed, and it cannot go back.
    assert.equal((await client.patch(`/quotations/${id}`, { taxRate: 0 }, rep.accessToken)).status, 409);
    assert.equal((await client.patch(`/quotations/${id}/status`, { status: 'REJECTED' }, rep.accessToken)).status, 409);
    assert.equal((await client.delete(`/quotations/${id}`, rep.accessToken)).status, 409);

    const invoiced = await client.post(`/quotations/${id}/invoice`, {}, rep.accessToken);
    assert.equal(invoiced.status, 201, JSON.stringify(invoiced.body));
    assert.equal(invoiced.body.invoice.total, 21000);
    assert.equal(invoiced.body.quotation.status, 'INVOICED');
    assert.equal((await client.post(`/quotations/${id}/invoice`, {}, rep.accessToken)).status, 409); // only once

    const orders = (await client.get('/quotations?orders=true', rep.accessToken)).body;
    assert.deepEqual(orders.map((o: { orderNumber: string }) => o.orderNumber), ['SO-0001']);
  });

  test('visibility follows the hierarchy; employees and other companies see nothing', async () => {
    const mine = await client.post('/quotations', body(), rep.accessToken);
    const count = async (token: string) => (await client.get('/quotations', token)).body.length;

    assert.equal(await count(rep.accessToken), 2);
    assert.equal(await count(manager.accessToken), 2); // team
    assert.equal(await count(owner.accessToken), 2);
    assert.equal(await count(repOutside.accessToken), 0);
    assert.equal((await client.get(`/quotations/${mine.body.id}`, repOutside.accessToken)).status, 404);
    assert.equal((await client.patch(`/quotations/${mine.body.id}/status`, { status: 'ACCEPTED' }, repOutside.accessToken)).status, 404);

    assert.equal((await client.get('/quotations', employee.accessToken)).status, 403);
    assert.equal((await client.post('/quotations', body(), employee.accessToken)).status, 403);

    assert.equal(await count(other.accessToken), 0);
    assert.equal((await client.get(`/quotations/${mine.body.id}`, other.accessToken)).status, 404);
    // Another company's customer cannot be quoted.
    assert.equal((await client.post('/quotations', body(), other.accessToken)).status, 400);

    // A draft can be deleted by the person who may see it.
    assert.equal((await client.delete(`/quotations/${mine.body.id}`, manager.accessToken)).status, 204);
  });
});

describe('sales targets', () => {
  const month = new Date().toISOString().slice(0, 7);

  test('set by those above, for people in their scope only', async () => {
    const set = (token: string, userId: string, amount = 500000) => client.raw('PUT', '/targets', { body: { userId, month, amount }, token });

    assert.equal((await set(owner.accessToken, rep.id)).status, 200);
    assert.equal((await set(manager.accessToken, rep.id, 600000)).status, 200); // own team; replaces
    assert.equal((await set(manager.accessToken, repOutside.id)).status, 404); // not in the team
    assert.equal((await set(rep.accessToken, rep.id)).status, 403);
    assert.equal((await set(employee.accessToken, rep.id)).status, 403);
    assert.equal((await set(owner.accessToken, employee.id)).status, 404); // employees do not sell
    assert.equal((await set(other.accessToken, rep.id)).status, 404); // another company
    assert.equal((await client.raw('PUT', '/targets', { body: { userId: rep.id, month: '2026-13', amount: 1 }, token: owner.accessToken })).status, 400);
  });

  test('achieved is the value of deals won in the month, per person', async () => {
    const customerId = (await client.post('/customers', { name: 'Target Buyer' }, rep.accessToken)).body.id;
    const deal = await client.post('/opportunities', { title: 'Won deal', amount: 150000, stage: 'NEGOTIATION', customerId }, rep.accessToken);
    await client.patch(`/opportunities/${deal.body.id}/stage`, { stage: 'WON' }, rep.accessToken);

    const forOwner = (await client.get(`/targets?month=${month}`, owner.accessToken)).body;
    const row = forOwner.rows.find((r: { userId: string }) => r.userId === rep.id);
    assert.equal(row.target, 600000);
    assert.equal(row.achieved, 150000);
    assert.equal(row.percent, 25);
    assert.equal(forOwner.rows.length, 3); // manager + two reps; no employee, no owner

    assert.deepEqual((await client.get('/targets', rep.accessToken)).body.rows.map((r: { userId: string }) => r.userId), [rep.id]);
    assert.equal((await client.get('/targets', manager.accessToken)).body.rows.length, 2); // self + team rep
    assert.equal((await client.get('/targets', employee.accessToken)).body.rows.length, 0);
    assert.equal((await client.get('/targets', other.accessToken)).body.rows.length, 0);
  });
});

describe('attendance in alerts and the AI briefing', () => {
  test('signals follow the check-in hour, the hierarchy and pending leave', async () => {
    const { attendanceSignals } = await import('@/modules/attendance/attendance.service');
    const me = async (token: string) => (await client.get('/auth/me', token)).body;
    const asUser = async (token: string) => {
      const m = await me(token);
      return { userId: m.id as string, companyId: m.companyId as string, role: m.role };
    };
    const owner_ = await asUser(owner.accessToken);
    const manager_ = await asUser(manager.accessToken);
    const rep_ = await asUser(rep.accessToken);

    // Thu 3 Dec 2026, 11:00 IST — past the check-in hour on a working day.
    const late = new Date('2026-12-03T05:30:00Z');
    // Same day, 09:00 IST — too early to flag anyone.
    const early = new Date('2026-12-03T03:30:00Z');
    // Sun 6 Dec 2026, 11:00 IST — not a working day.
    const sunday = new Date('2026-12-06T05:30:00Z');

    const forOwner = await attendanceSignals(owner_, late);
    assert.equal(forOwner.late, true);
    assert.equal(forOwner.me?.status, 'ABSENT');
    assert.equal(forOwner.team?.total, 4); // everyone except the owner
    assert.equal(forOwner.team?.missing.length, 4);

    const forManager = await attendanceSignals(manager_, late);
    assert.equal(forManager.team?.total, 2); // rep + employee in the team
    assert.ok(forManager.pendingLeave >= 0);

    const forRep = await attendanceSignals(rep_, late);
    assert.equal(forRep.team, null); // reps only see themselves
    assert.equal(forRep.pendingLeave, 0);

    assert.equal((await attendanceSignals(owner_, early)).late, false);
    assert.equal((await attendanceSignals(owner_, sunday)).late, false);
  });

  test('alerts and briefing include attendance for the right people', async () => {
    // A fresh request from a rep in the manager's team, waiting for the manager.
    const asked = await client.post('/attendance/leave', { fromDate: day(25), toDate: day(25), reason: 'Bank work' }, rep.accessToken);
    assert.equal(asked.status, 201, JSON.stringify(asked.body));

    // Real clock: check the endpoints answer with only the allowed kinds.
    const alerts = await client.get('/notifications/attention', manager.accessToken);
    assert.equal(alerts.status, 200);
    const kinds = new Set(alerts.body.items.map((i: { kind: string }) => i.kind));
    for (const k of kinds) assert.match(String(k), /^(TASK_OVERDUE|TASK_DUE_TODAY|INVOICE_OVERDUE|DEAL_OVERDUE|LEAD_STALE|EVENT_SOON|NOT_CHECKED_IN|TEAM_NOT_IN|LEAVE_PENDING)$/);
    assert.ok(kinds.has('LEAVE_PENDING'), JSON.stringify([...kinds]));
    const brief = await client.get('/ai/briefing', manager.accessToken);
    assert.equal(brief.status, 200);
    assert.ok(brief.body.points.some((p: { text: string }) => /leave request\(s\) waiting/.test(p.text)), JSON.stringify(brief.body.points));
  });
});

describe('tester findings: money, scope and dates', () => {
  test('a payment can never be more than the balance due', async () => {
    const cust = await client.post('/customers', { name: 'Balance Check Pvt Ltd' }, owner.accessToken);
    const inv = await client.post('/invoices', { customerId: cust.body.id, lineItems: [{ description: 'Website', quantity: 1, unitPrice: 10000 }], taxRate: 18, dueDate: day(7) }, owner.accessToken);
    assert.equal(inv.status, 201, JSON.stringify(inv.body));
    const pay = (amount: number) => client.post('/payments', { invoiceId: inv.body.id, amount, method: 'UPI' }, owner.accessToken);
    assert.equal((await pay(inv.body.total * 2)).status, 400);
    assert.equal((await pay(5000)).status, 201);
    assert.equal((await pay(inv.body.total)).status, 400); // only the rest is owed
    assert.equal((await pay(inv.body.total - 5000)).status, 201);
    assert.equal((await client.get(`/invoices/${inv.body.id}`, owner.accessToken)).body.status, 'PAID');
    assert.equal((await pay(1)).status, 400); // already fully paid
  });

  test('a manager can only give tasks to their own team', async () => {
    const task = (to: string) => client.post('/activities', { type: 'TASK', summary: 'Build landing page', assignedToId: to, dueAt: new Date().toISOString() }, manager.accessToken);
    assert.equal((await task(employee.id)).status, 201);
    assert.equal((await task(repOutside.id)).status, 403);
    const ownerId = (await client.get('/auth/me', owner.accessToken)).body.id;
    assert.equal((await client.post('/activities', { type: 'TASK', summary: 'Up the chain', assignedToId: ownerId }, manager.accessToken)).status, 403);
    const general = await client.post('/activities', { type: 'TASK', summary: 'Team task' }, owner.accessToken);
    assert.equal((await client.patch(`/activities/${general.body.id}/assign`, { assignedToId: repOutside.id }, manager.accessToken)).status, 403);
    assert.equal((await client.post('/activities', { type: 'TASK', summary: 'Anyone', assignedToId: repOutside.id }, owner.accessToken)).status, 201);
  });

  test('an event must end after it starts', async () => {
    const at = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
    assert.equal((await client.post('/calendar', { title: 'Backwards', startAt: at(3), endAt: at(2) }, manager.accessToken)).status, 400);
    assert.equal((await client.post('/calendar', { title: 'Not a date', startAt: 'soon', endAt: at(2) }, manager.accessToken)).status, 400);
    const ok = await client.post('/calendar', { title: 'Sprint review', startAt: at(2), endAt: at(3) }, manager.accessToken);
    assert.equal(ok.status, 201);
    assert.equal((await client.patch(`/calendar/${ok.body.id}`, { startAt: at(5), endAt: at(4) }, manager.accessToken)).status, 400);
  });

  test('an employee briefing is about their work, not the sales pipeline', async () => {
    const b = await client.get('/ai/briefing', employee.accessToken);
    assert.equal(b.status, 200);
    assert.ok(!b.body.points.some((p: { text: string }) => /pipeline/i.test(p.text)), JSON.stringify(b.body));
    assert.ok(!/deals/.test(b.body.headline), b.body.headline);
  });
});
