import { describe, it, expect } from 'vitest';
import {
  addDays, addMonths, diffDays, endOfMonth, endOfWeek, isLocalDate, rangeDays, startOfWeek,
  todayIn, weekdayOf, formatDate, formatTime, relativeDay, minutesNowIn, greetingFor,
} from '@/lib/dates';
import { uuid5, stableId, DAYMARK_NS, uuid } from '@/lib/uuid';

describe('calendar date arithmetic', () => {
  it('validates real dates only', () => {
    expect(isLocalDate('2026-10-22')).toBe(true);
    expect(isLocalDate('2026-02-30')).toBe(false);
    expect(isLocalDate('2024-02-29')).toBe(true);
    expect(isLocalDate('2025-02-29')).toBe(false);
    expect(isLocalDate('22/10/2026')).toBe(false);
  });
  it('adds days across month, year and leap boundaries', () => {
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(diffDays('2026-10-22', '2026-10-01')).toBe(21);
  });
  it('is not affected by daylight-saving changes', () => {
    // US spring-forward 2026-03-08 and fall-back 2026-11-01
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(addDays('2026-10-31', 2)).toBe('2026-11-02');
    expect(rangeDays('2026-10-30', '2026-11-02')).toHaveLength(4);
  });
  it('knows the weekday', () => {
    expect(weekdayOf('2026-10-22')).toBe(4); // Thursday
    expect(weekdayOf('1970-01-01')).toBe(4);
    expect(weekdayOf('2024-02-29')).toBe(4);
    expect(weekdayOf('2026-10-25')).toBe(0); // Sunday
  });
  it('computes week boundaries for any week start', () => {
    expect(startOfWeek('2026-10-22', 1)).toBe('2026-10-19');
    expect(startOfWeek('2026-10-22', 0)).toBe('2026-10-18');
    expect(startOfWeek('2026-10-22', 6)).toBe('2026-10-17');
    expect(startOfWeek('2026-10-19', 1)).toBe('2026-10-19');
    expect(endOfWeek('2026-10-22', 1)).toBe('2026-10-25');
  });
  it('clamps month arithmetic', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
    expect(addMonths('2026-03-15', -4)).toBe('2025-11-15');
    expect(endOfMonth('2026-02-10')).toBe('2026-02-28');
  });
});

describe('time zones', () => {
  // 2026-10-22 18:30 UTC
  const now = new Date('2026-10-22T18:30:00Z');
  it('gives the right calendar date per zone for the same instant', () => {
    expect(todayIn('UTC', now)).toBe('2026-10-22');
    expect(todayIn('Asia/Kuala_Lumpur', now)).toBe('2026-10-23'); // UTC+8 -> already tomorrow
    expect(todayIn('America/Los_Angeles', now)).toBe('2026-10-22');
    expect(todayIn('Pacific/Kiritimati', now)).toBe('2026-10-23'); // UTC+14
    expect(todayIn('Pacific/Pago_Pago', new Date('2026-10-22T05:00:00Z'))).toBe('2026-10-21'); // UTC-11
  });
  it('handles a DST transition day', () => {
    expect(todayIn('America/New_York', new Date('2026-11-01T05:30:00Z'))).toBe('2026-11-01');
    expect(todayIn('America/New_York', new Date('2026-11-02T04:59:00Z'))).toBe('2026-11-01');
    expect(todayIn('America/New_York', new Date('2026-11-02T05:00:00Z'))).toBe('2026-11-02');
  });
  it('falls back to UTC for an invalid zone instead of throwing', () => {
    expect(todayIn('Not/AZone', now)).toBe('2026-10-22');
  });
  it('reports local minutes and greeting', () => {
    expect(minutesNowIn('Asia/Kuala_Lumpur', now)).toBe(2 * 60 + 30);
    expect(greetingFor(8 * 60)).toBe('Good morning');
    expect(greetingFor(14 * 60)).toBe('Good afternoon');
    expect(greetingFor(19 * 60)).toBe('Good evening');
  });
  it('a stored date does not move when the viewer changes zone', () => {
    // The entry was written for 22 Oct. Formatting it uses the string only, never a Date/zone.
    expect(formatDate('2026-10-22')).toBe('Thu, 22 Oct');
    expect(formatDate('2026-10-22', 'mdy')).toBe('Thu, Oct 22');
    expect(formatDate('2026-10-22', 'ymd')).toBe('2026-10-22');
  });
});

describe('formatting', () => {
  it('formats times', () => {
    expect(formatTime('09:05', '24h')).toBe('09:05');
    expect(formatTime('00:30', '12h')).toBe('12:30 AM');
    expect(formatTime('13:00', '12h')).toBe('1:00 PM');
    expect(formatTime('12:00', '12h')).toBe('12:00 PM');
  });
  it('relative day labels', () => {
    expect(relativeDay('2026-10-22', '2026-10-22')).toBe('Today');
    expect(relativeDay('2026-10-23', '2026-10-22')).toBe('Tomorrow');
    expect(relativeDay('2026-10-21', '2026-10-22')).toBe('Yesterday');
    expect(relativeDay('2026-10-29', '2026-10-22')).toBe('Thu, 29 Oct');
    expect(relativeDay('2027-01-05', '2026-10-22')).toBe('Tue, 5 Jan 2027');
  });
});

describe('ids', () => {
  it('uuid5 matches the RFC 4122 test vector', () => {
    const DNS = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
    expect(uuid5('python.org', DNS)).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
    expect(uuid5('www.example.com', DNS)).toBe('2ed6657d-e927-568b-95e1-2665a8aea6a2');
  });
  it('stableId is deterministic and scoped to the user', () => {
    const a = stableId('user-a', 'habit-1', '2026-10-22');
    expect(a).toBe(stableId('user-a', 'habit-1', '2026-10-22'));
    expect(a).not.toBe(stableId('user-b', 'habit-1', '2026-10-22'));
    expect(a).not.toBe(stableId('user-a', 'habit-1', '2026-10-23'));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(DAYMARK_NS).toMatch(/^[0-9a-f-]{36}$/);
  });
  it('random uuids are valid v4 and unique', () => {
    const ids = new Set(Array.from({ length: 200 }, () => uuid()));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
