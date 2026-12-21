import { z } from 'zod';

import { dateField, lineItems, longText } from '@/utils/fields';
import { objectId } from '@/utils/objectId';

const invoiceLines = lineItems({ productId: objectId.optional() });

export const createInvoiceSchema = z.object({
  body: z.object({
    customerId: objectId,
    lineItems: invoiceLines,
    taxRate: z.number().min(0).max(100).optional(),
    dueDate: dateField,
    notes: longText.optional(),
  }),
});

export const updateInvoiceSchema = z.object({
  body: z.object({
    customerId: objectId.optional(),
    lineItems: invoiceLines.optional(),
    taxRate: z.number().min(0).max(100).optional(),
    dueDate: dateField.optional(),
    notes: longText.optional(),
  }),
});

export const updateInvoiceStatusSchema = z.object({
  body: z.object({
    status: z.enum(['DRAFT', 'PENDING', 'PAID', 'OVERDUE', 'CANCELLED']),
  }),
});
