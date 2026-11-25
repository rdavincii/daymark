import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { openDB } from 'idb';
import { FakeServer, makeDevice, USER, type Device } from './helpers/fakeServer';
import * as A from '@/data/actions';
import { IdbStorage, dbNameFor } from '@/data/storage';
import { TABLES } from '@/types/db';
import { planImport } from '@/lib/importData';
import { buildJson } from '@/lib/export';
import { stableId } from '@/lib/uuid';
import { XP_VALUES } from '@/lib/xp';
import {
  analyze, estimate1RM, exerciseTrends, lastTrained, parseLog, parseRoutineDays, recovery, setsPerMuscle, suggestNext, suggestProgression,
  type LoggedExercise, type SessionData,
} from '@/lib/workout/analysis';
import { GOALS, DEFAULT_PLAN, parsePlan, recommend, repRange, startSets, volumeScale } from '@/lib/workout/goals';
import { EXERCISES, EXERCISE_BY_ID, MUSCLES, TEMPLATES, dayMuscles, fitsPlace, amount } from '@/lib/workout/catalog';
import { isRestDay, nextTraining, parseWeekdays, suggestedWeekdays, weekPlan } from '@/lib/workout/week';

const TODAY = '2026-11-22';
let n = 0;
const sess = (date: string, exercises: LoggedExercise[], over: Partial<SessionData> = {}): SessionData =>
  ({ id: `s${String(++n).padStart(3, '0')}`, local_date: date, title: 'W', day_key: null, exercises, finished: true, ...over });
const sets = (count: number, reps: number, kg: number) => Array.from({ length: count }, () => ({ reps, kg }));
const ex = (id: string, s: { reps: number; kg: number }[]): LoggedExercise => ({ ex: id, sets: s });

describe('catalog', () => {
  it('every exercise points at real muscles and has a sane rep range', () => {
    const ids = new Set(MUSCLES.map(m => m.id));
    for (const e of EXERCISES) {
      expect(ids.has(e.primary), e.id).toBe(true);
      for (const s of e.secondary) expect(ids.has(s), e.id).toBe(true);
      expect(e.reps[0]).toBeLessThan(e.reps[1]);
    }
    expect(new Set(EXERCISES.map(e => e.id)).size).toBe(EXERCISES.length);
  });
  it('every template exercise exists and every muscle is covered by some exercise', () => {
    for (const t of TEMPLATES) for (const d of t.days) { expect(d.exercises.length).toBeGreaterThan(0); expect(dayMuscles(d).length).toBeGreaterThan(0); }
    const all = new Set(TEMPLATES.flatMap(t => t.days.flatMap(d => d.exercises)));
    for (const id of all) expect(EXERCISES.some(e => e.id === id), id).toBe(true);
    for (const m of MUSCLES) expect(EXERCISES.some(e => e.primary === m.id), m.id).toBe(true);
  });
});

describe('home workouts', () => {
  it('home only allows bodyweight, dumbbells and a rope; the gym allows everything', () => {
    expect(fitsPlace(EXERCISE_BY_ID.get('push-up')!, 'home')).toBe(true);
    expect(fitsPlace(EXERCISE_BY_ID.get('pull-up')!, 'home')).toBe(true);
    expect(fitsPlace(EXERCISE_BY_ID.get('skipping')!, 'home')).toBe(true);
    expect(fitsPlace(EXERCISE_BY_ID.get('db-curl')!, 'home')).toBe(true);
    expect(fitsPlace(EXERCISE_BY_ID.get('bench-press')!, 'home')).toBe(false);
    expect(fitsPlace(EXERCISE_BY_ID.get('leg-press')!, 'home')).toBe(false);
    expect(fitsPlace(EXERCISE_BY_ID.get('bench-press')!, 'gym')).toBe(true);
  });
  it('every muscle can be trained at home', () => {
    for (const m of MUSCLES) expect(EXERCISES.some(e => e.primary === m.id && fitsPlace(e, 'home')), m.id).toBe(true);
  });
  it('home templates only use home equipment, and there are home and gym templates', () => {
    const home = TEMPLATES.filter(t => t.place === 'home');
    expect(home.length).toBeGreaterThanOrEqual(3);
    expect(TEMPLATES.some(t => t.place === 'gym')).toBe(true);
    for (const t of home) for (const d of t.days) for (const id of d.exercises) expect(fitsPlace(EXERCISE_BY_ID.get(id)!, 'home'), `${t.id}/${id}`).toBe(true);
  });
  it('timed exercises (skipping, plank) are logged in seconds and progress by 5 seconds', () => {
    expect(amount(45, 'sec')).toBe('45s');
    expect(amount(12, 'reps')).toBe('12');
    const start = suggestProgression('skipping', [], TODAY, 0);
    expect(start).toMatchObject({ tag: 'start', unit: 'sec' });
    expect(start.headline).toMatch(/seconds/);
    const plank = (secs: number) => sess('2026-11-18', [ex('plank', sets(3, secs, 0))]);
    expect(suggestProgression('plank', [plank(40)], TODAY, 12)).toMatchObject({ tag: 'add_rep', reps: 45, unit: 'sec' });
    expect(suggestProgression('plank', [plank(88)], TODAY, 12).reps).toBe(90);
    expect(suggestProgression('plank', [plank(90)], TODAY, 12).tag).toBe('harder');
    expect(suggestProgression('bench-press', [], TODAY, 12).unit).toBe('reps');
  });
  it('skipping counts toward calves and is never treated as a weighted lift', () => {
    const w = setsPerMuscle([sess(TODAY, [ex('skipping', sets(3, 60, 0))])], TODAY, TODAY);
    expect(w.calves).toBe(3);
    expect(exerciseTrends([sess('2026-11-01', [ex('skipping', sets(3, 60, 0))]), sess('2026-11-08', [ex('skipping', sets(3, 90, 0))])], TODAY)).toEqual([]);
  });
});

