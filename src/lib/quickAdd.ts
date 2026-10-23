/**
 * Quick-add parser: turns "Submit report tomorrow at 10 am" into
 *   { title: 'Submit report', date: <tomorrow>, startTime: '10:00' }.
 *
 * Fully local and rule-based (no AI service, no network), so the result is predictable.
 * When something could mean two different things, the parser does NOT guess: it leaves
 * that field empty and returns a `clarification` with the possible answers for the UI
 * to ask about.
 *
 * Understood:
 *   dates   today, tonight, tomorrow (tmr/tmrw), day after tomorrow, in N days/weeks/months,
 *           next week, monday..sunday (+ "this"/"next"), "25 oct", "oct 25th", "25 oct 2027",
 *           2026-10-25, 25/10 and 25/10/2026
 *   times   at 10am, 10:30 pm, at 14:00, at 10 (asks am/pm), noon, midnight
 *   extras  #category   !high !med !low   or   ! !! !!!
 */
import {
  addDays, addMonths, daysInMonth, isLocalDate, makeDate, minutesToTime, parts, startOfWeek, weekdayOf,
  weekdayName, formatDate, formatTime, type DateFormatPref, type LocalDate, type Weekday,
} from './dates';

export interface ClarifyOption { label: string; date?: LocalDate; time?: string }
export interface Clarification { field: 'date' | 'time'; question: string; options: ClarifyOption[] }

export interface ParsedQuickAdd {
  title: string;
  date: LocalDate | null;
  startTime: string | null;
  priority: 0 | 1 | 2 | 3;
  category: string | null;
  clarifications: Clarification[];
}

const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const MONTH_IDX: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const monthNum = (s: string) => MONTH_IDX[s.slice(0, 3).toLowerCase()]!;

const FULL_DAYS: Record<string, Weekday> = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
const ABBR_DAYS: Record<string, Weekday> = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };

/** Remove the first match of `re` from `s`, returning it and the remaining text. */
function take(s: string, re: RegExp): { m: RegExpExecArray | null; rest: string } {
  const m = re.exec(s);
  if (!m) return { m: null, rest: s };
  return { m, rest: s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length) };
}

function nextWeekday(from: LocalDate, wd: Weekday, includeToday: boolean): LocalDate {
  const diff = (wd - weekdayOf(from) + 7) % 7;
  return addDays(from, diff === 0 && !includeToday ? 7 : diff);
}

