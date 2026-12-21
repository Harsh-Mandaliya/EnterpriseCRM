import type { NextFunction, Request, Response } from 'express';

import { PlatformAdmin } from '@/models';
import { invalidLoginMessage } from '@/modules/auth/auth.service';
import { ApiError } from '@/utils/apiError';
import { comparePassword, DUMMY_PASSWORD_HASH, hashPassword } from '@/utils/hash';
import { signPlatformToken, verifyPlatformToken } from '@/utils/jwt';
import { logger } from '@/utils/logger';

export interface PlatformRequest extends Request {
  adminId?: string;
}

/** Master admins only. The account is re-read on every request. */
export async function requirePlatformAdmin(req: PlatformRequest, _res: Response, next: NextFunction) {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) return next(ApiError.unauthorized('Missing access token'));

  let payload;
  try {
    payload = verifyPlatformToken(token);
  } catch {
    return next(ApiError.unauthorized('Invalid or expired access token'));
  }

  try {
    const active = await PlatformAdmin.exists({ _id: payload.adminId, isActive: true, tokenVersion: payload.version });
    if (!active) return next(ApiError.unauthorized('Session is no longer valid'));
    req.adminId = payload.adminId;
    return next();
  } catch (err) {
    return next(err);
  }
}

export async function login(email: string, password: string) {
  const admin = await PlatformAdmin.findOne({ email: email.trim().toLowerCase() }).select('+passwordHash');
  // One comparison either way, so timing does not reveal which e-mails exist.
  const valid = await comparePassword(password, admin?.passwordHash ?? DUMMY_PASSWORD_HASH);
  if (!admin || !valid || !admin.isActive) {
    logger.warn('Master admin sign-in refused');
    throw ApiError.unauthorized(invalidLoginMessage(password));
  }
  admin.lastLoginAt = new Date();
  await admin.save();
  return {
    accessToken: signPlatformToken({ adminId: admin._id.toString(), version: admin.tokenVersion }),
    admin: await getAdmin(admin._id.toString()),
  };
}

export async function getAdmin(adminId: string) {
  const admin = await PlatformAdmin.findById(adminId).lean();
  if (!admin) throw ApiError.notFound('Account not found');
  return { id: admin._id.toString(), name: admin.name, email: admin.email, lastLoginAt: admin.lastLoginAt };
}

export async function logout(adminId: string) {
  await PlatformAdmin.updateOne({ _id: adminId }, { $inc: { tokenVersion: 1 } });
}

export async function changePassword(adminId: string, currentPassword: string, newPassword: string) {
  const admin = await PlatformAdmin.findById(adminId).select('+passwordHash');
  if (!admin) throw ApiError.notFound('Account not found');
  if (!(await comparePassword(currentPassword, admin.passwordHash))) {
    throw ApiError.forbidden('Current password is incorrect');
  }
  if (currentPassword === newPassword) {
    throw ApiError.badRequest('New password must be different from the current one');
  }
  admin.passwordHash = await hashPassword(newPassword);
  admin.tokenVersion += 1;
  await admin.save();
  return { accessToken: signPlatformToken({ adminId, version: admin.tokenVersion }) };
}