describe('reading stored logs (untrusted JSON)', () => {
  it('drops malformed exercises and sets instead of throwing', () => {
    const out = parseLog({ exercises: [
      null, 'x', { ex: 5 }, { ex: '' },
      { ex: 'bench-press', sets: [{ reps: 5, kg: 60 }, { reps: -1, kg: 5 }, { reps: 2.5, kg: 5 }, { reps: 'a', kg: 1 }, null, { reps: 1e9, kg: 1 }] },
    ] });
    expect(out).toEqual([{ ex: 'bench-press', sets: [{ reps: 5, kg: 60 }] }]);
    expect(parseLog(null)).toEqual([]);
    expect(parseLog({ exercises: 'nope' })).toEqual([]);
  });
  it('reads routine days defensively and ignores unknown exercises', () => {
    expect(parseRoutineDays({ days: [{ key: 'a', name: 'A', exercises: ['bench-press', 'made-up', 7] }, { key: 1 }, null] }))
      .toEqual([{ key: 'a', name: 'A', exercises: ['bench-press'] }]);
    expect(parseRoutineDays(undefined)).toEqual([]);
  });
});

describe('volume and recovery', () => {
  it('counts primary sets fully and secondary sets by half', () => {
    const w = setsPerMuscle([sess(TODAY, [ex('bench-press', sets(4, 8, 60))])], TODAY, TODAY);
    expect(w.chest).toBe(4);
    expect(w.shoulders).toBe(2);
    expect(w.triceps).toBe(2);
    expect(w.quads).toBe(0);
  });
  it('ignores empty sets and custom exercises without a muscle, uses the muscle when given', () => {
    const w = setsPerMuscle([sess(TODAY, [ex('bench-press', [{ reps: 0, kg: 0 }]), { ex: 'custom:mystery', sets: sets(3, 10, 5) }, { ex: 'custom:cable fly 2', primary: 'chest', sets: sets(3, 10, 5) }])], TODAY, TODAY);
    expect(w.chest).toBe(3);
  });
  it('a muscle that only got a single secondary set is not "trained"', () => {
    const last = lastTrained([sess('2026-11-20', [ex('bench-press', sets(1, 8, 60))])], TODAY);
    expect(last.chest).toBe('2026-11-20');
    expect(last.triceps).toBeUndefined();
  });
  it('recovery time depends on the muscle', () => {
    expect(recovery('quads', '2026-11-20', TODAY)).toEqual({ daysSince: 2, readyInDays: 1 });
    expect(recovery('quads', '2026-11-19', TODAY).readyInDays).toBe(0);
    expect(recovery('abs', TODAY, TODAY).readyInDays).toBe(1);
    expect(recovery('chest', undefined, TODAY)).toEqual({ daysSince: null, readyInDays: 0 });
  });
});

describe('depth analysis', () => {
  it('says there is not enough data until three sessions in four weeks', () => {
    const a = analyze([sess('2026-11-20', [ex('bench-press', sets(3, 8, 60))])], TODAY);
    expect(a.enough).toBe(false);
    expect(a.insights.map(i => i.id)).toEqual(['need-data']);
  });
  it('flags push-heavy training and neglected muscles', () => {
    const push = (d: string) => sess(d, [ex('bench-press', sets(5, 8, 60)), ex('overhead-press', sets(4, 8, 40))]);
    const a = analyze([push('2026-11-10'), push('2026-11-14'), push('2026-11-18')], TODAY);
    expect(a.enough).toBe(true);
    expect(a.insights.find(i => i.id === 'push-pull')?.level).toBe('warn');
    expect(a.insights.find(i => i.id === 'neglected')?.text).toMatch(/quads/);
    expect(a.muscles.find(m => m.id === 'chest')!.status).toBe('low');   // only the last session falls inside the 7-day window
    expect(a.muscles.find(m => m.id === 'lats')!.status).toBe('none');
  });
  it('compares this week with the three weeks before it', () => {
    const before = [sess('2026-11-02', [ex('back-squat', sets(10, 5, 100))]), sess('2026-11-09', [ex('back-squat', sets(10, 5, 100))]), sess('2026-11-13', [ex('back-squat', sets(10, 5, 100))])];
    const now = sess('2026-11-21', [ex('back-squat', sets(2, 5, 100))]);
    const q = analyze([...before, now], TODAY).muscles.find(m => m.id === 'quads')!;
    expect(q.avgSets).toBeGreaterThan(q.weekSets);
    expect(q.trend).toBe('down');
  });
  it('ignores sessions dated in the future', () => {
    const a = analyze([sess('2026-12-30', [ex('bench-press', sets(20, 8, 60))])], TODAY);
    expect(a.muscles.find(m => m.id === 'chest')!.weekSets).toBe(0);
  });
});

