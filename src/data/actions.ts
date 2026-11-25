/**
 * Everything the user can DO, as plain functions over the data engine. No React here, so
 * the rules (what earns XP, how recurring tasks roll forward, what a "delete" means) are
 * easy to test.
 */
import type { SyncEngine } from './engine';
import { uuid, stableId } from '@/lib/uuid';
import { IRRITATED_NOTE, parseSkincare } from '@/lib/skincare';
import {
  addDays, addMonths, endOfWeek, startOfWeek, weekdayOf, type LocalDate, type Weekday,
} from '@/lib/dates';
import {
  ACHIEVEMENTS, MIN_JOURNAL_CHARS, XP_VALUES, activeDays, earnedAchievementKeys, evaluateAward, keys as xpKey,
  levelForXp, levelTitle, type XpAward,
} from '@/lib/xp';
import { entryStreak, isScheduled, streaks, type Completion } from '@/lib/streaks';
import { toast } from '@/lib/toast';
import { parseLog, sessionTotals, type LoggedExercise } from '@/lib/workout/analysis';
import { parsePlan } from '@/lib/workout/goals';
import type { RoutineDay } from '@/lib/workout/catalog';
import type {
  DailyCheckin, GratitudeEntry, Habit, HabitCategory, FrequencyType, OnboardingState, Plan, PlanKind, Recurrence, WorkoutSession,
} from '@/types/db';

export interface Ctx {
  engine: SyncEngine;
  userId: string;
  today: LocalDate;
  weekStart: Weekday;
  gamification: boolean;
  weeklyGoalDays: number;
}

const nowIso = () => new Date().toISOString();
const clean = (s: string | null | undefined): string | null => { const t = (s ?? '').trim(); return t ? t : null; };

// ===========================================================================
// XP
// ===========================================================================
export function totalXp(ctx: Pick<Ctx, 'engine'>): number {
  return ctx.engine.rows('xp_events').reduce((s, e) => s + e.xp, 0);
}

export function awardXp(ctx: Ctx, award: XpAward): boolean {
  if (!ctx.gamification) return false;
  const ledger = ctx.engine.rows('xp_events');
  const ok = evaluateAward(award, ledger);
  if (!ok) return false;
  const xpBefore = ledger.reduce((s, e) => s + e.xp, 0);
  ctx.engine.upsert('xp_events', stableId(ctx.userId, 'xp', ok.event_key), {}, {
    event_key: ok.event_key, kind: ok.kind, xp: ok.xp, local_date: ok.local_date,
  });
  const before = levelForXp(xpBefore);
  const after = levelForXp(xpBefore + ok.xp);
  if (after > before) toast(`Level ${after}`, { kind: 'reward', detail: `You’re now a ${levelTitle(after)}.` });
  else toast(`+${ok.xp} XP`, { kind: 'reward', ms: 1600 });
  return true;
}

// ===========================================================================
// Habits
// ===========================================================================
export interface HabitInput {
  name: string;
  description?: string | null;
  category: HabitCategory;
  icon: string;
  color?: string | null;
  frequency_type: FrequencyType;
  weekdays?: number[];
  weekly_target?: number | null;
  target_value?: number | null;
  target_unit?: string | null;
  reminder_time?: string | null;
}

function habitFields(i: HabitInput) {
  const weekly = i.frequency_type === 'weekly_target';
  const wd = i.frequency_type === 'weekdays' ? [...new Set(i.weekdays ?? [])].sort() : [];
  const target = i.target_value && i.target_value > 0 ? i.target_value : null;
  return {
    name: i.name.trim(),
    description: clean(i.description),
    category: i.category,
    icon: i.icon,
    color: i.color ?? null,
    frequency_type: i.frequency_type,
    weekdays: wd,
    weekly_target: weekly ? Math.min(7, Math.max(1, i.weekly_target ?? 3)) : null,
    target_value: target,
    target_unit: target ? clean(i.target_unit) : null,
    reminder_time: i.reminder_time || null,
  };
}

