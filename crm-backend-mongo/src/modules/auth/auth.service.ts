import { createHash, randomBytes, randomUUID } from 'crypto';

import {
  Company,
  User,
  RefreshToken,
  PasswordResetToken,
  Subscription,
} from '@/models';

import { companyNameTaken, uniqueCompanySlug } from '@/models/Company.model';

import {
  hashPassword,
  comparePassword,
  DUMMY_PASSWORD_HASH,
} from '@/utils/hash';

import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '@/utils/jwt';

import { assertPasswordPolicy, hasEdgeSpaces } from '@/utils/password';
import { verifyGoogleToken } from '@/utils/google';
import { assertNotSuspended, entitlementsFor, modulesForRole, startTrial } from '@/modules/platform/access';
import { ApiError } from '@/utils/apiError';
import { audit } from '@/utils/audit';
import { logger } from '@/utils/logger';
import { env } from '@/config/env';

import { getBrandingForUser } from '@/modules/company/company.service';

/* ============================================================
   CONFIG
============================================================ */

const PASSWORD_RESET_TTL_MINUTES = 30;

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/* ============================================================
   TOKEN PAIR
============================================================ */

async function issueTokenPair(
  user: {
    id: string;
    companyId: string;
    role: string;
  },
  familyId: string = randomUUID(),
) {
  const accessToken =
    signAccessToken({
      userId: user.id,
      companyId: user.companyId,
      role: user.role,
    });

  const tokenId =
    randomUUID();

  const refreshToken =
    signRefreshToken({
      userId: user.id,
      tokenId,
    });

  const expiresAt =
    new Date();

  expiresAt.setDate(
    expiresAt.getDate() +
      env.jwt.refreshExpiresDays,
  );

  await RefreshToken.create({
    _id: tokenId,
    userId: user.id,
    familyId,
    tokenHash: sha256(refreshToken),
    expiresAt,
  });

  return {
    accessToken,
    refreshToken,
  };
}

function tokenSubject(user: {
  _id: { toString(): string };
  companyId: { toString(): string };
  role: string;
}) {
  return {
    id: user._id.toString(),
    companyId: user.companyId.toString(),
    role: user.role,
  };
}

/* ============================================================
   REGISTER COMPANY
============================================================ */

export async function registerCompany(
  input: {
    companyName: string;
    ownerName: string;
    email: string;
    password: string;
    state?: string;
    city?: string;
  },
) {
  const companyName = input.companyName.trim();
  const ownerName = input.ownerName.trim();
  const email = input.email.trim().toLowerCase();

  /* Request validation (auth.validation.ts) already enforces
     these rules; they are repeated here because this is the
     actual write path. */

  if (companyName.length < 2) {
    throw ApiError.badRequest('Company name is required');
  }

  if (ownerName.length < 2) {
    throw ApiError.badRequest('Owner name is required');
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw ApiError.badRequest('Enter a valid email address');
  }

  assertPasswordPolicy(input.password);

  const existing =
    await User.exists({ email });

  if (existing) {
    throw ApiError.conflict(
      'An account with this email already exists',
    );
  }

  if (await companyNameTaken(companyName)) {
    throw ApiError.conflict(
      'A company with this name is already registered. Sign in instead, or use a different name.',
    );
  }

  const passwordHash =
    await hashPassword(input.password);

  const company =
    await Company.create({
      name: companyName,
      state: input.state ?? null,
      city: input.city ?? null,
      slug: await uniqueCompanySlug(companyName),
    });

  let userId: unknown = null;

  try {
    const user =
      await User.create({
        companyId: company._id,
        name: ownerName,
        email,
        passwordHash,
        authProvider: 'LOCAL',
        role: 'OWNER',
        isActive: true,
        lastLoginAt: new Date(),
      });
    userId = user._id;
    await startTrial(company._id);

    // `await` matters: a failure while issuing tokens must reach
    // the rollback below.
    return await issueTokenPair(tokenSubject(user));
  } catch (err) {
    // Don't leave an orphan company/owner behind if any step failed
    // (e.g. a racing duplicate email or a token write error).
    await rollbackSignup(company._id, userId);
    throw err;
  }
}

async function rollbackSignup(companyId: unknown, userId: unknown) {
  await Promise.all([
    userId ? User.deleteOne({ _id: userId }) : Promise.resolve(),
    Subscription.deleteOne({ companyId }),
    Company.deleteOne({ _id: companyId }),
  ]);
}

/* ============================================================
   EMAIL / PASSWORD LOGIN
============================================================ */

const INVALID_LOGIN = 'Invalid email or password';

/**
 * A space typed before or after the password is easy to miss, so say so.
 * It describes only what was typed: same text whether or not the account exists.
 */
