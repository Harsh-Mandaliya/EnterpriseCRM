import { api, createMember, PASSWORD, registerCompany, startTestServer, uniqueEmail, type TestContext } from './setup';

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

/**
 * Black-box test of every form: one correct body, then the same body with a
 * single wrong value. A wrong value must be refused with a 4xx that says why;
 * never saved (2xx) and never a crash (5xx).
 */
type Body = Record<string, unknown>;
interface Form {
  name: string;
  method?: 'POST' | 'PATCH' | 'PUT';
  path: string;
  good: () => Body;
  /** [field, wrong values] */
  bad: [string, unknown[]][];
  required: string[];
  /** Values that look odd but are right. */
  fine?: Body[];
}

let ctx: TestContext;
let client: ReturnType<typeof api>;
let token = '';
const id: Record<string, string> = {};
const rival: Record<string, string> = {};

const inDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString();
const day = (n: number) => inDays(n).slice(0, 10);
let n = 0;
const phone = () => `98${String(10_000_000 + (n += 1)).padStart(8, '0')}`;

const LONG = 'x'.repeat(5000);
const NOT_TEXT = [123, true, null, {}, [], { $ne: null }];
const NOT_NUMBER = ['12', 'abc', null, {}, -1];
const HUGE = [1e15, 1e300];
const BAD_ID = ['123', 'zzzzzzzzzzzzzzzzzzzzzzzz', 5, {}, { $ne: null }];
const BAD_DATE = ['tomorrow', '2026-13-45', '', 5];
const BAD_PHONE = ['abc', '12', '98765<script>', '9'.repeat(40)];

async function make(path: string, body: Body, as = token) {
  const res = await client.post(path, body, as);
  assert.equal(res.status, 201, `${path}: ${JSON.stringify(res.body)}`);
  return res.body.id as string;
}

before(async () => {
  ctx = await startTestServer();
  client = api(ctx.baseUrl);
  token = (await registerCompany(client)).accessToken;
  const other = (await registerCompany(client)).accessToken;
  id.user = (await createMember(client, token, 'SALES')).id;
  rival.user = (await createMember(client, other, 'SALES')).id;
  const invoice = (customerId: string) => ({ customerId, lineItems: [{ description: 'Item', quantity: 1, unitPrice: 1000 }], dueDate: inDays(5) });
  for (const [bag, as] of [[id, token], [rival, other]] as const) {
    bag.customer = await make('/customers', { name: 'Buyer', phone: phone() }, as);
    bag.lead = await make('/leads', { name: 'Lead', phone: phone() }, as);
    bag.deal = await make('/opportunities', { title: 'Deal' }, as);
    bag.product = await make('/products', { name: 'Cloth', price: 5 }, as);
    bag.invoice = await make('/invoices', invoice(bag.customer), as);
    await client.patch(`/invoices/${bag.invoice}/status`, { status: 'PENDING' }, as);
  }
});
after(() => ctx.close());

const line = { description: 'Item', quantity: 2, unitPrice: 50 };
const badLines = [[], 'x', null, [{}], [{ ...line, quantity: 0 }], [{ ...line, quantity: -1 }], [{ ...line, quantity: 1e15 }], [{ ...line, unitPrice: -5 }], [{ ...line, unitPrice: 1e300 }], [{ ...line, description: '  ' }], [{ ...line, productId: 'x' }]];