export function validateHabit(i: HabitInput): string | null {
  const name = i.name.trim();
  if (!name) return 'Give your habit a name.';
  if (name.length > 80) return 'Keep the name under 80 characters.';
  if (i.frequency_type === 'weekdays' && (i.weekdays ?? []).length === 0) return 'Pick at least one day of the week.';
  if (i.target_value !== null && i.target_value !== undefined && !(i.target_value > 0)) return 'The daily target must be more than zero.';
  return null;
}

export function createHabit(ctx: Ctx, input: HabitInput): Habit {
  const existing = ctx.engine.rows('habits');
  const order = existing.reduce((m, h) => Math.max(m, h.sort_order), 0) + 1;
  return ctx.engine.upsert('habits', uuid(), {}, {
    ...habitFields(input), start_date: ctx.today, archived_at: null, sort_order: order,
  });
}

export function updateHabit(ctx: Ctx, id: string, input: HabitInput): void {
  ctx.engine.upsert('habits', id, habitFields(input));
}
export const archiveHabit = (ctx: Ctx, id: string) => ctx.engine.upsert('habits', id, { archived_at: nowIso() });
export const restoreHabit = (ctx: Ctx, id: string) => ctx.engine.upsert('habits', id, { archived_at: null });

/** Permanently delete a habit and its history (archiving is the gentle option and keeps history). */
export function deleteHabit(ctx: Ctx, id: string): void {
  for (const c of ctx.engine.rows('habit_completions')) if (c.habit_id === id) ctx.engine.remove('habit_completions', c.id);
  ctx.engine.remove('habits', id);
}

export const completionId = (ctx: Pick<Ctx, 'userId'>, habitId: string, date: LocalDate) => stableId(ctx.userId, 'completion', habitId, date);

export function completionsFor(engine: SyncEngine, habitId: string): Map<LocalDate, Completion & { id: string }> {
  const m = new Map<LocalDate, Completion & { id: string }>();
  for (const c of engine.rows('habit_completions')) if (c.habit_id === habitId) m.set(c.local_date, { id: c.id, status: c.status, value: c.value });
  return m;
}

export function setCompletion(ctx: Ctx, habit: Habit, date: LocalDate, input: { status: 'done' | 'skipped' | 'progress'; value?: number | null; note?: string | null }): void {
  const id = completionId(ctx, habit.id, date);
  ctx.engine.upsert('habit_completions', id,
    { status: input.status, value: input.value ?? null, note: clean(input.note), deleted_at: null },
    { habit_id: habit.id, local_date: date, status: input.status, value: null, note: null });
  if (input.status === 'done') {
    awardXp(ctx, { event_key: xpKey.habit(habit.id, date), kind: 'habit', xp: XP_VALUES.habit, local_date: date });
  }
  refreshAchievements(ctx);
}

export function clearCompletion(ctx: Ctx, habitId: string, date: LocalDate): void {
  const id = completionId(ctx, habitId, date);
  if (ctx.engine.get('habit_completions', id)) ctx.engine.remove('habit_completions', id);
}

/** One tap: done <-> not done. Numeric habits count as done at their target. */
export function toggleHabit(ctx: Ctx, habit: Habit, date: LocalDate): 'done' | 'cleared' {
  const cur = ctx.engine.get('habit_completions', completionId(ctx, habit.id, date));
  if (cur && !cur.deleted_at && cur.status === 'done') { clearCompletion(ctx, habit.id, date); return 'cleared'; }
  setCompletion(ctx, habit, date, { status: 'done', value: habit.target_value });
  return 'done';
}

/** Log a number for a numeric habit (e.g. 1.5 litres). Reaching the target completes it. */
export function logHabitValue(ctx: Ctx, habit: Habit, date: LocalDate, value: number): void {
  if (!(value > 0)) { clearCompletion(ctx, habit.id, date); return; }
  const target = habit.target_value;
  const status = target !== null && value >= target ? 'done' : 'progress';
  setCompletion(ctx, habit, date, { status, value });
}

export function skipHabit(ctx: Ctx, habit: Habit, date: LocalDate): void {
  setCompletion(ctx, habit, date, { status: 'skipped' });
}

