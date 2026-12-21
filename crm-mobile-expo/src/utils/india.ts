/** States and union territories. Mirrors crm-backend-mongo/src/utils/india.ts. */
export const INDIA_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana',
  'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi',
  'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
] as const;

export const STATE_ITEMS = INDIA_STATES.map(state => ({ id: state, title: state }));

/** Same rule as the backend's cityField. */
export function cityRule(value: unknown): string | undefined {
  const city = String(value ?? '').trim();
  if (!city) return 'City is required';
  if (city.length < 2) return 'City needs at least 2 characters';
  return /^[\p{L}\p{M} .'()-]+$/u.test(city) ? undefined : 'City can only contain letters';
}

/** "Surat, Gujarat", or null when the company has not said where it is. */
export const placeOf = (c: { state: string | null; city: string | null }) => [c.city, c.state].filter(Boolean).join(', ') || null;
