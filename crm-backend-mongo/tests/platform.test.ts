import { api, createMember, PASSWORD, registerCompany, startTestServer, uniqueEmail, type TestContext } from './setup';

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

let ctx: TestContext;
let client: ReturnType<typeof api>;
const ADMIN = { email: 'master@example.test', password: 'Mast3rPassword' };
let master = '';
let alpha: { id: string; token: string };
let beta: { id: string; token: string };

const register = (companyName: string, extra: Record<string, unknown> = {}) =>
  client.post('/auth/register', { companyName, ownerName: 'Olivia Owner', email: uniqueEmail('o'), password: PASSWORD, ...extra });

before(async () => {
  ctx = await startTestServer();
  client = api(ctx.baseUrl);
  const { PlatformAdmin } = await import('@/models');
  const { hashPassword } = await import('@/utils/hash');
  await PlatformAdmin.create({ name: 'Mona Master', email: ADMIN.email, passwordHash: await hashPassword(ADMIN.password) });

  const setUp = async (name: string, state: string, city: string) => {
    const res = await register(name, { state, city });
    assert.equal(res.status, 201);
    const token = res.body.accessToken;
    return { id: (await client.get('/auth/me', token)).body.companyId as string, token };
  };
  alpha = await setUp('Alpha Mills', 'Gujarat', 'Surat');
  beta = await setUp('Beta Labs', 'Karnataka', 'Bengaluru');
  for (const [name, role] of [['Adam Admin', 'ADMIN'], ['Mia Manager', 'MANAGER'], ['Sam Sales', 'SALES'], ['Eva Employee', 'EMPLOYEE']]) {
    const res = await client.post('/users', { name, email: uniqueEmail('u'), password: PASSWORD, role }, alpha.token);
    assert.equal(res.status, 201);
  }

  // Alpha: one invoice of 1000, 400 received. Beta: nothing.
  const customer = await client.post('/customers', { name: 'Buyer', phone: '9876543210' }, alpha.token);
  const invoice = await client.post(
    '/invoices',
    { customerId: customer.body.id, lineItems: [{ description: 'Cloth', quantity: 1, unitPrice: 1000 }], taxRate: 0, dueDate: new Date(Date.now() + 864e5).toISOString() },
    alpha.token,
  );
  assert.equal(invoice.status, 201, JSON.stringify(invoice.body));
  await client.patch(`/invoices/${invoice.body.id}/status`, { status: 'PENDING' }, alpha.token);
  const paid = await client.post('/payments', { invoiceId: invoice.body.id, amount: 400, method: 'UPI' }, alpha.token);
  assert.equal(paid.status, 201, JSON.stringify(paid.body));

  master = (await client.post('/platform/auth/login', ADMIN)).body.accessToken;
  assert.ok(master);
});

after(() => ctx.close());

describe('master admin: who may enter', () => {
  const paths = () => ['/platform/me', '/platform/overview', '/platform/companies', `/platform/companies/${alpha.id}`, `/platform/companies/${alpha.id}/activity`, '/platform/people'];

  test('no token, a broken token and every company role are refused on every route', async () => {
    const tokens: (string | undefined)[] = [undefined, 'not-a-jwt', alpha.token];
    for (const role of ['ADMIN', 'MANAGER', 'SALES', 'EMPLOYEE'] as const) tokens.push((await createMember(client, beta.token, role)).accessToken);
    for (const token of tokens) for (const path of paths()) assert.equal((await client.get(path, token)).status, 401, path);
  });

  test('a master admin token opens no company route', async () => {
    for (const path of ['/auth/me', '/users', '/customers', '/leads', '/invoices', '/company/branding']) {
      assert.equal((await client.get(path, master)).status, 401, path);
    }
  });

  test('a company account cannot sign in as master admin, nor the reverse', async () => {
    const owner = await registerCompany(client);
    assert.equal((await client.post('/platform/auth/login', { email: owner.email, password: PASSWORD })).status, 401);
    assert.equal((await client.post('/auth/login', ADMIN)).status, 401);
  });

  test('wrong password, spaces around it and an unknown e-mail are refused', async () => {
    for (const password of ['wrong', ` ${ADMIN.password}`, `${ADMIN.password} `, `${' '.repeat(110)}${ADMIN.password}`]) {
      assert.equal((await client.post('/platform/auth/login', { ...ADMIN, password })).status, 401);
    }
    assert.equal((await client.post('/platform/auth/login', { ...ADMIN, email: 'x@example.test' })).status, 401);
    assert.equal((await client.post('/platform/auth/login', { email: { $ne: null }, password: { $ne: null } })).status, 400);
    assert.equal((await client.post('/platform/auth/login', {})).status, 400);
  });

  test('nothing can be written through the master admin API', async () => {
    for (const method of ['POST', 'PATCH', 'DELETE']) {
      assert.equal((await client.raw(method, `/platform/companies/${alpha.id}`, { token: master, body: {} })).status, 404);
    }
  });
});

