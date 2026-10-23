import { describe, it, expect } from 'vitest';
import { parseQuickAdd, resolveClarification } from '@/lib/quickAdd';

const TODAY = '2026-10-22'; // Thursday
const p = (s: string, fmt: 'auto' | 'dmy' | 'mdy' = 'auto') => parseQuickAdd(s, TODAY, fmt);

describe('quick-add: the example from the brief', () => {
  it('"Submit report tomorrow at 10 am"', () => {
    expect(p('Submit report tomorrow at 10 am')).toMatchObject({ title: 'Submit report', date: '2026-10-23', startTime: '10:00', clarifications: [] });
  });
});

describe('quick-add: dates', () => {
  it.each([
    ['Pay rent today', '2026-10-22'],
    ['Dinner tonight', '2026-10-22'],
    ['Call mum tmrw', '2026-10-23'],
    ['Renew passport day after tomorrow', '2026-10-24'],
    ['Review in 3 days', '2026-10-25'],
    ['Check-in in 2 weeks', '2026-11-05'],
    ['Dentist in 1 month', '2026-11-22'],
    ['Plan trip next week', '2026-10-29'],
    ['Meeting on friday', '2026-10-23'],
    ['Gym saturday', '2026-10-24'],
    ['Report due monday', '2026-10-26'],
    ['Lunch this friday', '2026-10-23'],
    ['Visit on 25 oct', '2026-10-25'],
    ['Visit oct 25th', '2026-10-25'],
    ['Wedding 14 feb 2027', '2027-02-14'],
    ['Taxes 2026-11-30', '2026-11-30'],
    ['Party 31/10', '2026-10-31'],
    ['Party 12/25', '2026-12-25'],
  ])('%s -> %s', (input, date) => {
    const r = p(input);
    expect(r.clarifications).toEqual([]);
    expect(r.date).toBe(date);
  });
  it('assumes next year for a month/day that already passed', () => {
    expect(p('Birthday 5 jan').date).toBe('2027-01-05');
    expect(p('Birthday 22 oct').date).toBe('2026-10-22'); // today is still today
  });
  it('leaves the date empty when none is given', () => {
    expect(p('Buy milk')).toMatchObject({ title: 'Buy milk', date: null, startTime: null });
  });
  it('does not mistake ordinary words for weekday abbreviations or months', () => {
    expect(p('Buy sun cream')).toMatchObject({ title: 'Buy sun cream', date: null });
    expect(p('I may be late')).toMatchObject({ title: 'I may be late', date: null });
    expect(p('Watch the mon sters talk')).toMatchObject({ date: null });
  });
  it('understands abbreviations after a keyword', () => {
    expect(p('Call on fri').date).toBe('2026-10-23');
    expect(p('Report by mon').date).toBe('2026-10-26');
  });
});

describe('quick-add: asks instead of guessing', () => {
  it('25/10 is unambiguous (25 cannot be a month)', () => {
    expect(p('Party 25/10')).toMatchObject({ date: '2026-10-25', clarifications: [] });
  });
  it('3/4 could be 3 April or 4 March - asks', () => {
    const r = p('Trip 3/4');
    expect(r.date).toBeNull();
    expect(r.clarifications).toHaveLength(1);
    expect(r.clarifications[0]!.options.map(o => o.date)).toEqual(['2027-04-03', '2027-03-04']);
    expect(resolveClarification(r, 0, 0)).toMatchObject({ date: '2027-04-03', clarifications: [] });
  });
  it('respects an explicit date-format preference instead of asking', () => {
    expect(p('Trip 3/4', 'dmy')).toMatchObject({ date: '2027-04-03', clarifications: [] });
    expect(p('Trip 3/4', 'mdy')).toMatchObject({ date: '2027-03-04', clarifications: [] });
  });
  it('a bare weekday that is today asks today vs next week', () => {
    const r = p('Standup thursday');
    expect(r.date).toBeNull();
    expect(r.clarifications[0]!.options.map(o => o.date)).toEqual(['2026-10-22', '2026-10-29']);
  });
  it('"next friday" asks which Friday', () => {
    const r = p('Brunch next friday');
    expect(r.clarifications[0]!.options.map(o => o.date)).toEqual(['2026-10-23', '2026-10-30']);
  });
  it('"next thursday" when today is Thursday is next week, no question', () => {
    expect(p('Review next thursday')).toMatchObject({ date: '2026-10-29', clarifications: [] });
  });
  it('"at 10" asks AM or PM', () => {
    const r = p('Call Sam tomorrow at 10');
    expect(r.startTime).toBeNull();
    expect(r.date).toBe('2026-10-23');
    expect(r.clarifications[0]!.options.map(o => o.time)).toEqual(['10:00', '22:00']);
    expect(resolveClarification(r, 0, 1).startTime).toBe('22:00');
  });
  it('"at 10:30" asks AM or PM but "at 14:00" does not', () => {
    expect(p('x at 10:30').clarifications).toHaveLength(1);
    expect(p('x at 14:00')).toMatchObject({ startTime: '14:00', clarifications: [] });
    expect(p('x at 09:00')).toMatchObject({ startTime: '09:00', clarifications: [] });
  });
  it('reports impossible dates', () => {
    const r = p('Thing 31 feb');
    expect(r.date).toBeNull();
    expect(r.clarifications[0]!.question).toMatch(/not a real date/);
  });
});

describe('quick-add: times', () => {
  it.each([
    ['Lunch at 12pm', '12:00'], ['Wake at 12am', '00:00'], ['Call 9:45pm', '21:45'], ['Call at 7 PM', '19:00'],
    ['Gym at 6:30 a.m.', '06:30'], ['Noon walk at noon', '12:00'], ['Party at midnight', '00:00'], ['Train at 17:20', '17:20'],
  ])('%s -> %s', (input, time) => expect(p(input).startTime).toBe(time));
  it('rejects nonsense times and keeps them in the title', () => {
    expect(p('Meet at 25pm').startTime).toBeNull();
  });
});

describe('quick-add: extras and title cleanup', () => {
  it('extracts category and priority', () => {
    expect(p('Finish slides tomorrow #work !high')).toMatchObject({ title: 'Finish slides', category: 'work', priority: 3, date: '2026-10-23' });
    expect(p('Water plants !!')).toMatchObject({ priority: 2, title: 'Water plants' });
    expect(p('Stretch !low')).toMatchObject({ priority: 1 });
  });
  it('cleans connector words around removed parts', () => {
    expect(p('Report due by friday at 5pm')).toMatchObject({ title: 'Report', date: '2026-10-23', startTime: '17:00' });
    expect(p('on monday call the bank')).toMatchObject({ title: 'call the bank', date: '2026-10-26' });
  });
  it('handles empty and whitespace input', () => {
    expect(p('   ')).toMatchObject({ title: '', date: null });
  });
  it('is case-insensitive', () => {
    expect(p('CALL DAD TOMORROW AT 8 PM')).toMatchObject({ title: 'CALL DAD', date: '2026-10-23', startTime: '20:00' });
  });
});