// ===========================================================================
// Planner
// ===========================================================================
export interface PlanInput {
  title: string;
  notes?: string | null;
  kind: PlanKind;
  plan_date: LocalDate;
  all_day: boolean;
  start_time?: string | null;
  end_time?: string | null;
  priority: 0 | 1 | 2 | 3;
  category?: string | null;
  recurrence?: Recurrence | null;
  recurrence_until?: LocalDate | null;
}

export function validatePlan(i: PlanInput): string | null {
  const t = i.title.trim();
  if (!t) return 'Give it a title.';
  if (t.length > 200) return 'Keep the title under 200 characters.';
  if (!i.plan_date) return 'Pick a date.';
  if (!i.all_day && i.end_time && !i.start_time) return 'Add a start time, or remove the end time.';
  if (!i.all_day && i.start_time && i.end_time && i.end_time < i.start_time) return 'The end time is before the start time.';
  if (i.recurrence_until && i.recurrence_until < i.plan_date) return 'The repeat end date is before the start date.';
  return null;
}

function planFields(i: PlanInput) {
  return {
    title: i.title.trim(),
    notes: clean(i.notes),
    kind: i.kind,
    plan_date: i.plan_date,
    all_day: i.all_day,
    start_time: i.all_day ? null : i.start_time || null,
    end_time: i.all_day ? null : (i.start_time ? i.end_time || null : null),
    priority: i.priority,
    category: clean(i.category),
    recurrence: i.recurrence ?? null,
    recurrence_until: i.recurrence ? i.recurrence_until ?? null : null,
  };
}

export function addPlan(ctx: Ctx, input: PlanInput): Plan {
  const id = uuid();
  const f = planFields(input);
  return ctx.engine.upsert('plans', id, {}, { ...f, status: 'open', completed_at: null, series_id: f.recurrence ? id : null });
}

export function updatePlan(ctx: Ctx, id: string, input: PlanInput): void {
  const f = planFields(input);
  const cur = ctx.engine.get('plans', id);
  ctx.engine.upsert('plans', id, { ...f, series_id: f.recurrence ? (cur?.series_id ?? id) : cur?.series_id ?? null });
}

export const deletePlan = (ctx: Ctx, id: string) => ctx.engine.remove('plans', id);
export const reschedulePlan = (ctx: Ctx, id: string, date: LocalDate) => ctx.engine.upsert('plans', id, { plan_date: date });

export function nextOccurrence(date: LocalDate, rule: Recurrence): LocalDate {
  switch (rule) {
    case 'daily': return addDays(date, 1);
    case 'weekly': return addDays(date, 7);
    case 'monthly': return addMonths(date, 1);
    case 'weekdays': { let d = addDays(date, 1); while (weekdayOf(d) === 0 || weekdayOf(d) === 6) d = addDays(d, 1); return d; }
  }
}

/** Mark done / not done. Finishing a repeating task creates the next one (once, even across devices). */
export function setPlanDone(ctx: Ctx, plan: Plan, done: boolean): void {
  ctx.engine.upsert('plans', plan.id, { status: done ? 'done' : 'open', completed_at: done ? nowIso() : null });
  if (!done) return;
  awardXp(ctx, { event_key: xpKey.plan(plan.id), kind: 'plan', xp: XP_VALUES.plan, local_date: ctx.today });
  if (plan.recurrence) {
    const next = nextOccurrence(plan.plan_date, plan.recurrence);
    if (!plan.recurrence_until || next <= plan.recurrence_until) {
      const series = plan.series_id ?? plan.id;
      const nid = stableId(ctx.userId, 'plan-next', series, next);
      const existing = ctx.engine.get('plans', nid);
      if (!existing || existing.deleted_at) {
        ctx.engine.upsert('plans', nid, { deleted_at: null }, {
          title: plan.title, notes: plan.notes, kind: plan.kind, plan_date: next, all_day: plan.all_day,
          start_time: plan.start_time, end_time: plan.end_time, priority: plan.priority, category: plan.category,
          status: 'open', completed_at: null, recurrence: plan.recurrence, recurrence_until: plan.recurrence_until, series_id: series,
        });
      }
    }
  }
  refreshAchievements(ctx);
}

