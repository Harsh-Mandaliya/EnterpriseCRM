import { z } from 'zod';
import { objectId } from '@/utils/objectId';

const when = z.string().refine(v => !Number.isNaN(Date.parse(v)), 'Enter a valid date and time');
const endsAfterStart = (b: { startAt?: string; endAt?: string }) => !b.startAt || !b.endAt || Date.parse(b.endAt) > Date.parse(b.startAt);
const endMessage = { message: 'The end time must be after the start time', path: ['endAt'] };

export const createEventSchema = z.object({
  body: z.object({
    title: z.string().trim().min(1),
    type: z.enum(['MEETING', 'CALL', 'FOLLOW_UP', 'DEADLINE', 'OTHER']).optional(),
    startAt: when,
    endAt: when,
    location: z.string().trim().optional(),
    notes: z.string().trim().optional(),
    customerId: objectId.optional(),
    leadId: objectId.optional(),
    opportunityId: objectId.optional(),
    attendeeIds: z.array(objectId).optional(),
  }).refine(endsAfterStart, endMessage),
});

export const updateEventSchema = z.object({
  body: z.object({
    title: z.string().trim().min(1).optional(),
    type: z.enum(['MEETING', 'CALL', 'FOLLOW_UP', 'DEADLINE', 'OTHER']).optional(),
    startAt: when.optional(),
    endAt: when.optional(),
    location: z.string().trim().optional(),
    notes: z.string().trim().optional(),
  }).refine(endsAfterStart, endMessage),
});