export function parseQuickAdd(input: string, today: LocalDate, dateFormat: DateFormatPref = 'auto'): ParsedQuickAdd {
  let s = ' ' + input.replace(/\s+/g, ' ').trim() + ' ';
  const out: ParsedQuickAdd = { title: '', date: null, startTime: null, priority: 0, category: null, clarifications: [] };

  // ---- #category -----------------------------------------------------------
  {
    const { m, rest } = take(s, /\s#([\p{L}\p{N}_-]{1,30})(?=\s)/u);
    if (m) { out.category = m[1]!; s = rest; }
  }

  // ---- priority: !high !med !low, or ! !! !!! ------------------------------
  {
    const w = take(s, /\s!(high|med(?:ium)?|low)(?=\s)/i);
    if (w.m) {
      const k = w.m[1]!.toLowerCase();
      out.priority = k === 'high' ? 3 : k.startsWith('med') ? 2 : 1;
      s = w.rest;
    } else {
      const b = take(s, /\s(!{1,3})(?=\s)/);
      if (b.m) { out.priority = b.m[1]!.length as 1 | 2 | 3; s = b.rest; }
    }
  }

  // ---- time ----------------------------------------------------------------
  const timeOptions = (h12: number, min: number): ClarifyOption[] => {
    const am = (h12 % 12) * 60 + min, pm = ((h12 % 12) + 12) * 60 + min;
    return [{ label: formatTime(minutesToTime(am), '12h'), time: minutesToTime(am) }, { label: formatTime(minutesToTime(pm), '12h'), time: minutesToTime(pm) }];
  };
  {
    let t = take(s, /\s(?:at\s+|@\s*)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?=[\s,.]|$)/i);
    if (t.m) {
      let h = Number(t.m[1]); const min = Number(t.m[2] ?? 0); const pm = t.m[3]!.toLowerCase().startsWith('p');
      if (h >= 1 && h <= 12 && min < 60) {
        h = (h % 12) + (pm ? 12 : 0);
        out.startTime = minutesToTime(h * 60 + min);
        s = t.rest;
      }
    } else if ((t = take(s, /\s(?:at\s+|@\s*)(\d{1,2}):(\d{2})(?=[\s,.]|$)/i)).m) {
      const h = Number(t.m![1]), min = Number(t.m![2]);
      if (h <= 23 && min < 60) {
        if (h === 0 || h >= 13 || t.m![1]!.length === 2 && t.m![1]![0] === '0') out.startTime = minutesToTime(h * 60 + min);
        else out.clarifications.push({ field: 'time', question: `Is ${t.m![0].trim().replace(/^(at|@)\s*/i, '')} AM or PM?`, options: timeOptions(h, min) });
        s = t.rest;
      }
    } else if ((t = take(s, /\sat\s+(\d{1,2})(?=[\s,.]|$)/i)).m) {
      const h = Number(t.m![1]);
      if (h >= 0 && h <= 23) {
        if (h === 0 || h >= 13) out.startTime = minutesToTime(h * 60);
        else out.clarifications.push({ field: 'time', question: `Is "at ${h}" AM or PM?`, options: timeOptions(h, 0) });
        s = t.rest;
      }
    } else if ((t = take(s, /\s(?:at\s+)?(noon|midnight)(?=[\s,.]|$)/i)).m) {
      out.startTime = t.m![1]!.toLowerCase() === 'noon' ? '12:00' : '00:00';
      s = t.rest;
    }
  }

  // ---- date ----------------------------------------------------------------
  const setDate = (d: LocalDate) => { out.date = d; };
  const ask = (question: string, options: ClarifyOption[]) => out.clarifications.push({ field: 'date', question, options });
  const dateLabel = (d: LocalDate) => formatDate(d, 'auto', { year: parts(d).y !== parts(today).y });
  const yearFor = (m: number, d: number, explicit: number | null): number => {
    if (explicit !== null) return explicit;
    const { y } = parts(today);
    return makeDate(y, m, Math.min(d, daysInMonth(y, m))) < today ? y + 1 : y; // "25 jan" in October means next January
  };
  const validMD = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);

  let done = false;
  const tryRe = (re: RegExp, fn: (m: RegExpExecArray) => void): boolean => {
    if (done) return false;
    const r = take(s, re);
    if (!r.m) return false;
    s = r.rest; fn(r.m); done = true; return true;
  };

  // ISO 2026-10-25
  tryRe(/\s(?:on\s+)?(\d{4}-\d{2}-\d{2})(?=[\s,.]|$)/i, m => { if (isLocalDate(m[1])) setDate(m[1]); else ask(`"${m[1]}" is not a real date. Which day did you mean?`, []); });

  // 25/10, 25/10/2026, 10-25
  tryRe(/\s(?:on\s+)?(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?(?=[\s,]|$)/, m => {
    const a = Number(m[1]), b = Number(m[2]);
    let y: number | null = m[3] ? Number(m[3]) : null;
    if (y !== null && y < 100) y += 2000;
    const asDMY = (): LocalDate | null => { const yy = yearFor(b, a, y); return validMD(yy, b, a) ? makeDate(yy, b, a) : null; };
    const asMDY = (): LocalDate | null => { const yy = yearFor(a, b, y); return validMD(yy, a, b) ? makeDate(yy, a, b) : null; };
    const dmy = asDMY(), mdy = asMDY();
    if (a === b) { const d = dmy; if (d) setDate(d); }
    else if (dateFormat === 'dmy' || dateFormat === 'ymd') { if (dmy) setDate(dmy); else ask(`${m[0].trim()} is not a valid date.`, []); }
    else if (dateFormat === 'mdy') { if (mdy) setDate(mdy); else ask(`${m[0].trim()} is not a valid date.`, []); }
    else if (dmy && mdy) ask(`Does ${m[0].trim()} mean day/month or month/day?`, [
      { label: dateLabel(dmy) + ' (day/month)', date: dmy }, { label: dateLabel(mdy) + ' (month/day)', date: mdy }]);
    else if (dmy) setDate(dmy);
    else if (mdy) setDate(mdy);
    else ask(`${m[0].trim()} is not a valid date.`, []);
  });

  // 25 oct [2027] / 25th of october
  tryRe(new RegExp(`\\s(?:on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}(?:\\s+(\\d{4}))?(?=[\\s,.]|$)`, 'i'), m => {
    const d = Number(m[1]), mo = monthNum(m[2]!), y = yearFor(mo, d, m[3] ? Number(m[3]) : null);
    if (validMD(y, mo, d)) setDate(makeDate(y, mo, d)); else ask(`${m[0].trim()} is not a real date.`, []);
  });
  // oct 25 [2027]
  tryRe(new RegExp(`\\s(?:on\\s+)?${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?(?=[\\s,.]|$)`, 'i'), m => {
    const d = Number(m[2]), mo = monthNum(m[1]!), y = yearFor(mo, d, m[3] ? Number(m[3]) : null);
    if (validMD(y, mo, d)) setDate(makeDate(y, mo, d)); else ask(`${m[0].trim()} is not a real date.`, []);
  });

  // relative words
  tryRe(/\s(?:on\s+)?(day after tomorrow)(?=[\s,.]|$)/i, () => setDate(addDays(today, 2)));
  tryRe(/\s(?:on\s+)?(tomorrow|tmrw|tmr)(?=[\s,.]|$)/i, () => setDate(addDays(today, 1)));
  tryRe(/\s(?:on\s+)?(today|tonight)(?=[\s,.]|$)/i, () => setDate(today));
  tryRe(/\sin\s+(\d{1,3})\s+(day|week|month)s?(?=[\s,.]|$)/i, m => {
    const n = Number(m[1]), unit = m[2]!.toLowerCase();
    setDate(unit === 'day' ? addDays(today, n) : unit === 'week' ? addDays(today, n * 7) : addMonths(today, n));
  });
  tryRe(/\s(?:on\s+)?next\s+week(?=[\s,.]|$)/i, () => setDate(addDays(today, 7)));

  // weekdays: full names always; abbreviations only after on/this/next/by/before (so "sun cream" is safe)
  const fullRe = new RegExp(`\\s(?:(on|this|next|by|before)\\s+)?(${Object.keys(FULL_DAYS).join('|')})(?=[\\s,.]|$)`, 'i');
  const abbrRe = new RegExp(`\\s(on|this|next|by|before)\\s+(${Object.keys(ABBR_DAYS).sort((a, b) => b.length - a.length).join('|')})(?=[\\s,.]|$)`, 'i');
  const weekdayHandler = (m: RegExpExecArray) => {
    const word = (m[1] ?? '').toLowerCase();
    const name = m[2]!.toLowerCase();
    const wd = (FULL_DAYS[name] ?? ABBR_DAYS[name])!;
    const isToday = weekdayOf(today) === wd;
    const nearest = nextWeekday(today, wd, true);          // today counts
    const following = nextWeekday(today, wd, false);       // strictly after today
    if (word === 'this') setDate(nearest);
    else if (word === 'next') {
      if (isToday) setDate(addDays(today, 7));
      else ask(`Which ${weekdayName(wd, true)} do you mean?`, [
        { label: `${dateLabel(following)} (this coming)`, date: following }, { label: `${dateLabel(addDays(following, 7))} (the one after)`, date: addDays(following, 7) }]);
    } else if (isToday) {
      ask(`Today is ${weekdayName(wd, true)}. Which one do you mean?`, [
        { label: `${dateLabel(today)} (today)`, date: today }, { label: `${dateLabel(addDays(today, 7))} (next week)`, date: addDays(today, 7) }]);
    } else setDate(following);
  };
  tryRe(fullRe, weekdayHandler);
  tryRe(abbrRe, weekdayHandler);

  // ---- title ---------------------------------------------------------------
  let title = s.replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 3; i++) title = title.replace(/^(on|at|by|due|for|@|,|-|–)\s+/i, '').replace(/\s+(on|at|by|due|for|@|,|-|–)$/i, '').replace(/[\s,;:–-]+$/, '').trim();
  out.title = title;
  return out;
}

/** Apply the user's answer to a clarification and return the updated result. */
export function resolveClarification(p: ParsedQuickAdd, index: number, optionIndex: number): ParsedQuickAdd {
  const c = p.clarifications[index];
  const opt = c?.options[optionIndex];
  if (!c || !opt) return p;
  return {
    ...p,
    date: opt.date ?? p.date,
    startTime: opt.time ?? p.startTime,
    clarifications: p.clarifications.filter((_, i) => i !== index),
  };
}

export { startOfWeek };
