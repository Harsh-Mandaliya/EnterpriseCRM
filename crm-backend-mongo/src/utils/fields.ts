import { z } from 'zod';

/** Form fields with one rule wherever they appear. */

export const MAX_MONEY = 1e12;

export const money = z.number().min(0, 'Cannot be negative').max(MAX_MONEY, 'Amount is too large');

/** One required line of text: a name, title or summary. */
export const line = (max = 200) => z.string().trim().min(1, 'Cannot be empty').max(max, `At most ${max} characters`);

export const longText = z.string().trim().max(2000, 'At most 2000 characters');

export const phoneField = z
  .string()
  .trim()
  .max(30, 'Phone number is too long')
  .regex(/^[0-9+()\s./-]+$/, 'Enter a valid phone number')
  .refine(v => /^\d{7,15}$/.test(v.replace(/\D/g, '')), 'Enter a valid phone number');

export const gstinField = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, 'Enter a valid 15-character GSTIN');

export const dateField = z.string().refine(v => !Number.isNaN(Date.parse(v)), 'Enter a valid date');

/** Lines of an invoice or quotation. */
export const lineItems = <T extends z.ZodRawShape>(extra: T) =>
  z
    .array(z.object({ ...extra, description: line(500), quantity: z.number().min(0.01, 'Must be more than 0').max(1e7, 'Quantity is too large'), unitPrice: money }))
    .min(1, 'Add at least one line item')
    .max(200, 'At most 200 line items')
    .refine(
      items => (items as { quantity: number; unitPrice: number }[]).reduce((sum, i) => sum + i.quantity * i.unitPrice, 0) <= MAX_MONEY,
      'The total is too large',
    );