// ===========================================================================
// Gratitude
// ===========================================================================
export const GRATITUDE_FIELDS = ['grateful_1', 'grateful_2', 'grateful_3', 'person', 'happy_moment', 'learned', 'achievement', 'free_text'] as const;
export type GratitudeField = typeof GRATITUDE_FIELDS[number];

export const gratitudeId = (ctx: Pick<Ctx, 'userId'>, date: LocalDate) => stableId(ctx.userId, 'gratitude', date);
export const hasGratitudeContent = (g: Partial<GratitudeEntry> | undefined | null) => !!g && GRATITUDE_FIELDS.some(f => !!(g[f] ?? '').toString().trim());

export function saveGratitude(ctx: Ctx, date: LocalDate, patch: Partial<Record<GratitudeField, string | null>>): void {
  const id = gratitudeId(ctx, date);
  const norm: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(patch)) norm[k] = clean(v);
  const existing = ctx.engine.get('gratitude_entries', id);
  const merged = { ...(existing && !existing.deleted_at ? existing : {}), ...norm };

  if (!hasGratitudeContent(merged as Partial<GratitudeEntry>)) {
    if (existing && !existing.deleted_at) ctx.engine.remove('gratitude_entries', id);   // everything cleared = no entry for the day
    return;
  }
  ctx.engine.upsert('gratitude_entries', id, { ...norm, deleted_at: null }, {
    local_date: date, grateful_1: null, grateful_2: null, grateful_3: null, person: null, happy_moment: null, learned: null, achievement: null, free_text: null,
  });
  awardXp(ctx, { event_key: xpKey.gratitude(date), kind: 'gratitude', xp: XP_VALUES.gratitude, local_date: date });
  refreshAchievements(ctx);
}

export const deleteGratitude = (ctx: Ctx, date: LocalDate) => {
  const id = gratitudeId(ctx, date);
  if (ctx.engine.get('gratitude_entries', id)) ctx.engine.remove('gratitude_entries', id);
};

// ===========================================================================
// Journal
// ===========================================================================
export interface JournalInput { id?: string; date: LocalDate; title: string; body: string; mood: number | null }

/** Returns the saved entry's id, or null if there was nothing to save. */
export function saveJournal(ctx: Ctx, input: JournalInput): string | null {
  const title = input.title.trim(), body = input.body.trim();
  if (!title && !body) return null;
  const id = input.id ?? uuid();
  ctx.engine.upsert('journal_entries', id, { local_date: input.date, title, body: input.body.replace(/\s+$/, ''), mood: input.mood, deleted_at: null },
    { local_date: input.date, title: '', body: '', mood: null });
  if (body.length >= MIN_JOURNAL_CHARS) awardXp(ctx, { event_key: xpKey.journal(input.date), kind: 'journal', xp: XP_VALUES.journal, local_date: input.date });
  refreshAchievements(ctx);
  return id;
}
export const deleteJournal = (ctx: Ctx, id: string) => ctx.engine.remove('journal_entries', id);

// ===========================================================================
// Daily check-in (morning) and reflection (evening)
// ===========================================================================
export const checkinId = (ctx: Pick<Ctx, 'userId'>, date: LocalDate) => stableId(ctx.userId, 'checkin', date);
const CHECKIN_TEXT = ['morning_priority', 'morning_meaningful', 'morning_remember', 'evening_went_well', 'evening_improve', 'evening_tomorrow'] as const;

const checkinDefaults = {
  morning_mood: null, morning_priority: null, morning_meaningful: null, morning_remember: null, morning_completed_at: null,
  evening_mood: null, evening_went_well: null, evening_improve: null, evening_tomorrow: null, evening_completed_at: null,
};

export function saveCheckin(ctx: Ctx, date: LocalDate, patch: Partial<Pick<DailyCheckin, typeof CHECKIN_TEXT[number] | 'morning_mood' | 'evening_mood'>>): void {
  const norm: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) norm[k] = (CHECKIN_TEXT as readonly string[]).includes(k) ? clean(v as string | null) : v;
  ctx.engine.upsert('daily_checkins', checkinId(ctx, date), { ...norm, deleted_at: null }, { local_date: date, ...checkinDefaults });
}