const FORMS: Form[] = [
  {
    name: 'customer',
    path: '/customers',
    good: () => ({ name: 'Good Buyer', email: uniqueEmail('c'), phone: phone(), gstin: '24AAKCS4821M1Z3', address: 'Surat' }),
    required: ['name'],
    bad: [['name', [...NOT_TEXT, '', '  ', 'A', LONG]], ['email', ['nope', 'a@b', 'a b@x.test', 5]], ['phone', BAD_PHONE], ['gstin', ['ABC', '24AAKCS4821M1Z', '000000000000000']], ['address', [LONG]], ['ownerId', [...BAD_ID, () => rival.user]]],
    fine: [{ email: '', phone: '', gstin: '' }, { gstin: '24aakcs4821m1z3' }, { name: 'શ્રી ગણેશ' }],
  },
  {
    name: 'lead',
    path: '/leads',
    good: () => ({ name: 'Good Lead', email: uniqueEmail('l'), phone: phone(), source: 'WEBSITE' }),
    required: ['name'],
    bad: [['name', [...NOT_TEXT, '', '  ', LONG]], ['email', ['nope', 5]], ['phone', BAD_PHONE], ['source', ['LINKEDIN', '', 1]], ['customerId', [...BAD_ID, () => rival.customer]], ['assignedToId', [...BAD_ID, () => rival.user]]],
    fine: [{ phone: '+91 98200 11223' }, { email: '', phone: '' }],
  },
  {
    name: 'deal',
    path: '/opportunities',
    good: () => ({ title: 'Good Deal', amount: 1000, stage: 'PROPOSAL', closeDate: inDays(9) }),
    required: ['title'],
    bad: [['title', [...NOT_TEXT, '', '  ', LONG]], ['amount', [...NOT_NUMBER, ...HUGE]], ['stage', ['DONE', '']], ['closeDate', BAD_DATE], ['customerId', [...BAD_ID, () => rival.customer]], ['leadId', [...BAD_ID, () => rival.lead]], ['ownerId', [...BAD_ID, () => rival.user]]],
    fine: [{ amount: 0 }],
  },
  {
    name: 'task',
    path: '/activities',
    good: () => ({ type: 'TASK', summary: 'Good Task', dueAt: inDays(1) }),
    required: ['summary'],
    bad: [['summary', [...NOT_TEXT, '', '  ', LONG]], ['type', ['PARTY', '']], ['dueAt', BAD_DATE], ['assignedToId', ['123', 5, {}, () => rival.user]], ['customerId', [...BAD_ID, () => rival.customer]], ['leadId', [...BAD_ID, () => rival.lead]], ['opportunityId', [...BAD_ID, () => rival.deal]]],
  },
  {
    name: 'product',
    path: '/products',
    good: () => ({ name: 'Good Product', price: 99.5, stockQty: 3 }),
    required: ['name', 'price'],
    bad: [['name', [...NOT_TEXT, '', '  ', LONG]], ['price', [...NOT_NUMBER, ...HUGE]], ['stockQty', [...NOT_NUMBER, ...HUGE]]],
    fine: [{ price: 0 }],
  },
  {
    name: 'invoice',
    path: '/invoices',
    good: () => ({ customerId: id.customer, lineItems: [line], taxRate: 18, dueDate: inDays(7) }),
    required: ['customerId', 'lineItems', 'dueDate'],
    bad: [['customerId', [...BAD_ID, () => rival.customer]], ['lineItems', badLines], ['taxRate', [-1, 101, 'x']], ['dueDate', BAD_DATE], ['notes', [LONG, 5]]],
    fine: [{ taxRate: 0 }, { dueDate: day(3) }],
  },
  {
    name: 'payment',
    path: '/payments',
    good: () => ({ invoiceId: id.invoice, amount: 1, method: 'UPI' }),
    required: ['invoiceId', 'amount'],
    bad: [['invoiceId', [...BAD_ID, () => rival.invoice]], ['amount', [...NOT_NUMBER, 0, ...HUGE, 1_000_000]], ['method', ['GOLD', '']], ['paidAt', BAD_DATE], ['reference', [LONG, 5]]],
  },
  {
    name: 'calendar event',
    path: '/calendar',
    good: () => ({ title: 'Good Event', type: 'MEETING', startAt: inDays(1), endAt: inDays(2) }),
    required: ['title', 'startAt', 'endAt'],
    bad: [['title', [...NOT_TEXT, '', '  ', LONG]], ['type', ['PARTY']], ['startAt', BAD_DATE], ['endAt', [...BAD_DATE, inDays(-5)]], ['attendeeIds', ['x', ['123'], [() => rival.user]]], ['customerId', [...BAD_ID, () => rival.customer]]],
  },
  {
    name: 'quotation',
    path: '/quotations',
    good: () => ({ customerId: id.customer, lineItems: [line], validUntil: inDays(10) }),
    required: ['customerId', 'lineItems', 'validUntil'],
    bad: [['customerId', [...BAD_ID, () => rival.customer]], ['lineItems', badLines], ['taxRate', [-1, 101]], ['validUntil', BAD_DATE], ['notes', [LONG]]],
  },
  {
    name: 'team',
    path: '/teams',
    good: () => ({ name: `Good Team ${(n += 1)}`, territory: 'Gujarat', memberIds: [] }),
    required: ['name'],
    bad: [['name', [...NOT_TEXT, '', 'A', LONG]], ['managerId', ['123', 5, () => rival.user]], ['memberIds', ['x', ['123'], [() => rival.user]]], ['territory', [LONG, 5]]],
  },
  {
    name: 'staff member',
    path: '/users',
    good: () => ({ name: 'Good Person', email: uniqueEmail('p'), password: PASSWORD, role: 'EMPLOYEE' }),
    required: ['name', 'email', 'password'],
    bad: [['name', [...NOT_TEXT, '', 'A', LONG]], ['email', ['nope', '', 5, { $ne: null }]], ['password', ['short', 'alllower1', 'NoNumbers', ` ${PASSWORD}`, LONG, 5]], ['role', ['OWNER', 'KING', '', 'MASTER']]],
  },
  {
    name: 'leave request',
    path: '/attendance/leave',
    good: () => ({ fromDate: day((n += 5)), toDate: day(n), reason: 'Family function' }),
    required: ['fromDate', 'toDate', 'reason'],
    bad: [['fromDate', [...BAD_DATE, '2026-02-31']], ['toDate', [...BAD_DATE, '2020-01-01']], ['reason', ['', 'x', LONG, 5]]],
  },
  {
    name: 'sales target',
    method: 'PUT',
    path: '/targets',
    good: () => ({ userId: id.user, month: '2027-01', amount: 5000 }),
    required: ['userId', 'month', 'amount'],
    bad: [['userId', [...BAD_ID, () => rival.user]], ['month', ['2027-13', 'Jan', '']], ['amount', [...NOT_NUMBER, ...HUGE]]],
  },
  {
    name: 'company details',
    method: 'PATCH',
    path: '/company/profile',
    good: () => ({ name: `Good Company ${(n += 1)}`, state: 'Gujarat', city: 'Surat', billing: { gstin: '24AAKCS4821M1Z3', email: 'a@x.test' } }),
    required: [],
    bad: [['name', [...NOT_TEXT, '', 'A', '123', LONG]], ['slug', ['a', 'has space', '-x-', LONG, 5]], ['state', ['Atlantis', '', 5]], ['city', ['', '1', '99999', LONG]], ['currency', ['RUPEE', '']], ['timezone', ['Mars/Base']], ['billing', [{ gstin: 'x' }, { email: 'x' }, { phone: 'abc' }, { unknown: 1 }, 5]]],
  },
];

