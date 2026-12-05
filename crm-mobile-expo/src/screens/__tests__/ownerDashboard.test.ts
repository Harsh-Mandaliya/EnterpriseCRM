import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));

import { greeting, lastMonths } from '@/screens/dashboard/DashboardScreen';

describe('owner dashboard', () => {
  it('fills the last six months oldest first, across a year change, with 0 for empty months', () => {
    const rows = [
      { year: 2026, month: 10, revenue: 1000, invoiceCount: 1 },
      { year: 2026, month: 12, revenue: 3000, invoiceCount: 2 },
      { year: 2025, month: 1, revenue: 999, invoiceCount: 1 }, // too old
    ];
    expect(lastMonths(rows, 6, new Date(2026, 11, 5))).toEqual([
      { label: 'Jul', value: 0 },
      { label: 'Aug', value: 0 },
      { label: 'Sep', value: 0 },
      { label: 'Oct', value: 1000 },
      { label: 'Nov', value: 0 },
      { label: 'Dec', value: 3000 },
    ]);
    expect(lastMonths([], 3, new Date(2027, 0, 15)).map(m => m.label)).toEqual(['Nov', 'Dec', 'Jan']);
  });

  it('greets by the time of day', () => {
    expect(greeting(new Date(2026, 0, 1, 9))).toBe('Good morning');
    expect(greeting(new Date(2026, 0, 1, 14))).toBe('Good afternoon');
    expect(greeting(new Date(2026, 0, 1, 20))).toBe('Good evening');
  });
});

import { wonByCustomer } from '@/screens/dashboard/SalesDashboardScreen';

describe('sales dashboard', () => {
  it('ranks customers by the value of won deals only', () => {
    const deals = [
      { stage: 'WON', amount: 100, customer: { id: 'a', name: 'A' } },
      { stage: 'WON', amount: 300, customer: { id: 'b', name: 'B' } },
      { stage: 'WON', amount: 250, customer: { id: 'a', name: 'A' } },
      { stage: 'PROPOSAL', amount: 9999, customer: { id: 'c', name: 'C' } },
      { stage: 'WON', amount: 50, customer: null },
    ];
    expect(wonByCustomer(deals)).toEqual([
      { id: 'a', name: 'A', value: 350 },
      { id: 'b', name: 'B', value: 300 },
    ]);
  });
});