/** Mark the morning check-in finished (earns XP once). Partial entries are fine: finishing is the user's choice. */
export function finishMorning(ctx: Ctx, date: LocalDate): void {
  ctx.engine.upsert('daily_checkins', checkinId(ctx, date), { morning_completed_at: nowIso(), deleted_at: null }, { local_date: date, ...checkinDefaults });
  awardXp(ctx, { event_key: xpKey.checkinMorning(date), kind: 'checkin_morning', xp: XP_VALUES.checkin_morning, local_date: date });
  refreshAchievements(ctx);
}
export function finishEvening(ctx: Ctx, date: LocalDate): void {
  ctx.engine.upsert('daily_checkins', checkinId(ctx, date), { evening_completed_at: nowIso(), deleted_at: null }, { local_date: date, ...checkinDefaults });
  awardXp(ctx, { event_key: xpKey.checkinEvening(date), kind: 'checkin_evening', xp: XP_VALUES.checkin_evening, local_date: date });
  refreshAchievements(ctx);
}

// ===========================================================================
// Workouts
// ===========================================================================
export interface RoutineInput { name: string; days: RoutineDay[] }

export function validateRoutine(i: RoutineInput): string | null {
  const name = i.name.trim();
  if (!name) return 'Give your routine a name.';
  if (name.length > 60) return 'Keep the name under 60 characters.';
  if (i.days.length === 0) return 'Add at least one day.';
  if (i.days.length > 7) return 'A routine can have up to 7 days.';
  if (i.days.some(d => !d.name.trim())) return 'Every day needs a name.';
  return null;
}

const routineDays = (days: RoutineDay[]) => ({
  days: days.map((d, i) => ({ key: d.key || `day${i + 1}`, name: d.name.trim().slice(0, 40), exercises: [...new Set(d.exercises)].slice(0, 20) })),
});

/** The first routine you create becomes the active one; later ones are switched on explicitly. */
export function createRoutine(ctx: Ctx, input: RoutineInput) {
  const first = ctx.engine.rows('workout_routines').length === 0;
  return ctx.engine.upsert('workout_routines', uuid(), {}, { name: input.name.trim(), active: first, days: routineDays(input.days) });
}
export function updateRoutine(ctx: Ctx, id: string, input: RoutineInput): void {
  ctx.engine.upsert('workout_routines', id, { name: input.name.trim(), days: routineDays(input.days) });
}
export function setActiveRoutine(ctx: Ctx, id: string): void {
  for (const r of ctx.engine.rows('workout_routines')) if (r.active !== (r.id === id)) ctx.engine.upsert('workout_routines', r.id, { active: r.id === id });
}
export const deleteRoutine = (ctx: Ctx, id: string) => ctx.engine.remove('workout_routines', id);

const SESSION_DEFAULTS = { local_date: '', title: '', routine_id: null, day_key: null, log: {}, note: null, duration_min: null, finished_at: null };

/** Keep only well-formed sets so the stored log is always something the analysis can read. */
function cleanExercises(list: LoggedExercise[]): LoggedExercise[] {
  return parseLog({ exercises: list }).map(e => ({ ...e, sets: e.sets.map(s => ({ reps: s.reps, kg: Math.round(s.kg * 100) / 100 })) }));
}

export function startWorkout(ctx: Ctx, input: { title: string; date?: LocalDate; routine_id?: string | null; day_key?: string | null; exercises?: LoggedExercise[] }): WorkoutSession {
  return ctx.engine.upsert('workout_sessions', uuid(), {}, {
    ...SESSION_DEFAULTS, local_date: input.date && input.date <= ctx.today ? input.date : ctx.today, title: input.title.trim().slice(0, 80) || 'Workout',
    routine_id: input.routine_id ?? null, day_key: input.day_key ?? null, log: { exercises: cleanExercises(input.exercises ?? []) },
  });
}

