import { describe, it, expect, beforeEach } from 'vitest';
import { FakeServer, makeDevice, USER, type Device } from './helpers/fakeServer';
import * as A from '@/data/actions';
import { XP_VALUES, DAILY_CAPS } from '@/lib/xp';
import type { HabitInput, PlanInput } from '@/data/actions';

const TODAY = '2026-10-22';
let server: FakeServer, dev: Device;
const ctx = (over: Partial<A.Ctx> = {}): A.Ctx => ({ engine: dev.engine, userId: USER, today: TODAY, weekStart: 1, gamification: true, weeklyGoalDays: 5, ...over });
const habitInput = (o: Partial<HabitInput> = {}): HabitInput => ({ name: 'Read', category: 'learning', icon: 'book-open', frequency_type: 'daily', ...o });
const planInput = (o: Partial<PlanInput> = {}): PlanInput => ({ title: 'Task', kind: 'task', plan_date: TODAY, all_day: false, priority: 0, ...o });
const xp = () => A.totalXp({ engine: dev.engine });

beforeEach(async () => { server = new FakeServer(); dev = await makeDevice(server); });

describe('habits', () => {
  it('creates a habit starting today and keeps order', () => {
    const a = A.createHabit(ctx(), habitInput({ name: 'A' }));
    const b = A.createHabit(ctx(), habitInput({ name: 'B' }));
    expect(a.start_date).toBe(TODAY);
    expect(b.sort_order).toBeGreaterThan(a.sort_order);
  });
  it('validates input', () => {
    expect(A.validateHabit(habitInput({ name: '  ' }))).toMatch(/name/i);
    expect(A.validateHabit(habitInput({ frequency_type: 'weekdays', weekdays: [] }))).toMatch(/day/i);
    expect(A.validateHabit(habitInput({ target_value: 0 }))).toMatch(/target/i);
    expect(A.validateHabit(habitInput())).toBeNull();
  });
  it('normalises schedule fields so the database constraints are satisfied', async () => {
    const h = A.createHabit(ctx(), habitInput({ frequency_type: 'weekly_target', weekly_target: 9, weekdays: [1, 2] }));
    expect(h).toMatchObject({ weekly_target: 7, weekdays: [] });
    const w = A.createHabit(ctx(), habitInput({ frequency_type: 'weekdays', weekdays: [5, 1, 1, 3] }));
    expect(w.weekdays).toEqual([1, 3, 5]);
    await dev.engine.sync();
    expect(dev.engine.getStatus().rejected).toBe(0);
  });
  it('a unit without a target is dropped', () => {
    expect(A.createHabit(ctx(), habitInput({ target_unit: 'pages', target_value: null })).target_unit).toBeNull();
  });
  it('archive keeps history, restore brings it back, delete removes everything', () => {
    const h = A.createHabit(ctx(), habitInput());
    A.toggleHabit(ctx(), h, TODAY);
    A.archiveHabit(ctx(), h.id);
    expect(dev.engine.get('habits', h.id)!.archived_at).toBeTruthy();
    expect(dev.engine.rows('habit_completions')).toHaveLength(1);
    A.restoreHabit(ctx(), h.id);
    expect(dev.engine.get('habits', h.id)!.archived_at).toBeNull();
    A.deleteHabit(ctx(), h.id);
    expect(dev.engine.rows('habits')).toHaveLength(0);
    expect(dev.engine.rows('habit_completions')).toHaveLength(0);
  });
});

