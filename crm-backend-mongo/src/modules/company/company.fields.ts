import { z } from 'zod';

import { INDIA_STATES } from '@/utils/india';

/** Company fields shared by registration and the company profile. */
export const companyNameField = z
  .string()
  .trim()
  .min(2, 'Company name is too short')
  .max(120, 'Company name is too long')
  .regex(/\p{L}/u, 'Company name must contain letters')
  .transform(name => name.replace(/\s+/g, ' '));

export const stateField = z.enum(INDIA_STATES, { errorMap: () => ({ message: 'Choose a state from the list' }) });

export const cityField = z
  .string()
  .trim()
  .min(2, 'City is too short')
  .max(80, 'City is too long')
  .regex(/^[\p{L}\p{M} .'()-]+$/u, 'City can only contain letters')
  .transform(city => city.replace(/\s+/g, ' '));