export function saveWorkoutLog(ctx: Ctx, id: string, exercises: LoggedExercise[], extra: { title?: string; note?: string | null } = {}): void {
  const patch: Record<string, unknown> = { log: { exercises: cleanExercises(exercises) } };
  if (extra.title !== undefined) patch.title = extra.title.trim().slice(0, 80) || 'Workout';
  if (extra.note !== undefined) patch.note = clean(extra.note);
  ctx.engine.upsert('workout_sessions', id, patch);
}

/**
 * Mark the workout finished. XP is awarded once per workout and only if at least one set was logged.
 * Also ticks the linked habit for the workout's date. Returns null if nothing could be finished.
 */
export function finishWorkout(ctx: Ctx, id: string, durationMin: number | null = null): { habit: string | null; created: boolean } | null {
  const s = ctx.engine.get('workout_sessions', id);
  if (!s || s.deleted_at) return null;
  const logged = sessionTotals(toSessionData(s)).sets > 0;
  if (!logged) return null;
  const mins = durationMin !== null && Number.isFinite(durationMin) ? Math.min(1440, Math.max(0, Math.round(durationMin))) : null;
  ctx.engine.upsert('workout_sessions', id, { finished_at: nowIso(), duration_min: mins });
  awardXp(ctx, { event_key: xpKey.workout(id), kind: 'workout', xp: XP_VALUES.workout, local_date: s.local_date });
  const tick = syncWorkoutHabit(ctx, [s.local_date]);
  refreshAchievements(ctx);
  return { habit: tick?.habit.name ?? null, created: tick?.created ?? false };
}

export function reopenWorkout(ctx: Ctx, id: string): void {
  const s = ctx.engine.get('workout_sessions', id);
  ctx.engine.upsert('workout_sessions', id, { finished_at: null });
  if (s) syncWorkoutHabit(ctx, [s.local_date]);
}

export function deleteWorkout(ctx: Ctx, id: string): void {
  const s = ctx.engine.get('workout_sessions', id);
  ctx.engine.remove('workout_sessions', id);
  if (s) syncWorkoutHabit(ctx, [s.local_date]);
}

/** Change the day a workout is logged for (never into the future). A finished workout moves its habit tick too. */
export function moveWorkout(ctx: Ctx, id: string, date: LocalDate): void {
  const s = ctx.engine.get('workout_sessions', id);
  if (!s || s.deleted_at || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date > ctx.today || date === s.local_date) return;
  ctx.engine.upsert('workout_sessions', id, { local_date: date });
  if (s.finished_at) syncWorkoutHabit(ctx, [s.local_date, date]);
}

// ---------------------------------------------------------------------------
// Workout plan (goal, days, level) and the habit that workouts tick off.
// Both live in the profile's `onboarding` JSON so they sync without a database change.
// ---------------------------------------------------------------------------
const WORKOUT_NOTE = 'Logged from a workout';
const WORKOUT_HABIT_NAME = /work\s?out|gym|exercise|training|lift/i;

export const workoutPrefs = (ctx: Pick<Ctx, 'engine' | 'userId'>) => parsePlan(ctx.engine.get('profiles', ctx.userId)?.onboarding?.workout);

export function setWorkoutPrefs(ctx: Ctx, patch: NonNullable<OnboardingState['workout']>): void {
  const p = ctx.engine.get('profiles', ctx.userId);
  if (!p) return;
  ctx.engine.upsert('profiles', ctx.userId, { onboarding: { ...p.onboarding, workout: { ...p.onboarding.workout, ...patch } } });
}

const liveHabit = (ctx: Ctx, id: string) => { const h = ctx.engine.get('habits', id); return h && !h.deleted_at && !h.archived_at ? h : null; };

