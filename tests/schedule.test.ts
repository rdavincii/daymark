import { describe, expect, it } from 'vitest';
import { buildIcs, parseSchedule } from '@/lib/workout/schedule';

describe('workout schedule', () => {
  it('falls back to plan-sized default days and cleans bad input', () => {
    expect(parseSchedule(undefined, 3)).toMatchObject({ weekdays: [1, 3, 5], time: '18:00', remind: 10, saved: false });
    expect(parseSchedule({ weekdays: [5, 1, 1, 9, 'x'], time: '25:99', remind: 7 }, 3)).toMatchObject({ weekdays: [1, 5], time: '18:00', remind: 10, saved: true });
  });

  it('builds a weekly recurring event that starts on a training weekday, with an alert', () => {
    // 2026-11-23 is a Monday; first training day on/after Tuesday 24th for Wed/Fri is Wed 25th.
    const ics = buildIcs({ weekdays: [3, 5], time: '07:30', remind: 30 }, { today: '2026-11-24', title: 'Workout; (Daymark)' });
    expect(ics).toContain('DTSTART:20261125T073000');
    expect(ics).toContain('DTEND:20261125T083000');
    expect(ics).toContain('RRULE:FREQ=WEEKLY;BYDAY=WE,FR');
    expect(ics).toContain('TRIGGER:-PT30M');
    expect(ics).toContain('SUMMARY:Workout\\; (Daymark)');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
});
