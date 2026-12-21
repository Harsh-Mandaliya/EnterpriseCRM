import { z } from 'zod';

import { cityField, companyNameField, stateField } from '@/modules/company/company.fields';
import { newPasswordSchema } from '@/utils/password';

/* ============================================================
   REGISTER COMPANY
============================================================ */

export const registerSchema = z.object({
  body: z.object({
    companyName: companyNameField,

    // Where the company is. Optional: older app versions don't send it.
    state: stateField.optional(),
    city: cityField.optional(),

    ownerName: z
      .string()
      .trim()
      .min(2, 'Name is too short')
      .max(100, 'Name is too long')
      .regex(/\p{L}/u, 'Name must contain letters'),

    email: z
      .string()
      .trim()
      .email('Enter a valid email'),

    password: newPasswordSchema,
  }),
});


/* ============================================================
   EMAIL / PASSWORD LOGIN
============================================================ */

/** Optional company code from the login page (same rule as /company/public/:slug). */
const companyCodeField = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]{3,40}$/, 'Invalid company code')
  .optional()
  .or(z.literal('').transform(() => undefined));

export const loginSchema = z.object({
  body: z.object({
    email: z
      .string()
      .trim()
      .email('Enter a valid email'),

    password: z
      .string()
      .min(
        1,
        'Password is required',
      )
      .max(
        128,
        'Password is too long. Remove any extra spaces and try again',
      ),

    companyCode: companyCodeField,
  }),
});


/* ============================================================
   GOOGLE LOGIN / REGISTER
============================================================ */

/**
 * The mobile application sends the Google
 * ID token to the backend.
 *
 * Example:
 *
 * POST /auth/google
 *
 * {
 *   "credential": "eyJhbGciOiJSUzI1NiIs..."
 * }
 */

export const googleAuthSchema = z.object({
  body: z.object({
    credential: z
      .string()
      .trim()
      .min(
        1,
        'Google credential is required',
      ),

    companyCode: companyCodeField,
  }),
});


/* ============================================================
   REFRESH TOKEN
============================================================ */

export const refreshSchema = z.object({
  body: z.object({
    refreshToken: z
      .string()
      .min(
        1,
        'refreshToken is required',
      ),
  }),
});


/* ============================================================
   LOGOUT
============================================================ */

export const logoutSchema =
  refreshSchema;


/* ============================================================
   FORGOT / RESET PASSWORD
============================================================ */

export const forgotPasswordSchema = z.object({
  body: z.object({
    email: z
      .string()
      .trim()
      .email('Enter a valid email'),
  }),
});

export const resetPasswordSchema = z.object({
  body: z.object({
    token: z
      .string()
      .trim()
      .min(20, 'Reset token is invalid')
      .max(200),

    password: newPasswordSchema,
  }),
});

/* ============================================================
   MY ACCOUNT
============================================================ */

export const updateMeSchema = z.object({
  body: z
    .object({
      name: z.string().trim().min(2, 'Name is too short').max(80).optional(),
      phone: z.string().trim().regex(/^[0-9+() -]{7,20}$/, 'Enter a valid phone number').or(z.literal('')).optional(),
      jobTitle: z.string().trim().max(60).optional(),
      email: z.string().trim().toLowerCase().email('Enter a valid email').optional(),
      // Required only when the sign-in e-mail changes.
      currentPassword: z.string().max(128).optional(),
    })
    .strict(),
});

export const changePasswordSchema = z.object({
  body: z
    .object({
      currentPassword: z.string().min(1, 'Current password is required').max(128),
      newPassword: newPasswordSchema,
    })
    .strict(),
});