/** The habit that workouts tick: the one you chose, else a habit that looks like "workout", else (if `create`) a new one. */
function workoutHabit(ctx: Ctx, create: boolean, date: LocalDate): Habit | null {
  const { habitId, habitOff, plan } = workoutPrefs(ctx);
  if (habitOff) return null;
  const linked = habitId ? liveHabit(ctx, habitId) : null;
  if (linked) return linked;
  let h = ctx.engine.rows('habits').find(x => !x.archived_at && WORKOUT_HABIT_NAME.test(x.name)) ?? null;
  if (!h && create) h = createHabit(ctx, { name: 'Workout', category: 'fitness', icon: 'dumbbell', frequency_type: 'weekly_target', weekly_target: plan.days });
  if (!h) return null;
  if (date < h.start_date) ctx.engine.upsert('habits', h.id, { start_date: date });   // a back-dated workout must not fall before the habit starts
  setWorkoutPrefs(ctx, { habit_id: h.id });
  return h;
}

/** Read-only: is the workout habit ticked done on this date? (Unlike workoutHabit it never creates or links anything.) */
export function workoutHabitDone(ctx: Ctx, date: LocalDate): boolean {
  const { habitId, habitOff } = workoutPrefs(ctx);
  if (habitOff) return false;
  const h = (habitId && liveHabit(ctx, habitId)) || ctx.engine.rows('habits').find(x => !x.archived_at && WORKOUT_HABIT_NAME.test(x.name));
  const c = h && ctx.engine.get('habit_completions', completionId(ctx, h.id, date));
  return !!c && !c.deleted_at && c.status === 'done';
}

const hasFinishedWorkout = (ctx: Ctx, date: LocalDate) =>
  ctx.engine.rows('workout_sessions').some(s => s.finished_at && s.local_date === date && sessionTotals(toSessionData(s)).sets > 0);

/**
 * Make the linked habit match the finished workouts on these dates: done when there is one, and
 * cleared again only if that tick came from a workout (a tick you made by hand is never touched).
 */
export function syncWorkoutHabit(ctx: Ctx, dates: LocalDate[]): { habit: Habit; created: boolean } | null {
  let out: { habit: Habit; created: boolean } | null = null;
  for (const date of new Set(dates)) {
    if (hasFinishedWorkout(ctx, date)) {
      const before = ctx.engine.rows('habits').length;
      const h = workoutHabit(ctx, true, date);
      if (!h) continue;
      const cur = ctx.engine.get('habit_completions', completionId(ctx, h.id, date));
      if (!cur || cur.deleted_at || cur.status !== 'done') setCompletion(ctx, h, date, { status: 'done', value: h.target_value, note: WORKOUT_NOTE });
      out = { habit: h, created: ctx.engine.rows('habits').length > before };
    } else {
      const h = workoutHabit(ctx, false, date);
      const cur = h && ctx.engine.get('habit_completions', completionId(ctx, h.id, date));
      if (h && cur && !cur.deleted_at && cur.note === WORKOUT_NOTE) clearCompletion(ctx, h.id, date);
    }
  }
  return out;
}

export function toSessionData(s: WorkoutSession) {
  return { id: s.id, local_date: s.local_date, title: s.title, day_key: s.day_key, exercises: parseLog(s.log), finished: !!s.finished_at };
}

// ===========================================================================
// Achievements and weekly goal
// ===========================================================================
export function datesWithGratitude(engine: SyncEngine): Set<LocalDate> {
  return new Set(engine.rows('gratitude_entries').filter(hasGratitudeContent).map(g => g.local_date));
}

