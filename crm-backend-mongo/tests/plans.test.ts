import { api, createMember, PASSWORD, startTestServer, uniqueEmail, type TestContext } from './setup';

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

let ctx: TestContext;
let client: ReturnType<typeof api>;
let master = '';
const ADMIN = { email: 'boss@example.test', password: 'Mast3rPassword' };
const DAY = 86_400_000;

interface Co { id: string; token: string; email: string }
let n = 0;
async function company(): Promise<Co> {
  const email = uniqueEmail('owner');
  const res = await client.post('/auth/register', { companyName: `Plan Company ${(n += 1)}`, ownerName: 'Olivia Owner', email, password: PASSWORD });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { id: (await client.get('/auth/me', res.body.accessToken)).body.companyId, token: res.body.accessToken, email };
}
const put = (path: string, body: unknown, token = master) => client.raw('PUT', path, { token, body });
const post = (path: string, body: unknown, token = master) => client.post(path, body, token);
const plans = async () => Object.fromEntries((await client.get<any[]>('/platform/plans', master)).body.map(p => [p.name, p]));
const setPlan = async (c: Co, name: string, status = 'ACTIVE', endsAt: string | null = null, seats = 0) => {
  const res = await put(`/platform/companies/${c.id}/subscription`, { planId: (await plans())[name].id, status, endsAt, seats });
  assert.equal(res.status, 200, JSON.stringify(res.body));
};
const turn = (c: Co, module: string, state: string) => put('/platform/access', { companyIds: [c.id], module, state });
const opens = async (token: string, path: string) => (await client.get(path, token)).status;

before(async () => {
  ctx = await startTestServer();
  client = api(ctx.baseUrl);
  const { PlatformAdmin } = await import('@/models');
  const { hashPassword } = await import('@/utils/hash');
  const { ensurePlans } = await import('@/modules/platform/access');
  await PlatformAdmin.create({ name: 'Bo Boss', email: ADMIN.email, passwordHash: await hashPassword(ADMIN.password) });
  await ensurePlans();
  master = (await client.post('/platform/auth/login', ADMIN)).body.accessToken;
});
after(() => ctx.close());

describe('entitlements (white box)', () => {
  const id = { toString: () => 'p' } as never;
  const paid = { _id: id, name: 'Paid', modules: ['deals', 'reports'] as never[], maxUsers: 10 };
  const free = { _id: id, name: 'Free', modules: ['calendar'] as never[], maxUsers: 3 };
  const now = Date.UTC(2026, 5, 15);
  const at = (days: number) => new Date(now + days * DAY);
  const run = async (sub: unknown, access: unknown = null) => (await import('@/modules/platform/access')).entitlementsOf(sub as never, paid, free, access as never, {}, now);

  test('plan + extras − switched off', async () => {
    const e = await run({ status: 'ACTIVE', endsAt: null, seats: 0 }, { modulesOn: ['ai'], modulesOff: ['reports', 'leads'], rolesOff: {} });
    assert.deepEqual([...e.modules].sort(), ['ai', 'customers', 'deals']);
    assert.equal(e.userLimit, 10);
  });

  test('a trial ends at once, a paid period has 7 days of grace', async () => {
    const lapsed = async (status: string, days: number) => (await run({ status, endsAt: at(days), seats: 5 })).lapsed;
    assert.deepEqual([await lapsed('TRIAL', 1), await lapsed('TRIAL', -1)], [false, true]);
    assert.deepEqual([await lapsed('ACTIVE', -6), await lapsed('ACTIVE', -8)], [false, true]);
    assert.equal(await lapsed('CANCELLED', 100), true);
  });

  test('after the plan ends: free plan, extras paused, switched off stays off', async () => {
    const e = await run({ status: 'TRIAL', endsAt: at(-1), seats: 50 }, { modulesOn: ['ai'], modulesOff: ['calendar'], rolesOff: {} });
    assert.deepEqual([...e.modules].sort(), ['customers', 'leads']);
    assert.equal(e.userLimit, 3);
  });

  test('without any subscription nothing is limited', async () => {
    assert.equal((await run(null)).modules.size, 14);
  });

  test('every API area belongs to the right feature', async () => {
    const { moduleOfRequest: of } = await import('@/modules/platform/access');
    const cases: [string, string, string | null][] = [
      ['GET', '/api/v1/opportunities?x=1', 'deals'], ['POST', '/api/v1/payments', 'invoices'], ['GET', '/api/v1/leads/abc', 'leads'],
      ['GET', '/api/v1/leads/export', 'importexport'], ['POST', '/api/v1/customers/import', 'importexport'], ['GET', '/api/v1/reports/sales', 'reports'],
      ['GET', '/api/v1/reports/work-log', null], ['GET', '/api/v1/reports/receivables', 'invoices'], ['PATCH', '/api/v1/company/branding', 'branding'], ['GET', '/api/v1/company/branding', null],
      ['GET', '/api/v1/auth/me', null], ['GET', '/api/v1/activities', null], ['GET', '/api/v1/subscription', null],
    ];
    for (const [method, url, module] of cases) assert.equal(of(method, url), module, url);
  });

  test('months are added by the calendar', async () => {
    const { addMonths } = await import('@/modules/platform/billing.service');
    const iso = (d: string, m: number) => addMonths(new Date(d), m).toISOString().slice(0, 10);
    assert.equal(iso('2027-01-31T10:00:00Z', 1), '2027-02-28');
    assert.equal(iso('2026-12-15T10:00:00Z', 12), '2027-12-15');
  });
});

