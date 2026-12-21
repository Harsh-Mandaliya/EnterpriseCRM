import { z } from 'zod';

import { line, longText } from '@/utils/fields';
import { objectId } from '@/utils/objectId';

const when = z.string().refine(v => !Number.isNaN(Date.parse(v)), 'Enter a valid date and time');
const endsAfterStart = (b: { startAt?: string; endAt?: string }) => !b.startAt || !b.endAt || Date.parse(b.endAt) > Date.parse(b.startAt);
const endMessage = { message: 'The end time must be after the start time', path: ['endAt'] };

export const createEventSchema = z.object({
  body: z.object({
    title: line(),
    type: z.enum(['MEETING', 'CALL', 'FOLLOW_UP', 'DEADLINE', 'OTHER']).optional(),
    startAt: when,
    endAt: when,
    location: z.string().trim().max(300).optional(),
    notes: longText.optional(),
    customerId: objectId.optional(),
    leadId: objectId.optional(),
    opportunityId: objectId.optional(),
    attendeeIds: z.array(objectId).optional(),
  }).refine(endsAfterStart, endMessage),
});

export const updateEventSchema = z.object({
  body: z.object({
    title: line().optional(),
    type: z.enum(['MEETING', 'CALL', 'FOLLOW_UP', 'DEADLINE', 'OTHER']).optional(),
    startAt: when.optional(),
    endAt: when.optional(),
    location: z.string().trim().max(300).optional(),
    notes: longText.optional(),
  }).refine(endsAfterStart, endMessage),
});