export function refreshAchievements(ctx: Ctx): void {
  if (!ctx.gamification) return;
  const { engine, today } = ctx;
  const habits = engine.rows('habits');
  const comps = engine.rows('habit_completions');
  const done = comps.filter(c => c.status === 'done' && habits.some(h => h.id === c.habit_id));
  const byHabit = new Map<string, Map<LocalDate, Completion>>();
  for (const c of comps) {
    let m = byHabit.get(c.habit_id);
    if (!m) byHabit.set(c.habit_id, (m = new Map()));
    m.set(c.local_date, { status: c.status, value: c.value });
  }

  let bestDays = 0;
  for (const h of habits) {
    const s = streaks(h, byHabit.get(h.id) ?? new Map(), today, ctx.weekStart);
    if (s.unit === 'days') bestDays = Math.max(bestDays, s.best);
  }

  // a "perfect day": 3+ habits scheduled and every one done (today or yesterday)
  let perfect = false;
  for (const d of [today, addDays(today, -1)]) {
    const sched = habits.filter(h => !h.archived_at && h.frequency_type !== 'weekly_target' && isScheduled(h, d));
    if (sched.length >= 3 && sched.every(h => byHabit.get(h.id)?.get(d)?.status === 'done')) perfect = true;
  }

  const ws = startOfWeek(today, ctx.weekStart), we = endOfWeek(today, ctx.weekStart);
  const days = activeDays(done.map(c => c.local_date), ws, we);
  const weeklyMet = days >= ctx.weeklyGoalDays;
  if (weeklyMet) awardXp(ctx, { event_key: xpKey.weeklyGoal(ws), kind: 'weekly_goal', xp: XP_VALUES.weekly_goal, local_date: today });

  const grat = datesWithGratitude(engine);
  const checkins = engine.rows('daily_checkins').filter(c => c.morning_completed_at || c.evening_completed_at).length;
  const earned = earnedAchievementKeys({
    totalHabitCompletions: done.length,
    bestHabitStreakDays: bestDays,
    gratitudeCount: grat.size,
    gratitudeStreakBest: entryStreak(grat, today).best,
    journalCount: engine.rows('journal_entries').length,
    checkinsCompleted: checkins,
    hadPerfectDay: perfect,
    weeklyGoalMet: weeklyMet,
    level: levelForXp(totalXp(ctx)),
    workoutsFinished: engine.rows('workout_sessions').filter(s => s.finished_at && sessionTotals(toSessionData(s)).sets > 0).length,
  });

  const have = new Set(engine.rows('achievements').map(a => a.key));
  for (const key of earned) {
    if (have.has(key)) continue;
    engine.upsert('achievements', stableId(ctx.userId, 'achievement', key), {}, { key, earned_on: today });
    const def = ACHIEVEMENTS.find(a => a.key === key);
    if (def) toast(def.title, { kind: 'reward', detail: def.description });
  }
}


// ===========================================================================
// Skincare: settings live in the profile JSON; each routine ticks its own habit (morning / night)
// ===========================================================================
export const skincarePrefs = (ctx: Pick<Ctx, 'engine' | 'userId'>) => {
  const raw = ctx.engine.get('profiles', ctx.userId)?.onboarding?.skincare;
  return { ...parseSkincare(raw), amHabit: raw?.am_habit ?? null, pmHabit: raw?.pm_habit ?? null };
};

export function setSkincare(ctx: Ctx, patch: NonNullable<OnboardingState['skincare']>): void {
  const p = ctx.engine.get('profiles', ctx.userId);
  if (!p) return;
  ctx.engine.upsert('profiles', ctx.userId, { onboarding: { ...p.onboarding, skincare: { ...p.onboarding.skincare, ...patch } } });
}

/** The morning and night habits, created on first use and remembered by id. */
export function ensureSkincareHabits(ctx: Ctx): { am: Habit; pm: Habit } {
  const prefs = skincarePrefs(ctx);
  const make = (id: string | null, name: string, icon: string) => (id && liveHabit(ctx, id)) || createHabit(ctx, { name, category: 'health', icon, frequency_type: 'daily' });
  const am = make(prefs.amHabit, 'Morning skincare', 'sun');
  const pm = make(prefs.pmHabit, 'Night skincare', 'moon');
  if (am.id !== prefs.amHabit || pm.id !== prefs.pmHabit) setSkincare(ctx, { am_habit: am.id, pm_habit: pm.id });
  return { am, pm };
}

/** Mark a routine done (optionally noting irritated skin) or clear it. */
export function logSkincare(ctx: Ctx, period: 'am' | 'pm', date: LocalDate, state: 'done' | 'irritated' | 'none'): void {
  const h = ensureSkincareHabits(ctx)[period];
  if (state === 'none') { clearCompletion(ctx, h.id, date); return; }
  if (date < h.start_date) ctx.engine.upsert('habits', h.id, { start_date: date });
  setCompletion(ctx, h, date, { status: 'done', note: state === 'irritated' ? IRRITATED_NOTE : null });
}
