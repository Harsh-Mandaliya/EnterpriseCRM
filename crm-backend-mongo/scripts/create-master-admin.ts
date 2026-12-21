/**
 * Creates the master admin account, or resets its password.
 *
 *   MASTER_ADMIN_NAME, MASTER_ADMIN_EMAIL, MASTER_ADMIN_PASSWORD
 *   npm run create:master-admin
 *
 * The password comes from the environment, not from arguments, so it
 * does not end up in the shell history or the process list.
 */
import mongoose from 'mongoose';

import { env } from '@/config/env';
import { PlatformAdmin } from '@/models';
import { hashPassword } from '@/utils/hash';
import { assertPasswordPolicy } from '@/utils/password';

async function run() {
  const name = process.env.MASTER_ADMIN_NAME?.trim() || 'Master Admin';
  const email = process.env.MASTER_ADMIN_EMAIL?.trim().toLowerCase() ?? '';
  const password = process.env.MASTER_ADMIN_PASSWORD ?? '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Set MASTER_ADMIN_EMAIL to a valid e-mail address');
  assertPasswordPolicy(password);

  await mongoose.connect(env.mongoUri);
  await PlatformAdmin.init();
  const existing = await PlatformAdmin.findOne({ email });
  const admin = existing ?? new PlatformAdmin({ email });
  admin.set({ name, passwordHash: await hashPassword(password), isActive: true, tokenVersion: admin.tokenVersion + 1 });
  await admin.save();
  console.log(`[master-admin] ${existing ? 'password reset for' : 'created'} ${email}`);
}

run()
  .catch(err => {
    console.error('[master-admin] failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