describe('plans', () => {
  test('a new company tries everything for 30 days', async () => {
    const me = (await client.get('/auth/me', (await company()).token)).body;
    assert.equal(me.access.status, 'TRIAL');
    assert.equal(me.access.modules.length, 14);
    const days = (new Date(me.access.endsAt).getTime() - Date.now()) / DAY;
    assert.ok(days > 29.9 && days <= 30);
  });

  test('companies from before plans keep everything, without an end', async () => {
    const c = await company();
    const { Subscription } = await import('@/models');
    const access = await import('@/modules/platform/access');
    await Subscription.deleteOne({ companyId: c.id });
    await access.ensurePlans();
    access.forgetEntitlements();
    const me = (await client.get('/auth/me', c.token)).body;
    assert.deepEqual([me.access.status, me.access.endsAt, me.access.modules.length], ['ACTIVE', null, 14]);
  });

  test('create, change, refuse a double name and bad values', async () => {
    const body = { name: 'Special', pricePerUser: 450, maxUsers: 20, modules: ['deals', 'deals'] };
    const made = await post('/platform/plans', body);
    assert.equal(made.status, 200);
    assert.deepEqual(made.body.modules, ['deals']);
    assert.equal((await post('/platform/plans', body)).status, 409);
    for (const bad of [{ name: '' }, { pricePerUser: -1 }, { pricePerUser: 1e9 }, { maxUsers: 0 }, { maxUsers: 1.5 }, { modules: ['magic'] }, { extra: 1 }]) {
      assert.equal((await post('/platform/plans', { ...body, name: 'Other', ...bad })).status, 400, JSON.stringify(bad));
    }
    const changed = await client.patch(`/platform/plans/${made.body.id}`, { highlight: true }, master);
    assert.equal(changed.body.highlight, true);
    assert.equal((await plans()).Growth.highlight, false); // one highlighted plan at a time
    const free = (await plans()).Free;
    assert.equal((await client.patch(`/platform/plans/${free.id}`, { isActive: false }, master)).status, 400);
    assert.equal((await client.patch(`/platform/plans/${free.id}`, { pricePerUser: 5 }, master)).status, 400);
  });

  test('the plan decides which pages of the API open', async () => {
    const c = await company();
    await setPlan(c, 'Starter');
    for (const path of ['/customers', '/leads', '/opportunities', '/invoices', '/calendar', '/activities', '/dashboard/summary']) assert.equal(await opens(c.token, path), 200, path);
    for (const path of ['/reports/sales', '/ai/briefing', '/attendance/me', '/targets', '/teams']) assert.equal(await opens(c.token, path), 403, path);
    const refused = await client.get('/ai/briefing', c.token);
    assert.match(refused.body.error, /plan/);
    assert.equal(refused.body.details.module, 'ai');
  });
});