describe('master admin: figures', () => {
  test('overview counts companies, all five roles, money and places', async () => {
    const { status, body } = await client.get('/platform/overview', master);
    assert.equal(status, 200);
    const { Company, User } = await import('@/models');
    assert.equal(body.companies.total, await Company.countDocuments());
    assert.equal(body.staff.total, await User.countDocuments());
    for (const role of ['OWNER', 'ADMIN', 'MANAGER', 'SALES', 'EMPLOYEE']) assert.equal(body.staff[role], await User.countDocuments({ role }), role);
    assert.deepEqual(body.revenue, [{ currency: 'INR', revenue: 400, invoiced: 1000 }]);
    assert.equal(body.monthlyRevenue.length, 6);
    assert.equal(body.monthlyRevenue.at(-1).revenue, 400);
    const gujarat = body.states.find((s: { state: string }) => s.state === 'Gujarat');
    assert.deepEqual(gujarat, { state: 'Gujarat', companies: 1, staff: 5, revenue: 400, cities: [{ city: 'Surat', companies: 1 }] });
  });

  test('a company page shows its own numbers only', async () => {
    const a = (await client.get(`/platform/companies/${alpha.id}`, master)).body;
    assert.equal(a.name, 'Alpha Mills');
    assert.deepEqual([a.staff.OWNER, a.staff.ADMIN, a.staff.MANAGER, a.staff.SALES, a.staff.EMPLOYEE, a.staff.total], [1, 1, 1, 1, 1, 5]);
    assert.equal(a.revenue, 400);
    assert.equal(a.records.customers, 1);
    assert.equal(a.records.invoices, 1);
    assert.deepEqual(a.leaders.map((l: { role: string }) => l.role), ['OWNER', 'ADMIN']);
    const b = (await client.get(`/platform/companies/${beta.id}`, master)).body;
    assert.equal(b.revenue, 0);
    assert.equal(b.records.invoices, 0);
  });

  test('money in another currency is never added to rupees', async () => {
    await client.patch('/company/profile', { currency: 'USD' }, alpha.token);
    const { body } = await client.get('/platform/overview', master);
    assert.equal(body.revenue.find((r: { currency: string }) => r.currency === 'USD').revenue, 400);
    assert.equal(body.revenue.find((r: { currency: string }) => r.currency === 'INR').revenue, 0);
    assert.equal(body.monthlyRevenue.at(-1).revenue, 0);
    await client.patch('/company/profile', { currency: 'INR' }, alpha.token);
  });

  test('search, filter, sort and paging', async () => {
    const names = async (query: string) => (await client.get(`/platform/companies?${query}`, master)).body.items.map((c: { name: string }) => c.name);
    assert.deepEqual(await names('search=alpha'), ['Alpha Mills']);
    assert.deepEqual(await names('search=SURAT'), ['Alpha Mills']);
    assert.deepEqual(await names('state=Karnataka'), ['Beta Labs']);
    assert.deepEqual(await names('state=Gujarat&city=surat'), ['Alpha Mills']);
    assert.deepEqual(await names('state=Goa'), []);
    assert.equal((await names('sort=revenue'))[0], 'Alpha Mills');
    assert.equal((await names('sort=staff'))[0], 'Alpha Mills');
    assert.ok(!(await names('state=none')).includes('Alpha Mills'));
    const all = await names('sort=name&pageSize=100');
    const page2 = (await client.get('/platform/companies?sort=name&pageSize=1&page=2', master)).body;
    assert.deepEqual(page2.items.map((c: { name: string }) => c.name), [all[1]]);
    assert.equal(page2.total, all.length);
    // Symbols are searched as text, not as a pattern.
    assert.deepEqual(await names(`search=${encodeURIComponent('.*')}`), []);
    assert.deepEqual(await names(`search=${encodeURIComponent('(((')}`), []);
  });

  test('bad ids and bad filters are refused, an unknown company is 404', async () => {
    assert.equal((await client.get('/platform/companies/123', master)).status, 400);
    assert.equal((await client.get('/platform/companies/000000000000000000000000', master)).status, 404);
    assert.equal((await client.get('/platform/companies/000000000000000000000000/activity', master)).status, 404);
    for (const q of ['state=Atlantis', 'sort=hack', 'page=0', 'page=-1', 'page=abc', 'pageSize=1000']) {
      assert.equal((await client.get(`/platform/companies?${q}`, master)).status, 400, q);
    }
    assert.equal((await client.get('/platform/people?role=KING', master)).status, 400);
    assert.equal((await client.get('/platform/people?role[$ne]=OWNER', master)).status, 400);
  });

  test('people by company and role, without any secret', async () => {
    const res = await client.get(`/platform/people?companyId=${alpha.id}&role=ADMIN`, master);
    assert.deepEqual(res.body.items.map((p: { name: string }) => p.name), ['Adam Admin']);
    assert.equal(res.body.items[0].company.name, 'Alpha Mills');
    const everyone = await client.get('/platform/people?pageSize=100', master);
    assert.doesNotMatch(JSON.stringify(everyone.body), /passwordHash|googleId|\$2[aby]\$/);
  });

  test('activity shows who did what in that company only', async () => {
    const { body } = await client.get(`/platform/companies/${alpha.id}/activity`, master);
    assert.ok(body.items.some((r: { action: string; actor: { name: string } }) => r.action === 'work.payment.recorded' && r.actor.name === 'Olivia Owner'));
    const other = await client.get(`/platform/companies/${beta.id}/activity`, master);
    assert.ok(!other.body.items.some((r: { action: string }) => r.action === 'work.payment.recorded'));
  });
});

