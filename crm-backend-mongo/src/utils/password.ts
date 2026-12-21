import { z } from 'zod';

import { ApiError } from '@/utils/apiError';

/**
 * bcrypt only reads the first 72 bytes. A longer password would
 * match anything that shares those bytes, so it is never accepted.
 */
export const MAX_PASSWORD_BYTES = 72;

export const passwordTooLong = (password: string) =>
  Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES;

/** true when a space, tab or line break sits before or after the password. */
export const hasEdgeSpaces = (password: string) => password !== password.trim();

/** The one rule for every NEW password (register, reset, change, add user). */
const RULES: { ok: (p: string) => boolean; message: string }[] = [
  { ok: p => !hasEdgeSpaces(p), message: 'Password cannot start or end with a space' },
  { ok: p => p.length >= 8, message: 'Password must contain at least 8 characters' },
  { ok: p => !passwordTooLong(p), message: `Password must be at most ${MAX_PASSWORD_BYTES} characters` },
  { ok: p => /[A-Z]/.test(p), message: 'Password must contain at least one uppercase letter' },
  { ok: p => /[0-9]/.test(p), message: 'Password must contain at least one number' },
];

export const passwordProblem = (password: string) =>
  RULES.find(rule => !rule.ok(password))?.message;

export const newPasswordSchema = z.string().superRefine((value, ctx) => {
  const message = passwordProblem(value);
  if (message) ctx.addIssue({ code: z.ZodIssueCode.custom, message });
});

export function assertPasswordPolicy(password: string) {
  const message = passwordProblem(password);
  if (message) throw ApiError.badRequest(message);
}