describe('switches', () => {
  test('on gives an extra, off takes away, plan follows the plan again', async () => {
    const c = await company();
    const other = await company();
    await setPlan(c, 'Starter');
    await turn(c, 'ai', 'on');
    assert.equal(await opens(c.token, '/ai/briefing'), 200);
    await turn(c, 'invoices', 'off');
    assert.equal(await opens(c.token, '/invoices'), 403);
    assert.equal(await opens(c.token, '/payments'), 403);
    assert.equal(await opens(other.token, '/invoices'), 200); // only this company
    await turn(c, 'invoices', 'plan');
    await turn(c, 'ai', 'plan');
    assert.equal(await opens(c.token, '/invoices'), 200);
    assert.equal(await opens(c.token, '/ai/briefing'), 403);
  });

  test('hiding a feature from one role does not touch the others', async () => {
    const c = await company();
    const sales = await createMember(client, c.token, 'SALES');
    const manager = await createMember(client, c.token, 'MANAGER');
    const hide = (role: string, allowed: boolean) => put(`/platform/companies/${c.id}/roles`, { role, module: 'invoices', allowed });
    assert.equal((await hide('SALES', false)).status, 200);
    assert.equal(await opens(sales.accessToken, '/invoices'), 403);
    assert.match((await client.get('/invoices', sales.accessToken)).body.error, /role/);
    assert.equal(await opens(manager.accessToken, '/invoices'), 200);
    assert.ok(!(await client.get('/auth/me', sales.accessToken)).body.access.modules.includes('invoices'));
    await hide('SALES', true);
    assert.equal(await opens(sales.accessToken, '/invoices'), 200);
    assert.equal((await hide('OWNER', false)).status, 400);
  });

  test('a switch never gives a role more than the role may do', async () => {
    const c = await company();
    const employee = await createMember(client, c.token, 'EMPLOYEE');
    await turn(c, 'quotations', 'on');
    assert.equal(await opens(employee.accessToken, '/quotations'), 403);
  });

  test('bad input is refused', async () => {
    const c = await company();
    assert.equal((await put('/platform/access', { companyIds: [], module: 'ai', state: 'on' })).status, 400);
    assert.equal((await put('/platform/access', { companyIds: [c.id], module: 'magic', state: 'on' })).status, 400);
    assert.equal((await put('/platform/access', { companyIds: [c.id], module: 'ai', state: 'maybe' })).status, 400);
    assert.equal((await put('/platform/access', { companyIds: ['0'.repeat(24)], module: 'ai', state: 'on' })).status, 404);
  });
});

test('no alerts about a feature that is switched off', async () => {
  const c = await company();
  const customer = await client.post('/customers', { name: 'Late Payer' }, c.token);
  const invoice = await client.post('/invoices', { customerId: customer.body.id, lineItems: [{ description: 'Item', quantity: 1, unitPrice: 100 }], dueDate: new Date(Date.now() - 9 * DAY).toISOString() }, c.token);
  await client.patch(`/invoices/${invoice.body.id}/status`, { status: 'PENDING' }, c.token);
  const kinds = async () => (await client.get('/notifications/attention', c.token)).body.items.map((i: { kind: string }) => i.kind);
  assert.ok((await kinds()).includes('INVOICE_OVERDUE'));
  await turn(c, 'invoices', 'off');
  assert.ok(!(await kinds()).includes('INVOICE_OVERDUE'));
});

describe('user limit', () => {
  test('the plan limits active users; more seats or deactivating makes room', async () => {
    const c = await company();
    await setPlan(c, 'Free'); // 3 users
    const add = () => client.post('/users', { name: 'New Person', email: uniqueEmail('u'), password: PASSWORD, role: 'SALES' }, c.token);
    const first = await add();
    assert.equal((await add()).status, 201);
    const full = await add();
    assert.equal(full.status, 403);
    assert.match(full.body.error, /3 active users/);
    await client.patch(`/users/${first.body.id}`, { isActive: false }, c.token);
    assert.equal((await add()).status, 201);
    assert.equal((await client.patch(`/users/${first.body.id}`, { isActive: true }, c.token)).status, 403);
    await setPlan(c, 'Starter', 'ACTIVE', new Date(Date.now() + 30 * DAY).toISOString(), 4);
    assert.equal((await client.patch(`/users/${first.body.id}`, { isActive: true }, c.token)).status, 200);
    assert.equal((await add()).status, 403);
  });
});