/** Resolves the ids that only exist once the test company is there. */
const real = (value: unknown): unknown => (typeof value === 'function' ? value() : Array.isArray(value) ? value.map(real) : value);
const brief = (value: unknown) => String(JSON.stringify(value)).slice(0, 60);

describe('every form', () => {
  for (const form of FORMS) {
    const send = (body: unknown, as: string | undefined = token) => client.raw(form.method ?? 'POST', form.path, { token: as, body });

    test(`${form.name}: a correct form is saved`, async () => {
      for (const extra of [{}, ...(form.fine ?? [])]) {
        const res = await send({ ...form.good(), ...extra });
        assert.ok(res.status === 200 || res.status === 201, `${brief(extra)} → ${res.status} ${JSON.stringify(res.body)}`);
      }
    });

    test(`${form.name}: every wrong or missing value is refused with a reason`, async () => {
      const problems: string[] = [];
      const expectRefused = async (label: string, body: unknown) => {
        const res = await send(body);
        if (res.status < 400 || res.status >= 500 || !res.body.error || res.body.error === 'Validation failed') {
          problems.push(`${label} → ${res.status} ${res.status >= 400 ? JSON.stringify(res.body) : ''}`);
        }
      };
      for (const field of form.required) {
        const body = form.good();
        delete body[field];
        await expectRefused(`${field} missing`, body);
      }
      for (const [field, values] of form.bad) {
        for (const value of values.map(real)) await expectRefused(`${field} = ${brief(value)}`, { ...form.good(), [field]: value });
      }
      if (form.required.length) await expectRefused('empty form', {});
      await expectRefused('a list instead of a form', []);
      assert.deepEqual(problems, []);
    });

    test(`${form.name}: signed-out visitors are refused`, async () => {
      assert.equal((await client.raw(form.method ?? 'POST', form.path, { body: form.good() })).status, 401);
    });
  }

  test('broken JSON is refused politely', async () => {
    const res = await client.raw('POST', '/customers', { token, rawBody: '{"name": ' });
    assert.equal(res.status, 400);
  });

  test('text that looks like code is stored as plain text', async () => {
    const name = `<script>alert(1)</script> '; DROP TABLE x; --`;
    const res = await client.post('/customers', { name, phone: phone() }, token);
    assert.equal(res.body.name, name);
  });
});
