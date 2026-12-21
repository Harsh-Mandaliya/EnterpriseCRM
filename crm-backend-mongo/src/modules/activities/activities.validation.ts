import { z } from 'zod';

import { line, longText } from '@/utils/fields';

import { objectId } from '@/utils/objectId';

/* ============================================================
   ACTIVITY TYPE
   ============================================================ */

const activityType = z.enum([
  'CALL',
  'EMAIL',
  'MEETING',
  'TASK',
  'NOTE',
]);

/* ============================================================
   CREATE ACTIVITY
   ============================================================ */

export const createActivitySchema = z.object({
  body: z.object({
    type: activityType.default('NOTE'),

    summary: line(500),

    notes: longText
      .optional(),

    customerId:
      objectId.optional(),

    leadId:
      objectId.optional(),

    opportunityId:
      objectId.optional(),

    // null = a general team task anyone in the company can pick up
    assignedToId:
      objectId.nullable().optional(),

    dueAt:
      z
        .string()
        .datetime()
        .optional(),
  }),
});

/* ============================================================
   UPDATE ACTIVITY
   ------------------------------------------------------------
   IMPORTANT:
   These fields are intentionally NOT accepted here:
   
   ❌ status
   ❌ completedAt
   ❌ completedById

   Completion must happen through:

       PATCH /activities/:id/complete

   The backend then determines:
       status
       completedAt
       completedById
   ============================================================ */

export const updateActivitySchema = z.object({
  body: z.object({
    type:
      activityType.optional(),

    summary: line(500)
        .optional(),

    notes: longText
        .optional(),

    dueAt:
      z
        .string()
        .datetime()
        .nullable()
        .optional(),

    customerId:
      objectId
        .nullable()
        .optional(),

    leadId:
      objectId
        .nullable()
        .optional(),

    opportunityId:
      objectId
        .nullable()
        .optional(),

    assignedToId:
      objectId
        .nullable()
        .optional(),
  }),
});
/** PATCH /activities/:id/assign — a person, or null for a general team task. */
export const assignActivitySchema = z.object({
  body: z
    .object({
      assignedToId: objectId.nullable(),
    })
    .strict(),
});