describe('pausing a company', () => {
  test('nobody of it can work or sign in until it is reopened', async () => {
    const c = await company();
    const other = await company();
    assert.equal((await put(`/platform/companies/${c.id}/status`, { status: 'SUSPENDED', reason: 'Payment due' })).status, 200);
    const refused = await client.get('/customers', c.token);
    assert.equal(refused.status, 403);
    assert.match(refused.body.error, /paused: Payment due/);
    assert.equal((await client.post('/auth/login', { email: c.email, password: PASSWORD })).status, 403);
    assert.equal((await client.post('/auth/login', { email: c.email, password: 'Wrong1234' })).status, 401); // not told to strangers
    assert.equal(await opens(other.token, '/customers'), 200);
    await put(`/platform/companies/${c.id}/status`, { status: 'ACTIVE' });
    assert.equal((await client.post('/auth/login', { email: c.email, password: PASSWORD })).status, 200);
  });
});

describe('invoices', () => {
  const bill = async (c: Co, plan = 'Growth', extra = {}) => post('/platform/invoices', { companyId: c.id, planId: (await plans())[plan].id, seats: 5, months: 12, ...extra });

  test('amount with GST; paying starts the plan; paying again renews it', async () => {
    const c = await company();
    const made = await bill(c);
    assert.equal(made.status, 200, JSON.stringify(made.body));
    assert.deepEqual([made.body.subtotal, made.body.tax, made.body.total], [35940, 6469.2, 42409.2]); // 599 × 5 × 12 + 18%
    assert.match(made.body.number, /^CRM-\d{4}-\d{4}$/);
    const paid = await post(`/platform/invoices/${made.body.id}/pay`, { method: 'UPI', reference: 'UTR1' });
    assert.equal(paid.body.status, 'PAID');
    const state = (await client.get('/subscription', c.token)).body;
    assert.deepEqual([state.plan, state.status, state.seats, state.userLimit], ['Growth', 'ACTIVE', 5, 5]);
    assert.equal(state.endsAt, paid.body.periodEnd);

    const next = await bill(c, 'Growth', { months: 1 });
    const renewed = await post(`/platform/invoices/${next.body.id}/pay`, { method: 'UPI' });
    assert.equal(renewed.body.periodStart, paid.body.periodEnd); // no paid day is lost
  });

  test('two clicks pay once; a cancelled or paid invoice stays so', async () => {
    const c = await company();
    const { id } = (await bill(c, 'Starter')).body;
    const both = await Promise.all([1, 2].map(() => post(`/platform/invoices/${id}/pay`, { method: 'CASH' })));
    assert.deepEqual(both.map(r => r.status).sort(), [200, 409]);
    assert.equal((await post(`/platform/invoices/${id}/void`, {})).status, 409);
    const second = (await bill(c, 'Starter')).body.id;
    assert.equal((await post(`/platform/invoices/${second}/void`, {})).status, 200);
    assert.equal((await post(`/platform/invoices/${second}/pay`, { method: 'CASH' })).status, 409);
  });

  test('five invoices at the same moment all get their own number', async () => {
    const c = await company();
    const planId = (await plans()).Starter.id;
    const made = await Promise.all(Array.from({ length: 5 }, () => post('/platform/invoices', { companyId: c.id, planId, seats: 2, months: 1 })));
    assert.deepEqual(made.map(r => r.status), [200, 200, 200, 200, 200]);
    assert.equal(new Set(made.map(r => r.body.number)).size, 5);
  });

  test('wrong invoices are refused', async () => {
    const c = await company();
    for (const [extra, status] of [[{ seats: 0 }, 400], [{ seats: 2.5 }, 400], [{ seats: 51 }, 400], [{ months: 0 }, 400], [{ months: 99 }, 400], [{ taxRate: 101 }, 400], [{ companyId: '0'.repeat(24) }, 404]] as const) {
      assert.equal((await bill(c, 'Growth', extra)).status, status, JSON.stringify(extra));
    }
    assert.equal((await bill(c, 'Free', { seats: 1 })).status, 400);
    await createMember(client, c.token, 'SALES');
    assert.match((await bill(c, 'Growth', { seats: 1 })).body.error, /2 active users/);
  });

  test('revenue adds paid invoices only', async () => {
    const before = (await client.get('/platform/revenue', master)).body;
    const c = await company();
    const a = (await bill(c, 'Starter', { seats: 2, months: 1, taxRate: 0 })).body; // 598
    await bill(c, 'Starter', { seats: 2, months: 1, taxRate: 0 });
    await post(`/platform/invoices/${a.id}/pay`, { method: 'UPI' });
    const now = (await client.get('/platform/revenue', master)).body;
    assert.equal(Math.round((now.received - before.received) * 100) / 100, 598);
    assert.equal(now.open.count - before.open.count, 1);
    assert.equal(now.monthlyRecurring - before.monthlyRecurring, 598);
    assert.equal(Math.round((now.months.at(-1).revenue - before.months.at(-1).revenue) * 100) / 100, 598);
  });
});