describe('rotation: what to train next', () => {
  const days = TEMPLATES[0]!.days; // push, pull, legs

  it('starts at day one, then follows the rotation', () => {
    expect(suggestNext([], days, TODAY)).toMatchObject({ kind: 'routine', title: 'Push' });
    const afterPush = suggestNext([sess('2026-11-19', [ex('bench-press', sets(4, 8, 60))], { day_key: 'push' })], days, TODAY);
    expect(afterPush.title).toBe('Pull');
    const afterLegs = suggestNext([sess('2026-11-19', [ex('back-squat', sets(4, 8, 60))], { day_key: 'legs' })], days, TODAY);
    expect(afterLegs.title).toBe('Push');
  });
  it('warns and offers a better option when the next day hits muscles that are still recovering', () => {
    const next = suggestNext([
      sess('2026-11-21', [ex('back-squat', sets(6, 5, 100)), ex('romanian-deadlift', sets(4, 8, 80))], { day_key: 'push' }), // legs trained hard yesterday
    ], [{ key: 'legs', name: 'Legs', exercises: ['back-squat', 'leg-press', 'leg-curl'] }, { key: 'push', name: 'Push', exercises: ['bench-press'] }], TODAY);
    // last routine day was "push", so "legs" is next, but quads/hamstrings are still recovering
    expect(next.title).toBe('Legs');
    expect(next.swap).not.toBeNull();
    expect(next.swap!.focus).not.toBe('legs');
    expect(next.reasons.join(' ')).toMatch(/recovery/i);
  });
  it('without a routine, picks the group that is rested and furthest behind', () => {
    const next = suggestNext([sess('2026-11-21', [ex('bench-press', sets(6, 8, 60)), ex('overhead-press', sets(4, 8, 40))])], [], TODAY);
    expect(next.kind).toBe('freeform');
    expect(next.focus).not.toBe('push');
  });
  it('says rest when you already finished a workout today, or everything is recovering', () => {
    expect(suggestNext([sess(TODAY, [ex('bench-press', sets(3, 8, 60))])], [], TODAY).kind).toBe('rest');
    const unfinishedToday = suggestNext([sess(TODAY, [ex('bench-press', sets(3, 8, 60))], { finished: false })], [], TODAY);
    expect(unfinishedToday.kind).not.toBe('rest');
  });
});

describe('set, rep and weight suggestions (double progression)', () => {
  const bench = (date: string, s: { reps: number; kg: number }[]) => sess(date, [ex('bench-press', s)]); // range 5-8, step 2.5

  it('starts a new exercise with a plain instruction', () => {
    const s = suggestProgression('bench-press', [], TODAY, 10);
    expect(s).toMatchObject({ tag: 'start', sets: 3, last: null });
    expect(s.reasons[0]).toMatch(/pick a weight/i);
  });
  it('adds a rep while you are inside the range', () => {
    const s = suggestProgression('bench-press', [bench('2026-11-18', [{ reps: 6, kg: 60 }, { reps: 5, kg: 60 }, { reps: 5, kg: 60 }])], TODAY, 12);
    expect(s).toMatchObject({ tag: 'add_rep', kg: 60, reps: 6, sets: 3 });
  });
  it('adds weight once every set reaches the top of the range, and restarts at the bottom', () => {
    const s = suggestProgression('bench-press', [bench('2026-11-18', sets(3, 8, 60))], TODAY, 12);
    expect(s).toMatchObject({ tag: 'add_weight', kg: 62.5, reps: 5, sets: 3 });
  });
  it('holds the weight when reps fall under the range, then drops it if that repeats', () => {
    const once = suggestProgression('bench-press', [bench('2026-11-18', sets(3, 4, 60))], TODAY, 12);
    expect(once).toMatchObject({ tag: 'hold', kg: 60 });
    const twice = suggestProgression('bench-press', [bench('2026-11-15', sets(3, 4, 60)), bench('2026-11-18', sets(3, 4, 60))], TODAY, 12);
    expect(twice.tag).toBe('deload');
    expect(twice.kg).toBeLessThan(60);
  });
  it('suggests a deload after three sessions at one weight with no rep gain', () => {
    const s = suggestProgression('bench-press', [
      bench('2026-11-08', sets(3, 6, 60)), bench('2026-11-12', sets(3, 6, 60)), bench('2026-11-16', [{ reps: 6, kg: 60 }, { reps: 5, kg: 60 }, { reps: 5, kg: 60 }]),
    ], TODAY, 12);
    expect(s.tag).toBe('deload');
    expect(s.kg).toBe(54);
    expect(s.sets).toBe(2);
  });
  it('bodyweight exercises progress by reps, then ask for a harder variation', () => {
    const pu = (reps: number) => sess('2026-11-18', [ex('push-up', sets(3, reps, 0))]);
    expect(suggestProgression('push-up', [pu(12)], TODAY, 12)).toMatchObject({ tag: 'add_rep', reps: 13 });
    expect(suggestProgression('push-up', [pu(20)], TODAY, 12).tag).toBe('harder');
  });
  it('adds a set when that muscle is well under its weekly range, and trims when above it and stuck', () => {
    const last = [bench('2026-11-18', [{ reps: 6, kg: 60 }, { reps: 5, kg: 60 }, { reps: 5, kg: 60 }])];
    expect(suggestProgression('bench-press', last, TODAY, 3).sets).toBe(4);
    const held = [bench('2026-11-18', sets(3, 4, 60))];
    expect(suggestProgression('bench-press', held, TODAY, 25).sets).toBe(2);
  });
  it('leaves light warm-up sets out, and counts a pyramid as working sets', () => {
    const warm = suggestProgression('bench-press', [bench('2026-11-18', [{ reps: 10, kg: 20 }, { reps: 8, kg: 60 }, { reps: 8, kg: 60 }, { reps: 8, kg: 60 }])], TODAY, 12);
    expect(warm).toMatchObject({ tag: 'add_weight', kg: 62.5, sets: 3 });
    const pyramid = suggestProgression('bench-press', [bench('2026-11-18', [{ reps: 8, kg: 50 }, { reps: 7, kg: 55 }, { reps: 6, kg: 60 }])], TODAY, 12);
    expect(pyramid.sets).toBe(3);
    expect(suggestProgression('bench-press', [bench('2026-11-18', [{ reps: 6, kg: 60 }])], TODAY, 12).sets).toBeGreaterThanOrEqual(2);
  });
  it('keeps small weights from jumping too far, and works for custom exercises', () => {
    const lat = sess('2026-11-18', [ex('lateral-raise', sets(3, 20, 4))]); // step 1 kg
    expect(suggestProgression('lateral-raise', [lat], TODAY, 12).kg).toBe(4.5);
    const custom = sess('2026-11-18', [{ ex: 'custom:cable curl', primary: 'biceps', sets: sets(3, 12, 20) }]);
    expect(suggestProgression('custom:cable curl', [custom], TODAY, 12)).toMatchObject({ tag: 'add_weight', kg: 21 });
  });
});