describe('completing habits', () => {
  it('one tap completes, a second tap undoes', () => {
    const h = A.createHabit(ctx(), habitInput());
    expect(A.toggleHabit(ctx(), h, TODAY)).toBe('done');
    expect(dev.engine.rows('habit_completions')).toHaveLength(1);
    expect(A.toggleHabit(ctx(), h, TODAY)).toBe('cleared');
    expect(dev.engine.rows('habit_completions')).toHaveLength(0);
  });
  it('toggling on and off repeatedly never earns XP twice', () => {
    const h = A.createHabit(ctx(), habitInput());
    for (let i = 0; i < 11; i++) A.toggleHabit(ctx(), h, TODAY);       // ends "done" (odd count)
    expect(xp()).toBe(XP_VALUES.habit + 0);                              // first-habit etc. are badges, not XP
    expect(dev.engine.rows('xp_events').filter(e => e.kind === 'habit')).toHaveLength(1);
  });
  it('undoing does not remove XP already earned', () => {
    const h = A.createHabit(ctx(), habitInput());
    A.toggleHabit(ctx(), h, TODAY);
    const earned = xp();
    A.toggleHabit(ctx(), h, TODAY);
    expect(xp()).toBe(earned);
  });
  it('XP survives a round trip through the server and a second device', async () => {
    const h = A.createHabit(ctx(), habitInput());
    A.toggleHabit(ctx(), h, TODAY);
    await dev.engine.sync();
    const other = await makeDevice(server);
    await other.engine.sync();
    const ctx2 = { ...ctx(), engine: other.engine };
    A.toggleHabit(ctx2, other.engine.rows('habits')[0]!, TODAY);   // un-tick
    A.toggleHabit(ctx2, other.engine.rows('habits')[0]!, TODAY);   // tick again
    await other.engine.sync();
    expect(server.all('xp_events').filter(e => e.kind === 'habit')).toHaveLength(1);
  });
  it('caps habit XP per day', () => {
    for (let i = 0; i < 15; i++) A.toggleHabit(ctx(), A.createHabit(ctx(), habitInput({ name: `H${i}` })), TODAY);
    const habitXp = dev.engine.rows('xp_events').filter(e => e.kind === 'habit').reduce((s, e) => s + e.xp, 0);
    expect(habitXp).toBe(DAILY_CAPS.habit);
  });
  it('earns no XP when gamification is off', () => {
    const c = ctx({ gamification: false });
    A.toggleHabit(c, A.createHabit(c, habitInput()), TODAY);
    expect(dev.engine.rows('xp_events')).toHaveLength(0);
    expect(dev.engine.rows('achievements')).toHaveLength(0);
  });
  it('numeric habits: progress below target is not "done"; reaching it is', () => {
    const h = A.createHabit(ctx(), habitInput({ name: 'Water', target_value: 2, target_unit: 'L' }));
    A.logHabitValue(ctx(), h, TODAY, 0.5);
    expect(dev.engine.rows('habit_completions')[0]).toMatchObject({ status: 'progress', value: 0.5 });
    expect(xp()).toBe(0);
    A.logHabitValue(ctx(), h, TODAY, 2);
    expect(dev.engine.rows('habit_completions')[0]).toMatchObject({ status: 'done', value: 2 });
    expect(xp()).toBe(XP_VALUES.habit);
    A.logHabitValue(ctx(), h, TODAY, 0);
    expect(dev.engine.rows('habit_completions')).toHaveLength(0);
  });
  it('a single tap on a numeric habit completes it at the target', () => {
    const h = A.createHabit(ctx(), habitInput({ target_value: 20, target_unit: 'pages' }));
    A.toggleHabit(ctx(), h, TODAY);
    expect(dev.engine.rows('habit_completions')[0]).toMatchObject({ status: 'done', value: 20 });
  });
  it('skip records a neutral day with no XP', () => {
    const h = A.createHabit(ctx(), habitInput());
    A.skipHabit(ctx(), h, TODAY);
    expect(dev.engine.rows('habit_completions')[0]!.status).toBe('skipped');
    expect(xp()).toBe(0);
  });
  it('can record a past day', () => {
    const h = A.createHabit(ctx(), habitInput());
    A.setCompletion(ctx(), h, '2026-10-20', { status: 'done' });
    expect(dev.engine.rows('habit_completions')[0]!.local_date).toBe('2026-10-20');
  });
  it('is accepted by the database after syncing', async () => {
    const h = A.createHabit(ctx(), habitInput());
    A.toggleHabit(ctx(), h, TODAY);
    A.skipHabit(ctx(), h, '2026-10-21');
    await dev.engine.sync();
    expect(dev.engine.getStatus()).toMatchObject({ state: 'synced', rejected: 0, pending: 0 });
    expect(server.count('habit_completions')).toBe(2);
  });
});

describe('achievements', () => {
  it('awards "first step" exactly once', () => {
    const h = A.createHabit(ctx(), habitInput());
    A.toggleHabit(ctx(), h, TODAY); A.toggleHabit(ctx(), h, TODAY); A.toggleHabit(ctx(), h, TODAY);
    expect(dev.engine.rows('achievements').map(a => a.key).filter(k => k === 'first_habit')).toHaveLength(1);
  });
  it('awards a perfect day when 3+ scheduled habits are all done', () => {
    const hs = ['A', 'B', 'C'].map(n => A.createHabit(ctx(), habitInput({ name: n })));
    hs.forEach(h => A.toggleHabit(ctx(), h, TODAY));
    expect(dev.engine.rows('achievements').map(a => a.key)).toContain('perfect_day');
  });
  it('awards the weekly goal bonus once per week', () => {
    const h = A.createHabit(ctx({ weeklyGoalDays: 2 }), habitInput({ name: 'Walk' }));
    const c = ctx({ weeklyGoalDays: 2 });
    A.setCompletion(c, h, '2026-10-19', { status: 'done' });
    A.setCompletion(c, h, '2026-10-20', { status: 'done' });
    A.setCompletion(c, h, '2026-10-21', { status: 'done' });
    expect(dev.engine.rows('xp_events').filter(e => e.kind === 'weekly_goal')).toHaveLength(1);
    expect(dev.engine.rows('achievements').map(a => a.key)).toContain('weekly_goal');
  });
});