describe('requests', () => {
  test('ask for a feature, approve it, use it', async () => {
    const c = await company();
    await setPlan(c, 'Starter');
    const ask = () => client.post('/subscription/requests', { kind: 'FEATURE', module: 'ai', message: 'Please' }, c.token);
    const sent = await ask();
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.equal((await ask()).status, 409); // once is enough
    const open = (await client.get('/platform/requests?status=OPEN', master)).body.items;
    assert.ok(open.some((r: { id: string }) => r.id === sent.body.id));
    assert.equal((await post(`/platform/requests/${sent.body.id}/decide`, { status: 'APPROVED', reply: 'Enjoy' })).status, 200);
    assert.equal(await opens(c.token, '/ai/briefing'), 200);
    assert.equal((await post(`/platform/requests/${sent.body.id}/decide`, { status: 'DECLINED' })).status, 409);
    assert.equal((await ask()).status, 409); // already has it
    assert.equal((await client.get('/subscription', c.token)).body.requests[0].reply, 'Enjoy');
  });

  test('approving a plan makes the invoice; one that cannot be made stays open', async () => {
    const c = await company();
    const planId = (await plans()).Growth.id;
    const good = await client.post('/subscription/requests', { kind: 'PLAN', planId, seats: 3 }, c.token);
    await post(`/platform/requests/${good.body.id}/decide`, { status: 'APPROVED' });
    assert.equal((await client.get('/subscription', c.token)).body.invoices.length, 1);
    const tooMany = await client.post('/subscription/requests', { kind: 'PLAN', planId, seats: 999 }, c.token);
    assert.equal((await post(`/platform/requests/${tooMany.body.id}/decide`, { status: 'APPROVED' })).status, 400);
    assert.equal((await client.get('/subscription', c.token)).body.requests[0].status, 'OPEN');
  });

  test('only Owner and Admin see billing; bad requests are refused', async () => {
    const c = await company();
    for (const role of ['MANAGER', 'SALES', 'EMPLOYEE'] as const) assert.equal(await opens((await createMember(client, c.token, role)).accessToken, '/subscription'), 403);
    assert.equal(await opens((await createMember(client, c.token, 'ADMIN')).accessToken, '/subscription'), 200);
    for (const body of [{}, { kind: 'MONEY' }, { kind: 'FEATURE' }, { kind: 'FEATURE', module: 'magic' }, { kind: 'OTHER' }, { kind: 'OTHER', message: 'hi' }, { kind: 'PLAN', planId: 'x', seats: 1 }]) {
      const res = await client.post('/subscription/requests', body, c.token);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    assert.equal((await client.post('/subscription/requests', { kind: 'PLAN', planId: (await plans()).Free.id, seats: 1 }, c.token)).status, 400);
  });
});

test('no company account reaches the owner routes, and every change is logged', async () => {
  const c = await company();
  const tries: [string, string][] = [['GET', '/plans'], ['POST', '/plans'], ['GET', '/access'], ['PUT', '/access'], ['PUT', `/companies/${c.id}/subscription`], ['PUT', `/companies/${c.id}/status`], ['PUT', `/companies/${c.id}/roles`], ['GET', '/revenue'], ['GET', '/invoices'], ['POST', '/invoices'], ['GET', '/requests'], ['GET', '/log']];
  for (const [method, path] of tries) assert.equal((await client.raw(method, `/platform${path}`, { token: c.token, body: method === 'GET' ? undefined : {} })).status, 401, path);
  await turn(c, 'ai', 'off');
  const { items } = (await client.get('/platform/log', master)).body;
  assert.match(items[0].text, /ai switched off/);
  assert.equal(items[0].by, 'Bo Boss');
});