export function invalidLoginMessage(password: string): string {
  return hasEdgeSpaces(password)
    ? `${INVALID_LOGIN}. Your password starts or ends with a space — remove it and try again.`
    : INVALID_LOGIN;
}

/**
 * Sign-in from a company's login page (company code entered).
 * Returns the company, or rejects an unknown code.
 */
async function companyForCode(companyCode?: string) {
  if (!companyCode) return null;

  const company = await Company.findOne({
    slug: companyCode.trim().toLowerCase(),
  }).select('_id name branding.displayName');

  if (!company) {
    throw ApiError.badRequest('Company code not found');
  }

  // Same name the login page shows at the top.
  const display = (company as { branding?: { displayName?: string | null } }).branding?.displayName;
  return { _id: company._id, name: display?.trim() || company.name };
}

/**
 * A company login page only signs in that company's people.
 * Checked after the password, so it never reveals whether an
 * e-mail exists to someone who does not know the password.
 */
function assertSameCompany(
  user: { companyId: { toString(): string } },
  company: { _id: { toString(): string }; name: string } | null,
) {
  if (company && user.companyId.toString() !== company._id.toString()) {
    throw ApiError.forbidden(
      `This account is not part of ${company.name}. Check the company code, or tap "Not your company?" to change it.`,
    );
  }
}

export async function login(
  email: string,
  password: string,
  companyCode?: string,
) {
  const company =
    await companyForCode(companyCode);

  const normalizedEmail =
    email.trim().toLowerCase();

  const invalid = invalidLoginMessage(password);

  // passwordHash has select:false in User.model.ts
  const user =
    await User.findOne({
      email: normalizedEmail,
    }).select('+passwordHash');

  // Always run one bcrypt comparison so response time does
  // not reveal whether the e-mail address exists.
  const valid =
    await comparePassword(
      password,
      user?.passwordHash ?? DUMMY_PASSWORD_HASH,
    );

  if (!user || !user.passwordHash) {
    if (user && user.authProvider === 'GOOGLE') {
      throw ApiError.unauthorized(
        'This account uses Google Sign-In. Continue with Google.',
      );
    }
    throw ApiError.unauthorized(invalid);
  }

  if (!valid) {
    throw ApiError.unauthorized(invalid);
  }

  assertSameCompany(user, company);

  if (!user.isActive) {
    throw ApiError.forbidden(
      'Your account has been deactivated',
    );
  }

  assertNotSuspended(await entitlementsFor(user.companyId.toString()));

  user.lastLoginAt = new Date();
  await user.save();

  return issueTokenPair(tokenSubject(user));
}

/* ============================================================
   GOOGLE AUTHENTICATION
============================================================ */

/**
 * Google Login / Register.
 *
 * 1. Verify the Google ID token on the server (signature,
 *    audience, expiry, verified e-mail)
 * 2. Existing user (by googleId, then e-mail) -> login
 * 3. New user -> create company + OWNER
 */
export async function googleAuth(
  credential: string,
  companyCode?: string,
) {
  const codeCompany =
    await companyForCode(companyCode);

  const google =
    await verifyGoogleToken(credential);

  let user =
    await User.findOne({ googleId: google.googleId });

  if (!user) {
    user = await User.findOne({ email: google.email });
  }

  if (user) {
    assertSameCompany(user, codeCompany);

    if (!user.isActive) {
      throw ApiError.forbidden(
        'Your account has been deactivated',
      );
    }

    if (
      user.googleId &&
      user.googleId !== google.googleId
    ) {
      throw ApiError.conflict(
        'This email is already connected to another Google account',
      );
    }

    if (!user.googleId) {
      user.googleId = google.googleId;
    }

    if (google.picture && user.avatar !== google.picture) {
      user.avatar = google.picture;
    }

    assertNotSuspended(await entitlementsFor(user.companyId.toString()));

    user.lastLoginAt = new Date();
    await user.save();

    return issueTokenPair(tokenSubject(user));
  }

  // On a company's login page, Google must not quietly create a
  // brand-new company for someone who is not on that team.
  if (codeCompany) {
    throw ApiError.forbidden(
      `No account for this e-mail in ${codeCompany.name}. Ask your admin to add you.`,
    );
  }

  // Two people can share a name; two companies cannot.
  const baseName = `${google.name}'s Company`;
  let companyName = baseName;
  for (let n = 2; await companyNameTaken(companyName); n += 1) {
    companyName = `${baseName} ${n}`;
  }

  const company =
    await Company.create({
      name: companyName,
      slug: await uniqueCompanySlug(companyName),
    });

  let newUserId: unknown = null;

  try {
    const created =
      await User.create({
        companyId: company._id,
        name: google.name,
        email: google.email,
        googleId: google.googleId,
        authProvider: 'GOOGLE',
        avatar: google.picture,
        role: 'OWNER',
        isActive: true,
        lastLoginAt: new Date(),
      });
    newUserId = created._id;
    await startTrial(company._id);

    return await issueTokenPair(tokenSubject(created));
  } catch (err) {
    await rollbackSignup(company._id, newUserId);
    throw err;
  }
}

