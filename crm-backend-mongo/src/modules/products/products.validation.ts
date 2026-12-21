import { z } from 'zod';

import { line, longText, money } from '@/utils/fields';

export const createProductSchema = z.object({
  body: z.object({
    name: line(),
    sku: z.string().trim().max(60).optional(),
    category: z.string().trim().max(80).optional(),
    description: longText.optional(),
    price: money,
    stockQty: z.number().min(0, 'Cannot be negative').max(1e9, 'Quantity is too large').optional(),
  }),
});

export const updateProductSchema = z.object({
  body: z.object({
    name: line().optional(),
    sku: z.string().trim().max(60).optional(),
    category: z.string().trim().max(80).optional(),
    description: longText.optional(),
    price: money.optional(),
    stockQty: z.number().min(0, 'Cannot be negative').max(1e9, 'Quantity is too large').optional(),
    isActive: z.boolean().optional(),
  }),
});
