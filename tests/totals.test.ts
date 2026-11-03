import { describe, expect, it } from 'vitest';
import { habitTotals } from '@/lib/totals';

describe('habitTotals', () => {
  const today = '2026-11-03'; // Tuesday
  it('buckets by week (Monday start) and keeps the current week last', () => {
    const b = habitTotals(['2026-11-02', '2026-11-03', '2026-10-30', '2026-10-26'], 'week', today, 1, 4);
    expect(b.map(x => x.start)).toEqual(['2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02']);
    expect(b.map(x => x.count)).toEqual([0, 0, 2, 2]);
  });
  it('buckets by month across a year boundary', () => {
    const b = habitTotals(['2026-11-01', '2026-10-31', '2026-01-05'], 'month', today, 1, 12);
    expect(b[0]!.start).toBe('2025-12-01');
    expect(b.at(-1)!.count).toBe(1);
    expect(b.find(x => x.start === '2026-01-01')!.count).toBe(1);
    expect(b.reduce((s, x) => s + x.count, 0)).toBe(3);
  });
  it('ignores future and out-of-range dates', () => {
    expect(habitTotals(['2026-11-10', '2020-01-01'], 'week', today, 1, 4).reduce((s, x) => s + x.count, 0)).toBe(0);
  });
});