describe('plans', () => {
  it('validates times and dates', () => {
    expect(A.validatePlan(planInput({ title: '' }))).toMatch(/title/i);
    expect(A.validatePlan(planInput({ start_time: '10:00', end_time: '09:00' }))).toMatch(/end time/i);
    expect(A.validatePlan(planInput({ end_time: '09:00' }))).toMatch(/start time/i);
    expect(A.validatePlan(planInput({ recurrence: 'daily', recurrence_until: '2026-10-01' }))).toMatch(/repeat/i);
    expect(A.validatePlan(planInput({ all_day: true, start_time: '10:00' }))).toBeNull();
  });
  it('all-day plans never carry times (database constraint)', async () => {
    A.addPlan(ctx(), planInput({ all_day: true, start_time: '10:00', end_time: '11:00' }));
    expect(dev.engine.rows('plans')[0]).toMatchObject({ start_time: null, end_time: null });
    await dev.engine.sync();
    expect(dev.engine.getStatus().rejected).toBe(0);
  });
  it('completing a plan earns XP once, and reopening/completing again does not repeat it', () => {
    const p = A.addPlan(ctx(), planInput());
    A.setPlanDone(ctx(), p, true); A.setPlanDone(ctx(), p, false); A.setPlanDone(ctx(), dev.engine.get('plans', p.id)!, true);
    expect(dev.engine.rows('xp_events').filter(e => e.kind === 'plan')).toHaveLength(1);
  });
  it('caps plan XP so creating many tiny tasks cannot farm points', () => {
    for (let i = 0; i < 20; i++) A.setPlanDone(ctx(), A.addPlan(ctx(), planInput({ title: `t${i}` })), true);
    const planXp = dev.engine.rows('xp_events').filter(e => e.kind === 'plan').reduce((s, e) => s + e.xp, 0);
    expect(planXp).toBe(DAILY_CAPS.plan);
  });
  it('rolls a repeating task forward exactly once', () => {
    const p = A.addPlan(ctx(), planInput({ title: 'Water plants', recurrence: 'weekly' }));
    A.setPlanDone(ctx(), p, true);
    const open = dev.engine.rows('plans').filter(x => x.status === 'open');
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ plan_date: '2026-10-29', title: 'Water plants', series_id: p.id });
    A.setPlanDone(ctx(), dev.engine.get('plans', p.id)!, false);
    A.setPlanDone(ctx(), dev.engine.get('plans', p.id)!, true);
    expect(dev.engine.rows('plans').filter(x => x.status === 'open')).toHaveLength(1);
  });
  it('two devices completing the same repeating task create one next occurrence', async () => {
    const p = A.addPlan(ctx(), planInput({ recurrence: 'daily' }));
    await dev.engine.sync();
    const other = await makeDevice(server);
    await other.engine.sync();
    A.setPlanDone(ctx(), dev.engine.get('plans', p.id)!, true);
    A.setPlanDone({ ...ctx(), engine: other.engine }, other.engine.get('plans', p.id)!, true);
    await dev.engine.sync(); await other.engine.sync(); await dev.engine.sync();
    expect(server.all('plans').filter(x => x.status === 'open' && !x.deleted_at)).toHaveLength(1);
  });
  it('stops repeating after the end date', () => {
    const p = A.addPlan(ctx(), planInput({ recurrence: 'daily', recurrence_until: TODAY }));
    A.setPlanDone(ctx(), p, true);
    expect(dev.engine.rows('plans').filter(x => x.status === 'open')).toHaveLength(0);
  });
  it('computes the next date for each rule', () => {
    expect(A.nextOccurrence('2026-10-22', 'daily')).toBe('2026-10-23');
    expect(A.nextOccurrence('2026-10-22', 'weekly')).toBe('2026-10-29');
    expect(A.nextOccurrence('2026-01-31', 'monthly')).toBe('2026-02-28');
    expect(A.nextOccurrence('2026-10-23', 'weekdays')).toBe('2026-10-26');   // Friday -> Monday
    expect(A.nextOccurrence('2026-10-22', 'weekdays')).toBe('2026-10-23');
  });
  it('reschedule and delete work', () => {
    const p = A.addPlan(ctx(), planInput());
    A.reschedulePlan(ctx(), p.id, '2026-11-01');
    expect(dev.engine.get('plans', p.id)!.plan_date).toBe('2026-11-01');
    A.deletePlan(ctx(), p.id);
    expect(dev.engine.rows('plans')).toHaveLength(0);
  });
});

