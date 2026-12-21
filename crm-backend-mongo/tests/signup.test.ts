import { api, createMember, PASSWORD, registerCompany, startTestServer, uniqueEmail, type TestContext } from './setup';

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

let ctx: TestContext;
let client: ReturnType<typeof api>;
const spaces = (n: number) => ' '.repeat(n);
const register = (companyName: unknown, extra: Record<string, unknown> = {}) =>
  client.post('/auth/register', { companyName, ownerName: 'Olivia Owner', email: uniqueEmail('o'), password: PASSWORD, ...extra });

before(async () => {
  ctx = await startTestServer();
  client = api(ctx.baseUrl);
});
after(() => ctx.close());

/* ---------- white box: the rules themselves ---------- */

describe('rules (white box)', () => {
  test('companyNameKey ignores case, spaces and punctuation, keeps other scripts', async () => {
    const { companyNameKey: key } = await import('@/models/Company.model');
    for (const same of ['Demo', ' DEMO ', 'De-mo', 'd e m o', 'Demo.', 'ＤＥＭＯ']) assert.equal(key(same), 'demo', same);
    assert.notEqual(key('Demo'), key('Demo 2'));
    assert.notEqual(key('કમલ'), key('કોમલ'));
    assert.equal(key('!!!'), '');
  });

  test('passwordProblem at each limit', async () => {
    const { passwordProblem: problem } = await import('@/utils/password');
    assert.equal(problem('Passw0rd'), undefined);
    assert.equal(problem('Pass w0rd'), undefined); // a space inside is fine
    assert.match(problem('Passw0r')!, /8 characters/);
    assert.equal(problem(`P1${'a'.repeat(70)}`), undefined); // 72
    assert.match(problem(`P1${'a'.repeat(71)}`)!, /72/); // 73
    assert.match(problem(`P1${'é'.repeat(36)}`)!, /72/); // 38 letters, 74 bytes
    for (const p of [' Passw0rd', 'Passw0rd ', '\tPassw0rd', 'Passw0rd\n', spaces(12)]) assert.match(problem(p)!, /space/);
  });

  test('comparePassword never matches past the 72 bytes bcrypt reads', async () => {
    const { comparePassword, hashPassword } = await import('@/utils/hash');
    const hash = await hashPassword(`${spaces(80)}Right1`);
    assert.equal(await comparePassword(`${spaces(80)}WRONG`, hash), false);
    assert.equal(await comparePassword('Passw0rd', await hashPassword('Passw0rd')), true);
    assert.equal(await comparePassword('Passw0rd', 'not-a-hash'), false);
  });

  test('companies that already shared a name: the oldest keeps it, the rest are reported', async () => {
    const { backfillCompanyNameKeys, Company } = await import('@/models/Company.model');
    const at = (n: number) => new Date(2020, 0, n);
    await Company.collection.insertMany([
      { name: 'Old Twin', slug: 'old-twin-b', createdAt: at(2) },
      { name: 'OLD TWIN', slug: 'old-twin-a', createdAt: at(1) },
      { name: 'Old Single', slug: 'old-single', createdAt: at(3) },
    ] as never[]);
    const result = await backfillCompanyNameKeys();
    assert.equal(result.added, 2);
    assert.equal(result.duplicates.length, 1);
    assert.match(result.duplicates[0], /^Old Twin/);
    assert.equal((await register('old twin')).status, 409);
    // The reported one can still be saved.
    const twin = await Company.findOne({ slug: 'old-twin-b' });
    twin!.city = 'Pune';
    await twin!.save();
  });
});

/* ---------- black box: through the API ---------- */

describe('password with spaces', () => {
  test('spaces before or after the right password never sign in, and the reason is shown', async () => {
    const owner = await registerCompany(client);
    assert.equal((await client.post('/auth/login', { email: owner.email, password: PASSWORD })).status, 200);
    for (const password of [` ${PASSWORD}`, `${PASSWORD} `, `${spaces(20)}${PASSWORD}`, `${spaces(80)}${PASSWORD}`, `\t${PASSWORD}`, spaces(5)]) {
      const res = await client.post('/auth/login', { email: owner.email, password });
      assert.equal(res.status, 401);
      assert.match(res.body.error, /starts or ends with a space/);
      assert.equal(res.body.accessToken, undefined);
    }
  });

  test('124 spaces before the password: refused with a readable message', async () => {
    const owner = await registerCompany(client);
    const res = await client.post('/auth/login', { email: owner.email, password: `${spaces(124)}${PASSWORD}` });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /too long.*spaces/i);
  });

  test('the space hint is the same for an unknown e-mail', async () => {
    const owner = await registerCompany(client);
    const known = await client.post('/auth/login', { email: owner.email, password: ` ${PASSWORD}` });
    const unknown = await client.post('/auth/login', { email: uniqueEmail(), password: ` ${PASSWORD}` });
    assert.deepEqual([known.status, known.body], [unknown.status, unknown.body]);
  });

  test('e-mail may have spaces and capitals; they are cleaned', async () => {
    const owner = await registerCompany(client);
    assert.equal((await client.post('/auth/login', { email: `  ${owner.email.toUpperCase()} `, password: PASSWORD })).status, 200);
  });

  test('no form accepts a new password with spaces around it or over 72 characters', async () => {
    const owner = await registerCompany(client);
    for (const bad of [` ${PASSWORD}`, `${PASSWORD} `, `${spaces(80)}Right1`, `P1${'a'.repeat(80)}`]) {
      assert.equal((await register(`Spacey ${Math.random()}`, { password: bad })).status, 400, 'register');
      assert.equal((await client.post('/users', { name: 'New Person', email: uniqueEmail(), password: bad, role: 'SALES' }, owner.accessToken)).status, 400, 'add user');
      assert.equal((await client.post('/auth/change-password', { currentPassword: PASSWORD, newPassword: bad }, owner.accessToken)).status, 400, 'change');
      const reset = await client.post('/auth/reset-password', { token: 'x'.repeat(30), password: bad });
      assert.ok(reset.body.details?.fieldErrors?.password, 'reset');
    }
  });
});

