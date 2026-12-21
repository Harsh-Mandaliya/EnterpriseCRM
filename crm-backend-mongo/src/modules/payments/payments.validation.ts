import { z } from 'zod';

import { dateField, MAX_MONEY } from '@/utils/fields';
import { objectId } from '@/utils/objectId';

export const createPaymentSchema = z.object({
  body: z.object({
    invoiceId: objectId,
    amount: z.number().min(0.01, 'Must be more than 0').max(MAX_MONEY, 'Amount is too large'),
    method: z.enum(['CASH', 'CARD', 'BANK_TRANSFER', 'UPI', 'OTHER']).optional(),
    reference: z.string().trim().max(200).optional(),
    paidAt: dateField.optional(),
  }),
});