/* ============================================================
   REFRESH TOKEN (ROTATION + REUSE DETECTION)
============================================================ */

const INVALID_REFRESH = 'Invalid or expired refresh token';

export async function refresh(
  refreshToken: string,
) {
  let payload;

  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw ApiError.unauthorized(INVALID_REFRESH);
  }

  const stored =
    await RefreshToken.findById(payload.tokenId);

  if (
    !stored ||
    stored.tokenHash !== sha256(refreshToken) ||
    stored.userId.toString() !== payload.userId
  ) {
    throw ApiError.unauthorized(INVALID_REFRESH);
  }

  if (stored.revokedAt) {
    // A rotated token was replayed: assume theft and end every
    // session that descends from the same login.
    await RefreshToken.updateMany(
      { familyId: stored.familyId, revokedAt: null },
      { revokedAt: new Date() },
    );
    logger.warn('Refresh token reuse detected', {
      userId: payload.userId,
    });
    throw ApiError.unauthorized(INVALID_REFRESH);
  }

  if (stored.expiresAt < new Date()) {
    throw ApiError.unauthorized(INVALID_REFRESH);
  }

  const user =
    await User.findById(payload.userId);

  if (!user) {
    throw ApiError.unauthorized('User no longer exists');
  }

  if (!user.isActive) {
    throw ApiError.forbidden(
      'Your account has been deactivated',
    );
  }

  // Atomic revoke: only one concurrent refresh can win.
  const rotated =
    await RefreshToken.updateOne(
      { _id: stored._id, revokedAt: null },
      { revokedAt: new Date() },
    );

  if (rotated.modifiedCount !== 1) {
    throw ApiError.unauthorized(INVALID_REFRESH);
  }

  return issueTokenPair(tokenSubject(user), stored.familyId);
}

/* ============================================================
   LOGOUT
============================================================ */

export async function logout(
  refreshToken: string,
) {
  if (!refreshToken) {
    return;
  }

  try {
    const payload =
      verifyRefreshToken(refreshToken);

    await RefreshToken.updateOne(
      {
        _id: payload.tokenId,
        tokenHash: sha256(refreshToken),
        revokedAt: null,
      },
      {
        revokedAt: new Date(),
      },
    );
  } catch {
    // Logout is intentionally idempotent: invalid/expired
    // tokens need no further action.
  }
}

/**
 * Ends every session of the user (all devices).
 */
export async function logoutAll(userId: string) {
  await RefreshToken.updateMany(
    { userId, revokedAt: null },
    { revokedAt: new Date() },
  );
}

/* ============================================================
   FORGOT / RESET PASSWORD
============================================================ */

/**
 * Always resolves the same way whether or not the e-mail
 * exists, so the endpoint cannot be used to enumerate users.
 *
 * Delivering the reset link requires an e-mail provider, which
 * is not configured in this project. Outside production the
 * link is written to the server log so the flow can be tested;
 * see docs/KNOWN_LIMITATIONS.md.
 */
export async function requestPasswordReset(email: string) {
  const user =
    await User.findOne({
      email: email.trim().toLowerCase(),
      isActive: true,
    });

  if (!user) {
    return;
  }

  // Invalidate earlier unused tokens for this user.
  await PasswordResetToken.updateMany(
    { userId: user._id, usedAt: null },
    { usedAt: new Date() },
  );

  const rawToken =
    randomBytes(32).toString('base64url');

  await PasswordResetToken.create({
    userId: user._id,
    tokenHash: sha256(rawToken),
    expiresAt: new Date(
      Date.now() + PASSWORD_RESET_TTL_MINUTES * 60 * 1000,
    ),
  });

  await audit({
    companyId: user.companyId.toString(),
    actorId: user._id.toString(),
    action: 'auth.password_reset_requested',
    targetType: 'User',
    targetId: user._id.toString(),
  });

  if (!env.isProduction && !env.isTest) {
    logger.info(
      `[dev only] Password reset link: ${env.passwordResetUrl}?token=${rawToken}`,
    );
  }

  return rawToken;
}