describe('company name and code are unique', () => {
  test('the same name is refused, however it is written', async () => {
    assert.equal((await register('Demo')).status, 201);
    for (const name of ['Demo', 'demo', '  DEMO  ', 'De mo', 'Demo.', 'D-E-M-O']) {
      const res = await register(name);
      assert.equal(res.status, 409, name);
      assert.match(res.body.error, /already registered/);
    }
    assert.equal((await register('Demo Exports')).status, 201);
  });

  test('a refused sign-up leaves nothing behind and the e-mail stays free', async () => {
    const email = uniqueEmail('free');
    assert.equal((await register('Demo', { email })).status, 409);
    assert.equal((await register('Free Mail Co', { email })).status, 201);
  });

  test('ten sign-ups with one name at the same moment: exactly one wins', async () => {
    const statuses = (await Promise.all(Array.from({ length: 10 }, () => register('Race Company')))).map(r => r.status);
    assert.equal(statuses.filter(s => s === 201).length, 1, statuses.join());
    assert.equal(statuses.filter(s => s === 409).length, 9, statuses.join());
    const { Company, User } = await import('@/models');
    assert.equal(await Company.countDocuments({ name: 'Race Company' }), 1);
    const companies = (await Company.find().select('_id').lean()).map(c => c._id);
    assert.equal(await User.countDocuments({ companyId: { $nin: companies } }), 0);
  });

  test('renaming to a taken name or code is refused; keeping your own is fine', async () => {
    const a = await registerCompany(client, 'Rename One');
    const b = await registerCompany(client, 'Rename Two');
    const patch = (body: unknown) => client.patch('/company/profile', body, b.accessToken);
    assert.equal((await patch({ name: 'RENAME one' })).status, 409);
    const codeA = (await client.get('/auth/me', a.accessToken)).body.company.slug;
    assert.equal((await patch({ slug: codeA })).status, 409);
    assert.equal((await patch({ slug: codeA.toUpperCase() })).status, 409);
    assert.equal((await patch({ name: 'Rename  TWO' })).status, 200);
    assert.equal((await patch({ name: 'Rename Three' })).status, 200);
    assert.equal((await register('Rename Two')).status, 201); // the old name is free again
    assert.equal((await client.patch('/company/branding', { displayName: 'Rename One' }, b.accessToken)).status, 409);
  });

  test('different names that shorten to the same code still get different codes', async () => {
    const codes = [];
    for (const n of [1, 2]) {
      const res = await register(`Very Long Company Name That Goes On And On ${n}`);
      codes.push((await client.get('/auth/me', res.body.accessToken)).body.company.slug);
    }
    assert.notEqual(codes[0], codes[1]);
  });
});

describe('registration form', () => {
  test('bad values are refused with the field named', async () => {
    const cases: [unknown, Record<string, unknown>, string][] = [
      ['A', {}, 'companyName'],
      ['   ', {}, 'companyName'],
      ['12345', {}, 'companyName'],
      ['!!!', {}, 'companyName'],
      ['x'.repeat(121), {}, 'companyName'],
      [undefined, {}, 'companyName'],
      [{ $ne: null }, {}, 'companyName'],
      ['Fine Co', { ownerName: ' ' }, 'ownerName'],
      ['Fine Co', { ownerName: '12345' }, 'ownerName'],
      ['Fine Co', { email: 'not-an-email' }, 'email'],
      ['Fine Co', { email: 'a b@x.test' }, 'email'],
      ['Fine Co', { password: 'alllower1' }, 'password'],
      ['Fine Co', { password: 'NoNumbers' }, 'password'],
      ['Fine Co', { state: 'Atlantis' }, 'state'],
      ['Fine Co', { state: 'Gujarat', city: '12345' }, 'city'],
      ['Fine Co', { state: 'Gujarat', city: '<script>' }, 'city'],
    ];
    for (const [name, extra, field] of cases) {
      const res = await register(name, extra);
      assert.equal(res.status, 400, `${field}: ${JSON.stringify([name, extra])}`);
      assert.ok(res.body.details.fieldErrors[field]?.length, `${field} named in ${JSON.stringify(res.body)}`);
      assert.notEqual(res.body.error, 'Validation failed');
    }
  });

  test('state and city are saved, returned, and changed by the owner only', async () => {
    const res = await register('Located Co', { state: 'Gujarat', city: '  Surat ' });
    const token = res.body.accessToken;
    const place = async () => {
      const { company } = (await client.get('/company/branding', token)).body;
      return [company.state, company.city];
    };
    assert.deepEqual(await place(), ['Gujarat', 'Surat']);
    assert.equal((await client.patch('/company/profile', { state: 'Kerala', city: 'Kochi' }, token)).status, 200);
    assert.deepEqual(await place(), ['Kerala', 'Kochi']);
    const admin = await createMember(client, token, 'ADMIN');
    assert.equal((await client.patch('/company/profile', { city: 'Pune' }, admin.accessToken)).status, 403);
    assert.equal((await register('No Place Co')).status, 201); // older app versions
  });
});