describe('gratitude', () => {
  it('saves partial entries and earns XP once per day', () => {
    A.saveGratitude(ctx(), TODAY, { grateful_1: 'Coffee' });
    A.saveGratitude(ctx(), TODAY, { grateful_2: 'Rain' });
    const rows = dev.engine.rows('gratitude_entries');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ grateful_1: 'Coffee', grateful_2: 'Rain', grateful_3: null });
    expect(dev.engine.rows('xp_events').filter(e => e.kind === 'gratitude')).toHaveLength(1);
  });
  it('ignores blank input and removes the entry when everything is cleared', () => {
    A.saveGratitude(ctx(), TODAY, { grateful_1: '   ' });
    expect(dev.engine.rows('gratitude_entries')).toHaveLength(0);
    A.saveGratitude(ctx(), TODAY, { grateful_1: 'x' });
    A.saveGratitude(ctx(), TODAY, { grateful_1: '' });
    expect(dev.engine.rows('gratitude_entries')).toHaveLength(0);
  });
  it('can be edited for a previous day', () => {
    A.saveGratitude(ctx(), '2026-10-10', { person: 'Mum' });
    expect(dev.engine.rows('gratitude_entries')[0]).toMatchObject({ local_date: '2026-10-10', person: 'Mum' });
  });
  it('writing again after clearing restores the same day record', async () => {
    A.saveGratitude(ctx(), TODAY, { grateful_1: 'a' }); await dev.engine.sync();
    A.saveGratitude(ctx(), TODAY, { grateful_1: '' }); await dev.engine.sync();
    A.saveGratitude(ctx(), TODAY, { grateful_1: 'b' }); await dev.engine.sync();
    expect(server.count('gratitude_entries')).toBe(1);
    expect(dev.engine.rows('gratitude_entries')[0]!.grateful_1).toBe('b');
  });
});

describe('journal', () => {
  it('does not save an empty entry', () => expect(A.saveJournal(ctx(), { date: TODAY, title: ' ', body: '  ', mood: null })).toBeNull());
  it('saves, edits and deletes', () => {
    const id = A.saveJournal(ctx(), { date: TODAY, title: 'Day', body: 'A fairly long journal body here.', mood: 4 })!;
    A.saveJournal(ctx(), { id, date: TODAY, title: 'Day', body: 'Edited body of the entry, still long.', mood: 5 });
    expect(dev.engine.rows('journal_entries')).toHaveLength(1);
    expect(dev.engine.rows('journal_entries')[0]).toMatchObject({ mood: 5 });
    A.deleteJournal(ctx(), id);
    expect(dev.engine.rows('journal_entries')).toHaveLength(0);
  });
  it('earns XP only for a real entry, once per day', () => {
    A.saveJournal(ctx(), { date: TODAY, title: '', body: 'short', mood: null });
    expect(dev.engine.rows('xp_events').filter(e => e.kind === 'journal')).toHaveLength(0);
    A.saveJournal(ctx(), { date: TODAY, title: '', body: 'This one is long enough to count.', mood: null });
    A.saveJournal(ctx(), { date: TODAY, title: '', body: 'And a second entry the same day, also long.', mood: null });
    expect(dev.engine.rows('xp_events').filter(e => e.kind === 'journal')).toHaveLength(1);
  });
});

describe('check-ins', () => {
  it('saves partial morning answers and skips the rest', () => {
    A.saveCheckin(ctx(), TODAY, { morning_mood: 4, morning_priority: ' Ship it ' });
    expect(dev.engine.rows('daily_checkins')[0]).toMatchObject({ morning_mood: 4, morning_priority: 'Ship it', morning_meaningful: null });
  });
  it('finishing earns XP once even if repeated', () => {
    A.saveCheckin(ctx(), TODAY, { evening_went_well: 'Good talk' });
    A.finishEvening(ctx(), TODAY); A.finishEvening(ctx(), TODAY);
    expect(dev.engine.rows('xp_events').filter(e => e.kind === 'checkin_evening')).toHaveLength(1);
    expect(dev.engine.rows('daily_checkins')[0]!.evening_completed_at).toBeTruthy();
  });
  it('can be edited later without losing earned XP', () => {
    A.saveCheckin(ctx(), TODAY, { morning_priority: 'a' }); A.finishMorning(ctx(), TODAY);
    const before = xp();
    A.saveCheckin(ctx(), TODAY, { morning_priority: 'b' });
    expect(xp()).toBe(before);
  });
  it('syncs cleanly', async () => {
    A.saveCheckin(ctx(), TODAY, { morning_mood: 3, evening_mood: 5, evening_tomorrow: 'Rest' });
    A.finishMorning(ctx(), TODAY); A.finishEvening(ctx(), TODAY);
    await dev.engine.sync();
    expect(dev.engine.getStatus()).toMatchObject({ state: 'synced', rejected: 0 });
  });
});
