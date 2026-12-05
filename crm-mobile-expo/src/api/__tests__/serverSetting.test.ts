import { describe, expect, it } from '@jest/globals';

import { normalizeServer } from '@/api/client';

describe('server address typed on the login screen', () => {
  it('accepts the ways people type it', () => {
    expect(normalizeServer('10.25.224.126:4000')).toBe('http://10.25.224.126:4000');
    expect(normalizeServer(' http://10.25.224.126:4000/ ')).toBe('http://10.25.224.126:4000');
    expect(normalizeServer('http://10.25.224.126:4000/api/v1')).toBe('http://10.25.224.126:4000');
    expect(normalizeServer('https://crm.example.com/api/v1/')).toBe('https://crm.example.com');
  });
});
