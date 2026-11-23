import { addDays, minutesToTime, parts, timeToMinutes, weekdayOf, type LocalDate } from '@/lib/dates';

const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const DEFAULTS: Record<number, number[]> = { 1: [1], 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5], 6: [1, 2, 3, 4, 5, 6], 7: [0, 1, 2, 3, 4, 5, 6] };

export interface Schedule { weekdays: number[]; time: string; remind: number }
export const REMIND_CHOICES = [0, 10, 30, 60] as const;

/** Weekdays 0=Sunday..6, unique and sorted; anything else is dropped. */
const cleanDays = (v: unknown): number[] =>
  Array.isArray(v) ? [...new Set(v.filter((n): n is number => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b) : [];

/** Read the saved schedule defensively (profile JSON is only size-checked); fall back to sensible days for the plan. */
export function parseSchedule(raw: unknown, planDays: number): Schedule & { saved: boolean } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const days = cleanDays(r.weekdays);
  const time = typeof r.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) ? r.time : '18:00';
  const remind = REMIND_CHOICES.includes(r.remind as 0) ? (r.remind as number) : 10;
  return { weekdays: days.length ? days : DEFAULTS[planDays] ?? [1, 3, 5], time, remind, saved: days.length > 0 };
}

/** The training weekday today, if today is one, else null. Used to show what is due. */
export const isTrainingDay = (s: Schedule, today: LocalDate) => s.weekdays.includes(weekdayOf(today));

const esc = (t: string) => t.replace(/[\;,]/g, m => `\\${m}`).replace(/\n/g, '\\n');
const stamp = (d: LocalDate, t: string) => { const { y, m, d: dd } = parts(d); const [h, mi] = t.split(':'); return `${y}${String(m).padStart(2, '0')}${String(dd).padStart(2, '0')}T${h}${mi}00`; };
/** ICS lines must be folded at 75 octets; titles here are short, but fold anyway so strict parsers accept it. */
const fold = (l: string) => (l.length <= 73 ? l : l.match(/.{1,72}/g)!.join('\r\n '));

/**
 * One weekly-recurring calendar event with an alert. Times are "floating" (no time zone), so the event
 * happens at that wall-clock time wherever the phone is. iPhone Calendar mirrors events and alerts to Apple Watch.
 */
export function buildIcs(s: Schedule, opts: { today: LocalDate; title: string; description?: string; minutes?: number }): string {
  const days = s.weekdays.length ? s.weekdays : [1];
  // DTSTART must itself fall on a BYDAY weekday, so start from the first one on or after today.
  let start = opts.today;
  while (!days.includes(weekdayOf(start))) start = addDays(start, 1);
  const end = minutesToTime(Math.min(23 * 60 + 59, timeToMinutes(s.time) + (opts.minutes ?? 60)));
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Daymark//Workout//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:daymark-workout-${days.join('')}-${s.time.replace(':', '')}@daymark`,
    `DTSTAMP:${stamp(opts.today, '00:00')}Z`,
    `DTSTART:${stamp(start, s.time)}`, `DTEND:${stamp(start, end)}`,
    `RRULE:FREQ=WEEKLY;BYDAY=${days.map(d => BYDAY[d]).join(',')}`,
    `SUMMARY:${esc(opts.title)}`,
    ...(opts.description ? [`DESCRIPTION:${esc(opts.description)}`] : []),
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(opts.title)}`, `TRIGGER:-PT${s.remind}M`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}