describe('master admin: session', () => {
  test('changing the password and signing out end older tokens', async () => {
    const first = (await client.post('/platform/auth/login', ADMIN)).body.accessToken;
    const change = (body: unknown, token: string) => client.post('/platform/auth/change-password', body, token);
    assert.equal((await change({ currentPassword: 'nope', newPassword: 'N3wMasterPass' }, first)).status, 403);
    assert.equal((await change({ currentPassword: ADMIN.password, newPassword: 'weak' }, first)).status, 400);
    assert.equal((await change({ currentPassword: ADMIN.password, newPassword: ADMIN.password }, first)).status, 400);
    const changed = await change({ currentPassword: ADMIN.password, newPassword: 'N3wMasterPass' }, first);
    assert.equal(changed.status, 200);
    assert.equal((await client.get('/platform/me', first)).status, 401);
    assert.equal((await client.get('/platform/me', changed.body.accessToken)).status, 200);
    assert.equal((await client.post('/platform/auth/logout', {}, changed.body.accessToken)).status, 204);
    assert.equal((await client.get('/platform/me', changed.body.accessToken)).status, 401);
  });

  test('a disabled master admin is locked out at once', async () => {
    const { PlatformAdmin } = await import('@/models');
    const login = { ...ADMIN, password: 'N3wMasterPass' };
    const token = (await client.post('/platform/auth/login', login)).body.accessToken;
    await PlatformAdmin.updateOne({ email: ADMIN.email }, { isActive: false });
    assert.equal((await client.get('/platform/overview', token)).status, 401);
    assert.equal((await client.post('/platform/auth/login', login)).status, 401);
  });
});