export async function resetPassword(
  token: string,
  newPassword: string,
) {
  assertPasswordPolicy(newPassword);

  const record =
    await PasswordResetToken.findOneAndUpdate(
      {
        tokenHash: sha256(token),
        usedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { usedAt: new Date() },
    );

  if (!record) {
    throw ApiError.badRequest('Reset link is invalid or has expired');
  }

  const user =
    await User.findById(record.userId);

  if (!user || !user.isActive) {
    throw ApiError.badRequest('Reset link is invalid or has expired');
  }

  user.passwordHash = await hashPassword(newPassword);
  await user.save();

  // A password reset ends every existing session.
  await logoutAll(user._id.toString());

  await audit({
    companyId: user.companyId.toString(),
    actorId: user._id.toString(),
    action: 'auth.password_reset',
    targetType: 'User',
    targetId: user._id.toString(),
  });
}

/* ============================================================
   CURRENT USER
============================================================ */

export async function getMe(
  userId: string,
) {
  const user =
    await User.findById(userId);

  if (!user) {
    throw ApiError.notFound('User not found');
  }

  if (!user.isActive) {
    throw ApiError.forbidden(
      'Your account has been deactivated',
    );
  }

  const branding =
    await getBrandingForUser({
      userId,
      companyId: user.companyId.toString(),
      role: user.role,
    });

  const access = await entitlementsFor(user.companyId.toString());

  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    /** What this person may use: plan, switches and role together (v1.8). */
    access: {
      modules: modulesForRole(access, user.role),
      plan: access.planName,
      status: access.status,
      endsAt: access.endsAt,
      lapsed: access.lapsed,
    },
    avatar: user.avatar ?? null,
    phone: user.phone ?? '',
    jobTitle: user.jobTitle ?? '',
    lastLoginAt: user.lastLoginAt ?? null,
    companyId: user.companyId.toString(),
    createdAt: user.createdAt,

    company: {
      id: branding.company.id,
      name: branding.company.name,
      slug: branding.company.slug,
    },

    branding,

    preferences: {
      themePreset: user.preferences?.themePreset ?? null,
      colorMode: user.preferences?.colorMode ?? null,
    },

    authProvider: user.authProvider,
  };
}

/* ============================================================
   MY ACCOUNT
   A user edits only their own details. Role, company and
   active state are never accepted here (users module, by
   Owner/Admin only).
============================================================ */

export async function updateMe(
  userId: string,
  input: { name?: string; phone?: string; jobTitle?: string; email?: string; currentPassword?: string },
) {
  const user = await User.findById(userId).select('+passwordHash');

  if (!user || !user.isActive) {
    throw ApiError.notFound('User not found');
  }

  if (input.email !== undefined && input.email !== user.email) {
    // The e-mail is the sign-in name: changing it needs the password.
    if (user.authProvider === 'GOOGLE' || !user.passwordHash) {
      throw ApiError.badRequest('This account signs in with Google; its e-mail cannot be changed here');
    }
    if (!input.currentPassword || !(await comparePassword(input.currentPassword, user.passwordHash))) {
      throw ApiError.forbidden('Enter your current password to change the e-mail');
    }
    if (await User.exists({ email: input.email, _id: { $ne: user._id } })) {
      throw ApiError.conflict('Email already registered');
    }
    user.email = input.email;
  }

  if (input.name !== undefined) user.name = input.name;
  if (input.phone !== undefined) user.phone = input.phone;
  if (input.jobTitle !== undefined) user.jobTitle = input.jobTitle;

  await user.save();

  await audit({
    companyId: user.companyId.toString(),
    actorId: userId,
    action: 'auth.profile_updated',
    targetType: 'User',
    targetId: userId,
  });

  return getMe(userId);
}

/**
 * Change password while signed in. Every other session ends;
 * this device gets a fresh token pair so it stays signed in.
 */
export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
) {
  assertPasswordPolicy(newPassword);

  const user = await User.findById(userId).select('+passwordHash');

  if (!user || !user.isActive) {
    throw ApiError.notFound('User not found');
  }

  if (user.authProvider === 'GOOGLE' || !user.passwordHash) {
    throw ApiError.badRequest('This account signs in with Google and has no password');
  }

  if (!(await comparePassword(currentPassword, user.passwordHash))) {
    throw ApiError.forbidden('Current password is incorrect');
  }

  if (await comparePassword(newPassword, user.passwordHash)) {
    throw ApiError.badRequest('New password must be different from the current one');
  }

  user.passwordHash = await hashPassword(newPassword);
  await user.save();

  await logoutAll(userId);

  await audit({
    companyId: user.companyId.toString(),
    actorId: userId,
    action: 'auth.password_changed',
    targetType: 'User',
    targetId: userId,
  });

  return issueTokenPair(tokenSubject(user));
}