describe('strength trends', () => {
  it('estimates a one-rep max and compares the latest session with the best before it', () => {
    expect(estimate1RM(100, 1)).toBe(100);
    expect(Math.round(estimate1RM(100, 5))).toBe(117);
    const t = exerciseTrends([sess('2026-11-01', [ex('bench-press', sets(3, 5, 60))]), sess('2026-11-08', [ex('bench-press', sets(3, 5, 65))])], TODAY);
    expect(t).toHaveLength(1);
    expect(t[0]!.changePct).toBeGreaterThan(0);
    expect(exerciseTrends([sess('2026-11-01', [ex('bench-press', sets(3, 5, 60))])], TODAY)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Actions, sync, import and storage upgrade
// ---------------------------------------------------------------------------
let server: FakeServer, dev: Device;
const ctx = (over: Partial<A.Ctx> = {}): A.Ctx => ({ engine: dev.engine, userId: USER, today: TODAY, weekStart: 1, gamification: true, weeklyGoalDays: 5, ...over });
const xp = () => A.totalXp({ engine: dev.engine });
beforeEach(async () => { server = new FakeServer(); dev = await makeDevice(server); });

describe('workout actions', () => {
  it('logs a workout, finishes it once, and awards XP only once', async () => {
    const s = A.startWorkout(ctx(), { title: 'Push', exercises: [{ ex: 'bench-press', sets: [] }] });
    expect(A.finishWorkout(ctx(), s.id)).toBeNull();          // nothing logged yet
    expect(xp()).toBe(0);
    A.saveWorkoutLog(ctx(), s.id, [{ ex: 'bench-press', sets: sets(3, 8, 60) }]);
    expect(A.finishWorkout(ctx(), s.id, 52.4)).not.toBeNull();
    expect(dev.engine.get('workout_sessions', s.id)).toMatchObject({ duration_min: 52, local_date: TODAY });
    expect(xp()).toBe(XP_VALUES.workout + XP_VALUES.habit);   // the workout, plus the habit it ticks off
    A.reopenWorkout(ctx(), s.id);
    A.finishWorkout(ctx(), s.id);
    expect(xp()).toBe(XP_VALUES.workout + XP_VALUES.habit);   // the workout, plus the habit it ticks off
    const keys = dev.engine.rows('achievements').map(a => a.key);
    expect(keys).toContain('first_workout');
    await dev.engine.sync();
    expect(dev.engine.getStatus().rejected).toBe(0);
    expect(server.tables.get('workout_sessions')!.size).toBe(1);
  });
  it('cleans up what it stores: bad sets are dropped and weights are rounded', () => {
    const s = A.startWorkout(ctx(), { title: '  ', exercises: [] });
    expect(s.title).toBe('Workout');
    A.saveWorkoutLog(ctx(), s.id, [{ ex: 'bench-press', sets: [{ reps: 5, kg: 60.123 }, { reps: NaN, kg: 1 }] }, { ex: '', sets: [] }]);
    expect(parseLog(dev.engine.get('workout_sessions', s.id)!.log)).toEqual([{ ex: 'bench-press', sets: [{ reps: 5, kg: 60.12 }] }]);
  });
  it('routines: the first is active, switching keeps exactly one active, deleting wipes the plan', async () => {
    const days = [{ key: 'a', name: 'A', exercises: ['bench-press', 'bench-press', 'back-squat'] }];
    const r1 = A.createRoutine(ctx(), { name: 'One', days });
    const r2 = A.createRoutine(ctx(), { name: 'Two', days });
    expect(r1.active).toBe(true);
    expect(r2.active).toBe(false);
    expect(parseRoutineDays(r1.days)[0]!.exercises).toEqual(['bench-press', 'back-squat']);
    A.setActiveRoutine(ctx(), r2.id);
    expect(dev.engine.rows('workout_routines').filter(r => r.active).map(r => r.id)).toEqual([r2.id]);
    expect(A.validateRoutine({ name: '', days })).toMatch(/name/i);
    expect(A.validateRoutine({ name: 'x', days: [] })).toMatch(/day/i);
    A.deleteRoutine(ctx(), r1.id);
    expect(dev.engine.rows('workout_routines')).toHaveLength(1);
    await dev.engine.sync();
    expect(dev.engine.getStatus().rejected).toBe(0);
    expect(server.tables.get('workout_routines')!.get(r1.id)).toMatchObject({ name: 'deleted', days: {} });
  });
  it('deleting a workout wipes its private data on the server', async () => {
    const s = A.startWorkout(ctx(), { title: 'Secret', exercises: [{ ex: 'bench-press', sets: [] }] });
    A.saveWorkoutLog(ctx(), s.id, [{ ex: 'bench-press', sets: sets(2, 5, 50) }], { note: 'private note' });
    await dev.engine.sync();
    A.deleteWorkout(ctx(), s.id);
    await dev.engine.sync();
    expect(server.tables.get('workout_sessions')!.get(s.id)).toMatchObject({ title: 'deleted', note: null, log: {} });
    expect(dev.engine.rows('workout_sessions')).toHaveLength(0);
  });
  it('two devices see the same workout', async () => {
    const other = await makeDevice(server);
    const s = A.startWorkout(ctx(), { title: 'Legs', exercises: [{ ex: 'back-squat', sets: sets(3, 5, 100) }] });
    await dev.engine.sync();
    await other.engine.sync();
    expect(parseLog(other.engine.get('workout_sessions', s.id)!.log)[0]!.sets).toHaveLength(3);
  });
});

const PROFILE = { display_name: 'T', tz_mode: 'auto', timezone: 'UTC', week_start: 1, theme: 'system', date_format: 'auto', time_format: 'auto', gamification_enabled: true, weekly_goal_days: 5, reminders: {}, prompts: {}, onboarding: {}, deleted_at: null };
const done = (date: string, id = 'bench-press') => {
  const s = A.startWorkout(ctx(), { title: 'W', date, exercises: [{ ex: id, sets: [] }] });
  A.saveWorkoutLog(ctx(), s.id, [{ ex: id, sets: sets(3, 8, 60) }]);
  A.finishWorkout(ctx(), s.id);
  return s;
};
const tick = (habitId: string, date: string) => { const c = dev.engine.get('habit_completions', A.completionId(ctx(), habitId, date)); return c && !c.deleted_at ? c : null; };
const habits = () => dev.engine.rows('habits').filter(h => !h.archived_at);

describe('goals make the plan specific', () => {
  it('reads a saved plan defensively', () => {
    expect(parsePlan(undefined)).toMatchObject({ plan: DEFAULT_PLAN, configured: false, habitId: null, habitOff: false });
    expect(parsePlan({ goal: 'nope', days: 99, level: 5 }).configured).toBe(false);
    expect(parsePlan({ goal: 'strength', days: 4, level: 'advanced', habit_id: 'off' })).toMatchObject({ plan: { goal: 'strength', days: 4, level: 'advanced' }, configured: true, habitOff: true, habitId: null });
  });
  it('changes rep ranges by goal for weighted lifts only', () => {
    const bench = EXERCISE_BY_ID.get('bench-press')!, curl = EXERCISE_BY_ID.get('db-curl')!, pushup = EXERCISE_BY_ID.get('push-up')!, plank = EXERCISE_BY_ID.get('plank')!, dead = EXERCISE_BY_ID.get('deadlift')!;
    expect(repRange(bench, 'strength')).toEqual([3, 6]);
    expect(repRange(bench, 'muscle')).toEqual([5, 8]);
    expect(repRange(curl, 'fitness')).toEqual([12, 20]);
    expect(repRange(bench, 'fat_loss')).toEqual([8, 12]);
    expect(repRange(pushup, 'strength')).toEqual(pushup.reps);
    expect(repRange(plank, 'fitness')).toEqual(plank.reps);
    expect(repRange(dead, 'fitness')).toEqual(dead.reps);
  });
  it('the goal changes what the suggestion asks for', () => {
    const hist = [sess('2026-11-18', [ex('bench-press', sets(3, 6, 60))])];
    expect(suggestProgression('bench-press', hist, TODAY, 12, { goal: 'strength', level: 'intermediate' })).toMatchObject({ tag: 'add_weight', reps: 3 });
    expect(suggestProgression('bench-press', [], TODAY, 12, { goal: 'strength', level: 'intermediate' })).toMatchObject({ sets: 4 });
    expect(suggestProgression('bench-press', [], TODAY, 12, { goal: 'strength', level: 'beginner' })).toMatchObject({ sets: 3 });
    expect(startSets({ goal: 'muscle', level: 'advanced' })).toBe(3);
  });
  it('scales the weekly volume targets by goal and experience', () => {
    expect(volumeScale({ goal: 'muscle', level: 'intermediate' })).toBe(1);
    const s = [sess('2026-11-20', [ex('bench-press', sets(8, 8, 60))])];
    const generic = analyze(s, TODAY).muscles.find(m => m.id === 'chest')!;
    const beginner = analyze(s, TODAY, volumeScale({ goal: 'muscle', level: 'beginner' })).muscles.find(m => m.id === 'chest')!;
    expect(generic.target).toEqual([10, 20]);
    expect(beginner.target[1]).toBeLessThan(generic.target[1]);
    expect(beginner.status).toBe('good');   // 8 sets is fine for a beginner but low on the generic range
    expect(generic.status).toBe('low');
  });
  it('recommends a routine for the place, days and goal', () => {
    const r = (goal: 'muscle' | 'strength' | 'fat_loss' | 'fitness', days: number, level: 'beginner' | 'intermediate' | 'advanced', place: 'gym' | 'home') => recommend({ goal, days, level }, place);
    expect(r('muscle', 4, 'intermediate', 'gym').template.id).toBe('upper-lower');
    expect(r('muscle', 6, 'advanced', 'gym').template.id).toBe('ppl');
    expect(r('strength', 3, 'intermediate', 'gym').template.id).toBe('full-body');
    expect(r('muscle', 3, 'intermediate', 'gym').template.id).toBe('ppl');
    expect(r('muscle', 3, 'beginner', 'home').template.id).toBe('home-dumbbell');
    expect(r('muscle', 5, 'intermediate', 'home').template.id).toBe('home-bodyweight');
    for (const g of ['muscle', 'strength', 'fat_loss', 'fitness'] as const) for (const lv of ['beginner', 'advanced'] as const) for (const d of [2, 3, 4, 5, 6]) for (const pl of ['gym', 'home'] as const) {
      const rec = r(g, d, lv, pl);
      expect(A.validateRoutine({ name: rec.name, days: rec.days })).toBeNull();
      for (const day of rec.days) for (const id of day.exercises) expect(EXERCISE_BY_ID.has(id) && (pl === 'gym' || fitsPlace(EXERCISE_BY_ID.get(id)!, 'home')), `${g}/${d}/${lv}/${pl}/${id}`).toBe(true);
    }
  });
  it('fat-loss and fitness end each day with skipping; beginners get at most 5 lifts', () => {
    const fat = recommend({ goal: 'fat_loss', days: 4, level: 'intermediate' }, 'gym');
    expect(fat.days.every(d => d.exercises.at(-1) === 'skipping')).toBe(true);
    expect(recommend({ goal: 'muscle', days: 4, level: 'intermediate' }, 'gym').days.some(d => d.exercises.includes('skipping'))).toBe(false);
    const beg = recommend({ goal: 'muscle', days: 5, level: 'beginner' }, 'gym');
    expect(beg.days.every(d => d.exercises.length <= 5)).toBe(true);
    expect(GOALS.strength.rest).toMatch(/minutes/);
  });
});

describe('finishing a workout ticks the habit', () => {
  beforeEach(() => { dev.engine.upsert('profiles', USER, {}, PROFILE); });

  it('creates a Workout habit on the first finished workout and ticks that day', () => {
    expect(habits()).toHaveLength(0);
    const s = A.startWorkout(ctx(), { title: 'Push', exercises: [{ ex: 'bench-press', sets: [] }] });
    A.saveWorkoutLog(ctx(), s.id, [{ ex: 'bench-press', sets: sets(3, 8, 60) }]);
    expect(A.finishWorkout(ctx(), s.id)).toMatchObject({ habit: 'Workout', created: true });
    const h = habits()[0]!;
    expect(h).toMatchObject({ name: 'Workout', category: 'fitness', icon: 'dumbbell', frequency_type: 'weekly_target' });
    expect(tick(h.id, TODAY)).toMatchObject({ status: 'done', note: 'Logged from a workout' });
    expect(A.workoutPrefs(ctx()).habitId).toBe(h.id);
    done(TODAY, 'back-squat');
    expect(habits()).toHaveLength(1);
  });
  it('uses an existing habit that looks like a workout instead of making a new one', () => {
    const gym = A.createHabit(ctx(), { name: 'Gym session', category: 'fitness', icon: 'dumbbell', frequency_type: 'daily' });
    A.createHabit(ctx(), { name: 'Read', category: 'learning', icon: 'sparkles', frequency_type: 'daily' });
    done('2026-11-21');
    expect(habits().map(h => h.name).sort()).toEqual(['Gym session', 'Read']);
    expect(tick(gym.id, '2026-11-21')).not.toBeNull();
  });
  it('a back-dated workout ticks that day, not today, and never falls before the habit start date', () => {
    done('2026-11-10');
    const h = habits()[0]!;
    expect(tick(h.id, '2026-11-10')).not.toBeNull();
    expect(tick(h.id, TODAY)).toBeNull();
    expect(h.start_date <= '2026-11-10').toBe(true);
  });
  it('removes the tick when the workout is deleted or reopened, unless another workout that day remains', () => {
    const a = done(TODAY), b = done(TODAY, 'back-squat');
    const h = habits()[0]!;
    A.deleteWorkout(ctx(), a.id);
    expect(tick(h.id, TODAY)).not.toBeNull();
    A.reopenWorkout(ctx(), b.id);
    expect(tick(h.id, TODAY)).toBeNull();
    A.finishWorkout(ctx(), b.id);
    expect(tick(h.id, TODAY)).not.toBeNull();
    A.deleteWorkout(ctx(), b.id);
    expect(tick(h.id, TODAY)).toBeNull();
  });
  it('never removes a tick you made yourself', () => {
    const h = A.createHabit(ctx(), { name: 'Workout', category: 'fitness', icon: 'dumbbell', frequency_type: 'daily' });
    A.setCompletion(ctx(), h, TODAY, { status: 'done' });
    const s = done(TODAY);
    expect(tick(h.id, TODAY)!.note).toBeNull();
    A.deleteWorkout(ctx(), s.id);
    expect(tick(h.id, TODAY)).not.toBeNull();
  });
  it('turns a skipped day into done when you worked out', () => {
    const h = A.createHabit(ctx(), { name: 'Workout', category: 'fitness', icon: 'dumbbell', frequency_type: 'daily' });
    A.skipHabit(ctx(), h, TODAY);
    done(TODAY);
    expect(tick(h.id, TODAY)!.status).toBe('done');
  });
  it('moving a finished workout to another day moves the tick', () => {
    const s = done(TODAY);
    const h = habits()[0]!;
    A.moveWorkout(ctx(), s.id, '2026-11-18');
    expect(dev.engine.get('workout_sessions', s.id)!.local_date).toBe('2026-11-18');
    expect(tick(h.id, TODAY)).toBeNull();
    expect(tick(h.id, '2026-11-18')).not.toBeNull();
    A.moveWorkout(ctx(), s.id, '2026-12-25');                 // the future is refused
    A.moveWorkout(ctx(), s.id, 'not a date');
    expect(dev.engine.get('workout_sessions', s.id)!.local_date).toBe('2026-11-18');
  });
  it('can be turned off, or pointed at a habit you choose; archived habits are ignored', () => {
    A.setWorkoutPrefs(ctx(), { habit_id: 'off' });
    done(TODAY);
    expect(habits()).toHaveLength(0);
    const mine = A.createHabit(ctx(), { name: 'Move', category: 'fitness', icon: 'dumbbell', frequency_type: 'daily' });
    A.setWorkoutPrefs(ctx(), { habit_id: mine.id });
    done('2026-11-21');
    expect(tick(mine.id, '2026-11-21')).not.toBeNull();
    A.archiveHabit(ctx(), mine.id);
    done('2026-11-20');
    expect(habits().map(h => h.name)).toEqual(['Workout']);
  });
  it('a workout cannot be started in the future', () => {
    expect(A.startWorkout(ctx(), { title: 'x', date: '2027-01-01' }).local_date).toBe(TODAY);
  });
});

describe('export and import', () => {
  it('imports workouts for a new owner, relinks routines and rewrites the XP key', () => {
    const OLD = '11111111-1111-4111-8111-111111111111', NEW = '22222222-2222-4222-8222-222222222222';
    const meta = { user_id: OLD, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', version: 2, deleted_at: null };
    const R = 'aaaaaaaa-0000-4000-8000-0000000000a1', S = 'bbbbbbbb-0000-4000-8000-0000000000b1';
    const json = buildJson({
      workout_routines: [{ ...meta, id: R, name: 'PPL', active: true, days: { days: [{ key: 'push', name: 'Push', exercises: ['bench-press'] }] } }],
      workout_sessions: [
        { ...meta, id: S, local_date: '2026-11-01', title: 'Push', routine_id: R, day_key: 'push', log: { exercises: [{ ex: 'bench-press', sets: [{ reps: 5, kg: 60 }] }] }, note: null, duration_min: 40, finished_at: '2026-11-01T10:00:00Z' },
        { ...meta, id: 'cccccccc-0000-4000-8000-0000000000c1', local_date: '2026-11-02', title: 'Orphan', routine_id: 'dddddddd-0000-4000-8000-0000000000d1', day_key: null, log: {}, note: null, duration_min: null, finished_at: null },
      ],
      xp_events: [{ ...meta, id: 'eeeeeeee-0000-4000-8000-0000000000e1', event_key: `workout:${S}`, kind: 'workout', xp: 20, local_date: '2026-11-01' }],
    }, { exportedAt: '2026-11-22T00:00:00Z' });
    const plan = planImport(json, NEW);
    expect(plan.counts).toMatchObject({ workout_routines: 1, workout_sessions: 2, xp_events: 1 });
    const routine = plan.items.find(i => i.table === 'workout_routines')!;
    const session = plan.items.find(i => i.table === 'workout_sessions' && i.fields.title === 'Push')!;
    const orphan = plan.items.find(i => i.table === 'workout_sessions' && i.fields.title === 'Orphan')!;
    expect(session.fields.routine_id).toBe(routine.id);
    expect(orphan.fields.routine_id).toBeNull();
    expect(plan.items.findIndex(i => i === routine)).toBeLessThan(plan.items.findIndex(i => i === session));
    const xpItem = plan.items.find(i => i.table === 'xp_events')!;
    expect(xpItem.fields.event_key).toBe(`workout:${stableId(NEW, 'import', 'workout_sessions', S)}`);
    expect(session.id).toBe(stableId(NEW, 'import', 'workout_sessions', S));
  });
});

describe('IndexedDB upgrade for people who already use Daymark', () => {
  it('adds the workout stores to a version-1 database and keeps the old data', async () => {
    const user = 'upgrade-user';
    const old = await openDB(dbNameFor(user), 1, {
      upgrade(db) {
        for (const t of TABLES.filter(t => !t.startsWith('workout_'))) db.createObjectStore(t, { keyPath: 'id' });
        db.createObjectStore('mutations', { keyPath: 'key' }); db.createObjectStore('conflicts', { keyPath: 'id' });
        db.createObjectStore('meta'); db.createObjectStore('drafts');
      },
    });
    await old.put('habits', { id: 'h1', name: 'Read' });
    old.close();

    const st = new IdbStorage(user);
    const snap = await st.load();
    expect(snap.rows.habits).toEqual([{ id: 'h1', name: 'Read' }]);
    expect(snap.rows.workout_sessions).toEqual([]);
    await st.commit([{ type: 'putRow', table: 'workout_sessions', row: { id: 'w1', title: 'x' } }]);
    expect((await st.load()).rows.workout_sessions).toEqual([{ id: 'w1', title: 'x' }]);
    st.close();
  });
});

describe('a hand-made workout tick', () => {
  beforeEach(() => { dev.engine.upsert('profiles', USER, {}, PROFILE); });
  it('counts as done until it is unticked, then the plan comes back', () => {
    const h = A.createHabit(ctx(), { name: 'Workout', category: 'fitness', icon: 'dumbbell', frequency_type: 'daily' });
    expect(A.workoutHabitDone(ctx(), TODAY)).toBe(false);
    A.setCompletion(ctx(), h, TODAY, { status: 'done', value: h.target_value, note: null });
    expect(A.workoutHabitDone(ctx(), TODAY)).toBe(true);
    A.clearCompletion(ctx(), h.id, TODAY);
    expect(A.workoutHabitDone(ctx(), TODAY)).toBe(false);
    expect(habits()).toHaveLength(1);   // reading never creates or relinks a habit
  });
});

describe('weekly plan with chosen training and rest days', () => {
  const day = (key: string, name: string) => ({ key, name, exercises: ['bench-press'] });
  const PPL = [day('a', 'Push'), day('b', 'Pull'), day('c', 'Legs')];
  const sd = (id: string, date: string, key: string, finished = true) => ({ id, local_date: date, title: PPL.find(d => d.key === key)!.name, day_key: key, exercises: [], finished });

  it('reads saved days defensively and suggests spread-out days until chosen', () => {
    expect(parseWeekdays(undefined, 3)).toEqual({ weekdays: [1, 3, 5], saved: false });
    expect(parseWeekdays({ weekdays: [5, 1, 1, 9, 'x'] }, 3)).toEqual({ weekdays: [1, 5], saved: true });
    expect(suggestedWeekdays(4)).toEqual([1, 2, 4, 5]);
  });

  it('lays routine days onto the training days in order, continuing the rotation', () => {
    // 2026-11-23 is a Monday. Monday Push done; Wed and Fri are still ahead.
    const week = weekPlan([sd('1', '2026-11-23', 'a')], PPL, [1, 3, 5], '2026-11-24');
    expect(week.map(d => d.kind)).toEqual(['train', 'rest', 'train', 'rest', 'train', 'rest', 'rest']);
    expect(week[0]).toMatchObject({ done: true, label: 'Push' });
    expect(week[2]).toMatchObject({ label: 'Pull', done: false });
    expect(week[4]).toMatchObject({ label: 'Legs' });
  });

  it('flags a missed training day and keeps the rotation on the next one', () => {
    const week = weekPlan([], PPL, [1, 3, 5], '2026-11-26');   // Thursday, nothing logged
    expect(week[0]).toMatchObject({ missed: true });
    expect(week[2]).toMatchObject({ missed: true });
    expect(week[4]).toMatchObject({ label: 'Push', missed: false });   // Friday starts the rotation
  });

  it('knows rest days and the next session', () => {
    expect(isRestDay([1, 3, 5], true, '2026-11-24')).toBe(true);    // Tuesday
    expect(isRestDay([1, 3, 5], true, '2026-11-25')).toBe(false);   // Wednesday
    expect(isRestDay([1, 3, 5], false, '2026-11-24')).toBe(false);  // days not chosen yet
    expect(nextTraining([sd('1', '2026-11-23', 'a')], PPL, [1, 3, 5], '2026-11-24')).toEqual({ date: '2026-11-25', label: 'Pull' });
  });
});

describe('skincare routines tick their own habits', () => {
  beforeEach(() => { dev.engine.upsert('profiles', USER, {}, PROFILE); });
  it('creates a morning and a night habit once, ticks them, and records irritation in the note', () => {
    A.setSkincare(ctx(), { skin: 'dry', experience: 'new', since: TODAY });
    const { am, pm } = A.ensureSkincareHabits(ctx());
    expect(am.name).toBe('Morning skincare'); expect(pm.name).toBe('Night skincare');
    expect(A.ensureSkincareHabits(ctx()).am.id).toBe(am.id);          // remembered, not duplicated
    expect(habits()).toHaveLength(2);
    A.logSkincare(ctx(), 'pm', TODAY, 'irritated');
    const c = dev.engine.rows('habit_completions').find(x => x.habit_id === pm.id && x.local_date === TODAY)!;
    expect(c.status).toBe('done'); expect(c.note).toBe('Skin irritated');
    A.logSkincare(ctx(), 'pm', TODAY, 'none');
    expect(dev.engine.rows('habit_completions').some(x => x.habit_id === pm.id && x.local_date === TODAY && !x.deleted_at)).toBe(false);
    expect(A.skincarePrefs(ctx())).toMatchObject({ skin: 'dry', experience: 'new', configured: true, amHabit: am.id });
  });
});
