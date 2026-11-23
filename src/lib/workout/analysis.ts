/**
 * Workout analysis: muscle rotation, depth analysis and set/rep/weight suggestions.
 * Pure functions over plain data so the rules are easy to read and test.
 *
 * How sets are counted: every logged set with at least one rep is a working set (there is no
 * warm-up flag). A set counts as 1 for the exercise's primary muscle and 0.5 for each secondary
 * muscle, so a bench press also credits shoulders and triceps. "A week" is the rolling 7 days
 * ending today, which avoids the weekly total looking empty every Monday.
 */
import { addDays, diffDays, type LocalDate } from '@/lib/dates';
import {
  EXERCISE_BY_ID, MUSCLES, MUSCLE_BY_ID, GROUP_LABEL, dayMuscles, isMuscleId,
  type ExerciseDef, type FocusGroup, type MuscleId, type RepUnit, type RoutineDay,
} from './catalog';
import { repRange, scaledTarget, startSets, volumeScale, type WorkoutPlan } from './goals';

export interface WorkoutSet { reps: number; kg: number }
export interface LoggedExercise {
  /** A library id, or `custom:<name>` for an exercise the user typed in. */
  ex: string;
  name?: string;
  primary?: MuscleId;
  secondary?: MuscleId[];
  sets: WorkoutSet[];
}
export interface SessionData {
  id: string; local_date: LocalDate; title: string; day_key: string | null; exercises: LoggedExercise[]; finished: boolean;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const roundKg = (x: number) => Math.round(x * 4) / 4;

// ---------------------------------------------------------------------------
// Reading stored data. The log is a JSON column the server only size-checks, so treat it as untrusted.
// ---------------------------------------------------------------------------
const bounded = (v: unknown, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null);

export function parseLog(log: unknown): LoggedExercise[] {
  const list = (log as { exercises?: unknown } | null)?.exercises;
  if (!Array.isArray(list)) return [];
  const out: LoggedExercise[] = [];
  for (const raw of list.slice(0, 40)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.ex !== 'string' || !r.ex || r.ex.length > 80) continue;
    const sets: WorkoutSet[] = [];
    if (Array.isArray(r.sets)) {
      for (const s of r.sets.slice(0, 30)) {
        const o = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
        const reps = bounded(o.reps, 1000), kg = bounded(o.kg, 1000);
        if (reps !== null && kg !== null && Number.isInteger(reps)) sets.push({ reps, kg });
      }
    }
    const e: LoggedExercise = { ex: r.ex, sets };
    if (typeof r.name === 'string') e.name = r.name.slice(0, 60);
    if (isMuscleId(r.primary)) e.primary = r.primary;
    if (Array.isArray(r.secondary)) e.secondary = r.secondary.filter(isMuscleId).slice(0, 6);
    out.push(e);
  }
  return out;
}

export function parseRoutineDays(days: unknown): RoutineDay[] {
  const list = (days as { days?: unknown } | null)?.days;
  if (!Array.isArray(list)) return [];
  const out: RoutineDay[] = [];
  for (const raw of list.slice(0, 7)) {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    if (typeof r.key !== 'string' || typeof r.name !== 'string' || !r.key || !r.name) continue;
    const exercises = Array.isArray(r.exercises) ? r.exercises.filter((x): x is string => typeof x === 'string' && EXERCISE_BY_ID.has(x)).slice(0, 20) : [];
    out.push({ key: r.key.slice(0, 40), name: r.name.slice(0, 40), exercises });
  }
  return out;
}

export interface Resolved { id: string; name: string; primary: MuscleId; secondary: readonly MuscleId[]; def: ExerciseDef | null }

/** The muscles and name behind a logged exercise, or null if it can't be understood. */
export function resolve(e: Pick<LoggedExercise, 'ex' | 'name' | 'primary' | 'secondary'>): Resolved | null {
  const def = EXERCISE_BY_ID.get(e.ex);
  if (def) return { id: def.id, name: def.name, primary: def.primary, secondary: def.secondary, def };
  if (e.ex.startsWith('custom:') && e.primary) return { id: e.ex, name: e.name || e.ex.slice(7), primary: e.primary, secondary: e.secondary ?? [], def: null };
  return null;
}

export const customId = (name: string) => `custom:${name.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 60)}`;

const byDate = (a: SessionData, b: SessionData) => a.local_date.localeCompare(b.local_date) || a.id.localeCompare(b.id);

// ---------------------------------------------------------------------------
// Volume and recovery
// ---------------------------------------------------------------------------
export type MuscleSets = Record<MuscleId, number>;
const zero = (): MuscleSets => Object.fromEntries(MUSCLES.map(m => [m.id, 0])) as MuscleSets;

/** Weighted working sets per muscle for sessions dated from..to (inclusive). */
export function setsPerMuscle(sessions: readonly SessionData[], from: LocalDate, to: LocalDate): MuscleSets {
  const out = zero();
  for (const s of sessions) {
    if (s.local_date < from || s.local_date > to) continue;
    for (const e of s.exercises) {
      const r = resolve(e);
      if (!r) continue;
      const n = e.sets.filter(x => x.reps > 0).length;
      out[r.primary] += n;
      for (const m of r.secondary) out[m] += n * 0.5;
    }
  }
  return out;
}

/** The last day each muscle got at least one full set's worth of work (two secondary sets count). */
export function lastTrained(sessions: readonly SessionData[], today: LocalDate): Partial<Record<MuscleId, LocalDate>> {
  const out: Partial<Record<MuscleId, LocalDate>> = {};
  for (const s of [...sessions].sort(byDate)) {
    if (s.local_date > today) continue;
    const per = setsPerMuscle([s], s.local_date, s.local_date);
    for (const m of MUSCLES) if (per[m.id] >= 1) out[m.id] = s.local_date;
  }
  return out;
}

export function recovery(id: MuscleId, last: LocalDate | undefined, today: LocalDate): { daysSince: number | null; readyInDays: number } {
  if (!last) return { daysSince: null, readyInDays: 0 };
  const daysSince = Math.max(0, diffDays(today, last));
  const needed = Math.ceil(MUSCLE_BY_ID[id].recoveryHours / 24);
  return { daysSince, readyInDays: Math.max(0, needed - daysSince) };
}

// ---------------------------------------------------------------------------
// Depth analysis
// ---------------------------------------------------------------------------
export type VolumeStatus = 'none' | 'low' | 'good' | 'high';
export type Trend = 'up' | 'down' | 'flat';

export interface MuscleReport {
  id: MuscleId; label: string; group: FocusGroup;
  weekSets: number;
  /** Average weekly sets over the 3 weeks before this one. */
  avgSets: number;
  status: VolumeStatus; trend: Trend;
  target: readonly [number, number];
  daysSince: number | null; readyInDays: number;
  /** Not trained for 14+ days although the person is training regularly. */
  neglected: boolean;
}

export interface Insight { id: string; level: 'good' | 'info' | 'warn'; text: string }

export interface Analysis {
  muscles: MuscleReport[];
  sessions28: number;
  perWeek: number;
  /** Average weekly weighted sets over the last 28 days. */
  groups: Record<FocusGroup, number>;
  insights: Insight[];
  /** True once there is enough history (3+ sessions in 28 days) for balance advice to mean anything. */
  enough: boolean;
}

const names = (ids: MuscleId[]) => ids.map(i => MUSCLE_BY_ID[i].label.toLowerCase()).join(', ');

/** `scale` multiplies the weekly set targets (see volumeScale in goals.ts); 1 means the generic ranges. */
export function analyze(sessions: readonly SessionData[], today: LocalDate, scale = 1): Analysis {
  const past = sessions.filter(s => s.local_date <= today);
  const wk = setsPerMuscle(past, addDays(today, -6), today);
  const prior = setsPerMuscle(past, addDays(today, -27), addDays(today, -7));
  const last14 = setsPerMuscle(past, addDays(today, -13), today);
  const sessions28 = new Set(past.filter(s => s.local_date >= addDays(today, -27) && s.exercises.some(e => e.sets.some(x => x.reps > 0))).map(s => s.local_date)).size;
  const enough = sessions28 >= 3;
  const last = lastTrained(past, today);

  const muscles: MuscleReport[] = MUSCLES.map(m => {
    const weekSets = r2(wk[m.id]);
    const avgSets = r2(prior[m.id] / 3);
    const [lo, hi] = scaledTarget(m.weeklySets, scale);
    const status: VolumeStatus = weekSets === 0 ? 'none' : weekSets < lo ? 'low' : weekSets <= hi ? 'good' : 'high';
    const delta = weekSets - avgSets;
    const trend: Trend = Math.abs(delta) < Math.max(1.5, avgSets * 0.2) ? 'flat' : delta > 0 ? 'up' : 'down';
    const rec = recovery(m.id, last[m.id], today);
    return { id: m.id, label: m.label, group: m.group, weekSets, avgSets, status, trend, target: [lo, hi], ...rec, neglected: enough && last14[m.id] < 1 };
  });

  const groups: Record<FocusGroup, number> = { push: 0, pull: 0, legs: 0, core: 0 };
  const m28 = setsPerMuscle(past, addDays(today, -27), today);
  for (const m of MUSCLES) groups[m.group] += m28[m.id] / 4;
  for (const g of Object.keys(groups) as FocusGroup[]) groups[g] = r2(groups[g]);

  const insights: Insight[] = [];
  if (!enough) {
    insights.push({ id: 'need-data', level: 'info', text: 'Log three or more workouts in four weeks and Daymark will start checking balance, volume and neglected muscles.' });
  } else {
    const { push, pull, legs } = groups;
    const total = push + pull + legs;
    if (push > 0 && pull > 0) {
      const ratio = push / pull;
      if (ratio > 1.4) insights.push({ id: 'push-pull', level: 'warn', text: `You push about ${r2(ratio)}x more than you pull. Add sets of rows, pulldowns or face pulls to keep your shoulders happy.` });
      else if (ratio < 0.6) insights.push({ id: 'push-pull', level: 'info', text: `You pull about ${r2(1 / ratio)}x more than you push. A little more pressing would even it out.` });
      else insights.push({ id: 'push-pull', level: 'good', text: 'Push and pull volume are well balanced.' });
    } else if (push + pull > 0) {
      insights.push({ id: 'push-pull', level: 'warn', text: `You only train ${push > 0 ? 'pushing' : 'pulling'} muscles. Add the opposite side to stay balanced.` });
    }
    if (total >= 15 && legs / total < 0.25) insights.push({ id: 'legs', level: 'warn', text: `Legs are only ${Math.round((legs / total) * 100)}% of your volume. Aim for roughly a third.` });
    const neglected = muscles.filter(m => m.neglected).map(m => m.id);
    if (neglected.length) insights.push({ id: 'neglected', level: 'warn', text: `Not trained in 14+ days: ${names(neglected)}.` });
    const high = muscles.filter(m => m.status === 'high').map(m => m.id);
    if (high.length) insights.push({ id: 'high', level: 'info', text: `Above the usual weekly range: ${names(high)}. If progress has stalled there, trimming a set or two can help.` });
    const low = muscles.filter(m => m.status === 'low' && !m.neglected).map(m => m.id);
    if (low.length) insights.push({ id: 'low', level: 'info', text: `Below the usual weekly range: ${names(low)}. An extra set or two would help them progress.` });
    const perWeek = sessions28 / 4;
    insights.push(perWeek >= 3
      ? { id: 'freq', level: 'good', text: `You are averaging ${r2(perWeek)} workouts a week. Steady work.` }
      : { id: 'freq', level: 'info', text: `You are averaging ${r2(perWeek)} workouts a week. Three or more makes progress steadier.` });
    const days7 = new Set(past.filter(s => s.local_date >= addDays(today, -6) && s.exercises.some(e => e.sets.length)).map(s => s.local_date)).size;
    if (days7 >= 6) insights.push({ id: 'rest', level: 'warn', text: 'You trained 6 or more days this week. Plan a full rest day so you can recover.' });
  }

  return { muscles, sessions28, perWeek: r2(sessions28 / 4), groups, insights, enough };
}

// ---------------------------------------------------------------------------
// Rotation: what to train next
// ---------------------------------------------------------------------------
export interface Need { id: MuscleId; score: number; weekSets: number; readyInDays: number }

export interface NextWorkout {
  kind: 'rest' | 'routine' | 'freeform';
  title: string;
  focus: FocusGroup | null;
  day: RoutineDay | null;
  muscles: Need[];
  reasons: string[];
  /** When the routine's next day trains muscles that are still recovering, a better option. */
  swap: { title: string; focus: FocusGroup; muscles: Need[] } | null;
}

function needs(report: MuscleReport[]): Need[] {
  return report.map(r => {
    const mid = (r.target[0] + r.target[1]) / 2;
    const deficit = Math.max(0, mid - r.weekSets) / mid;
    const stale = Math.min(1, (r.daysSince ?? 7) / 7);
    const ready = r.readyInDays > 0 ? 0.15 : 1;
    return { id: r.id, score: r2((0.7 * deficit + 0.3 * stale) * ready), weekSets: r.weekSets, readyInDays: r.readyInDays };
  });
}

function bestGroup(all: Need[]): { focus: FocusGroup; muscles: Need[]; mean: number } {
  let best: { focus: FocusGroup; muscles: Need[]; mean: number } | null = null;
  for (const focus of ['push', 'pull', 'legs', 'core'] as FocusGroup[]) {
    const muscles = all.filter(n => MUSCLE_BY_ID[n.id].group === focus).sort((a, b) => b.score - a.score);
    const mean = muscles.reduce((s, n) => s + n.score, 0) / muscles.length;
    if (!best || mean > best.mean) best = { focus, muscles, mean };
  }
  return best!;
}

export function suggestNext(sessions: readonly SessionData[], days: readonly RoutineDay[], today: LocalDate, scale = 1): NextWorkout {
  const past = sessions.filter(s => s.local_date <= today).sort(byDate);
  const report = analyze(past, today, scale).muscles;
  const all = needs(report);
  const free = bestGroup(all);

  if (past.some(s => s.local_date === today && s.finished)) {
    return { kind: 'rest', title: 'Done for today', focus: null, day: null, muscles: [], reasons: ['You have already finished a workout today. Rest up.'], swap: null };
  }

  if (days.length) {
    const lastRoutine = [...past].reverse().find(s => s.day_key && days.some(d => d.key === s.day_key));
    const idx = lastRoutine ? (days.findIndex(d => d.key === lastRoutine.day_key) + 1) % days.length : 0;
    const day = days[idx]!;
    const targets = dayMuscles(day);
    const muscles = all.filter(n => targets.includes(n.id)).sort((a, b) => b.score - a.score);
    const recovering = muscles.filter(n => n.readyInDays > 0);
    const reasons = [lastRoutine ? `Next in your rotation after ${days.find(d => d.key === lastRoutine.day_key)!.name}.` : 'First day of your rotation.'];
    const clash = muscles.length > 0 && recovering.length / muscles.length > 0.5;
    if (clash) reasons.push(`${names(recovering.map(n => n.id))} still need${recovering.length === 1 ? 's' : ''} more recovery time.`);
    return {
      kind: 'routine', title: day.name, focus: null, day, muscles, reasons,
      swap: clash && free.mean > 0 ? { title: `${GROUP_LABEL[free.focus]} focus`, focus: free.focus, muscles: free.muscles } : null,
    };
  }

  const recent = past.filter(s => s.local_date >= addDays(today, -6)).length;
  if (free.mean < 0.1 && recent >= 3) {
    return { kind: 'rest', title: 'Rest day', focus: null, day: null, muscles: [], reasons: ['Everything is either still recovering or already at its weekly target.'], swap: null };
  }
  const top = free.muscles.filter(n => n.score > 0.1).slice(0, 4);
  const reasons = top.length
    ? [`${names(top.map(n => n.id))} ${top.length === 1 ? 'is' : 'are'} the most ready and the furthest behind this week.`]
    : ['Nothing stands out, so start with the basics.'];
  return { kind: 'freeform', title: `${GROUP_LABEL[free.focus]} day`, focus: free.focus, day: null, muscles: free.muscles, reasons, swap: null };
}

// ---------------------------------------------------------------------------
// Progression: sets, reps and weight for the next time
// ---------------------------------------------------------------------------
export interface Suggestion {
  tag: 'start' | 'add_rep' | 'add_weight' | 'hold' | 'deload' | 'harder';
  sets: number; reps: number; kg: number;
  unit: RepUnit;
  headline: string;
  reasons: string[];
  last: { date: LocalDate; kg: number; reps: number[] } | null;
}

/** `reps` are the sets at the top weight; `working` also counts sets within 80% of it (so light warm-up sets are left out). */
interface Occurrence { date: LocalDate; kg: number; reps: number[]; working: number }

function occurrences(exId: string, sessions: readonly SessionData[], today: LocalDate): Occurrence[] {
  const out: Occurrence[] = [];
  for (const s of [...sessions].sort(byDate)) {
    if (s.local_date > today) continue;
    for (const e of s.exercises) {
      if (e.ex !== exId) continue;
      const work = e.sets.filter(x => x.reps > 0);
      if (!work.length) continue;
      const kg = Math.max(...work.map(x => x.kg));
      out.push({ date: s.local_date, kg, reps: work.filter(x => Math.abs(x.kg - kg) < 0.01).map(x => x.reps), working: work.filter(x => x.kg >= kg * 0.8).length });
    }
  }
  return out;
}

/** Estimated one-rep max (Epley). Reps above 12 are capped because the formula drifts for high reps. */
export const estimate1RM = (kg: number, reps: number) => (reps <= 1 ? kg : kg * (1 + Math.min(reps, 12) / 30));

/**
 * Double progression: fill the rep range, then add weight and start again at the bottom.
 * `weekSets` is this muscle's weighted sets over the last 7 days, used to nudge the set count.
 */
export function suggestProgression(exId: string, sessions: readonly SessionData[], today: LocalDate, weekSets: number, plan?: Pick<WorkoutPlan, 'goal' | 'level'>): Suggestion {
  const res = resolve({ ex: exId, ...customHint(exId, sessions) });
  const def = res?.def ?? null;
  const [lo, hi] = plan ? repRange(def, plan.goal) : (def?.reps ?? [8, 12]);
  const first = plan ? startSets(plan) : 3;
  const unit: RepUnit = def?.unit ?? 'reps';
  const timed = unit === 'sec';
  const bump = timed ? 5 : 1;
  const amt = (n: number) => `${n} ${timed ? 'seconds' : 'reps'}`;
  const step = def?.step ?? 2.5;
  const hist = occurrences(exId, sessions, today);
  const lastOcc = hist[hist.length - 1];

  if (!lastOcc) {
    return {
      tag: 'start', sets: first, reps: hi, kg: 0, unit, last: null,
      headline: `Start with ${first} sets of ${lo}-${amt(hi)}`,
      reasons: [timed ? `No history yet. Work for ${lo}-${hi} seconds a set and rest about a minute between sets.` : `No history yet. Pick a weight you could lift about ${hi + 2} times, so ${hi} reps feels hard but clean.`],
    };
  }

  const n = Math.max(2, lastOcc.working);
  const minReps = Math.min(...lastOcc.reps);
  const kg = lastOcc.kg;
  const bodyweight = kg === 0 || step === 0;
  const inc = bodyweight ? 0 : Math.max(0.5, Math.min(step, Math.round(kg * 0.05 * 2) / 2));
  const last = { date: lastOcc.date, kg, reps: lastOcc.reps };
  const where = bodyweight ? '' : ` at ${kg} kg`;
  const lastLine = `Last time: ${lastOcc.reps.join(', ')} ${timed ? 'seconds' : 'reps'}${where}.`;

  let tag: Suggestion['tag'];
  let sets = n, reps: number, nextKg = kg, headline: string;
  const reasons: string[] = [lastLine];

  const three = hist.slice(-3);
  const stalled = !bodyweight && three.length === 3 && three.every(o => o.kg === kg)
    && three[2]!.reps.reduce((a, b) => a + b, 0) <= three[0]!.reps.reduce((a, b) => a + b, 0);

  if (bodyweight) {
    if (minReps >= hi) {
      tag = 'harder'; reps = lo; headline = 'Make it harder';
      reasons.push(`Every set reached ${amt(hi)}. Add weight, a harder variation or less rest, then restart near ${lo}.`);
    } else { tag = 'add_rep'; reps = Math.min(hi, minReps + bump); headline = `Aim for ${amt(reps)} on every set`; reasons.push(`Add ${timed ? '5 seconds' : 'a rep'} to your weakest set.`); }
  } else if (stalled) {
    tag = 'deload'; nextKg = roundKg(kg * 0.9); reps = hi; sets = Math.max(2, n - 1);
    headline = `Deload to ${nextKg} kg`;
    reasons.push('Same weight for 3 sessions without more reps. A lighter session often clears fatigue; then build back up.');
  } else if (minReps >= hi) {
    tag = 'add_weight'; nextKg = roundKg(kg + inc); reps = lo;
    headline = `Go up to ${nextKg} kg`;
    reasons.push(`Every set reached ${hi} reps. Add ${inc} kg and restart at ${lo} reps.`);
  } else if (minReps < lo) {
    const prev = hist[hist.length - 2];
    if (prev && prev.kg === kg && Math.min(...prev.reps) < lo) {
      tag = 'deload'; nextKg = roundKg(Math.max(0, kg - inc)); reps = lo; headline = `Drop to ${nextKg} kg`;
      reasons.push(`Reps were under ${lo} two sessions in a row. A slightly lighter weight lets you rebuild good reps.`);
    } else {
      tag = 'hold'; reps = lo; headline = `Stay at ${kg} kg and reach ${lo} reps`;
      reasons.push(`Reps dropped under ${lo}. Keep the weight and aim for ${lo}+ on every set before going up.`);
    }
  } else {
    tag = 'add_rep'; reps = Math.min(hi, minReps + 1); headline = `Aim for ${reps} reps on every set`;
    reasons.push(`You are inside the ${lo}-${hi} range. Beat last time by a rep; at ${hi} on every set, add weight.`);
  }

  const m = res ? MUSCLE_BY_ID[res.primary] : null;
  if (m && tag !== 'deload') {
    const tgt = scaledTarget(m.weeklySets, plan ? volumeScale(plan) : 1);
    if (weekSets < tgt[0] * 0.8 && sets < 5) { sets += 1; reasons.push(`${m.label} is at ${weekSets} of about ${tgt[0]} weekly sets. One extra set helps.`); }
    else if (weekSets > tgt[1] && (tag === 'hold' || stalled) && sets > 2) { sets -= 1; reasons.push(`${m.label} is above about ${tgt[1]} weekly sets. One fewer set may help you recover.`); }
  }

  return { tag, sets, reps, kg: nextKg, unit, headline, reasons, last };
}

/** Custom exercises carry their own muscles; find them from the most recent time they were logged. */
function customHint(exId: string, sessions: readonly SessionData[]): Pick<LoggedExercise, 'name' | 'primary' | 'secondary'> {
  if (!exId.startsWith('custom:')) return {};
  for (const s of [...sessions].sort(byDate).reverse()) for (const e of s.exercises) if (e.ex === exId && e.primary) return { name: e.name, primary: e.primary, secondary: e.secondary };
  return {};
}

// ---------------------------------------------------------------------------
// Strength trends
// ---------------------------------------------------------------------------
export interface ExerciseTrend { ex: string; name: string; sessions: number; latest: number; best: number; changePct: number | null; stalled: boolean }

/** Estimated 1RM per exercise: latest session vs the best before it (needs 2+ sessions). */
export function exerciseTrends(sessions: readonly SessionData[], today: LocalDate): ExerciseTrend[] {
  const byEx = new Map<string, { name: string; e1rm: number[] }>();
  for (const s of [...sessions].sort(byDate)) {
    if (s.local_date > today) continue;
    for (const e of s.exercises) {
      const r = resolve(e);
      const work = e.sets.filter(x => x.reps > 0 && x.kg > 0);
      if (!r || !work.length) continue;
      const best = Math.max(...work.map(x => estimate1RM(x.kg, x.reps)));
      const cur = byEx.get(e.ex) ?? { name: r.name, e1rm: [] };
      cur.e1rm.push(best);
      byEx.set(e.ex, cur);
    }
  }
  const out: ExerciseTrend[] = [];
  for (const [ex, v] of byEx) {
    if (v.e1rm.length < 2) continue;
    const latest = v.e1rm[v.e1rm.length - 1]!;
    const before = Math.max(...v.e1rm.slice(0, -1));
    const lastThree = v.e1rm.slice(-3);
    out.push({
      ex, name: v.name, sessions: v.e1rm.length, latest: r2(latest), best: r2(Math.max(before, latest)),
      changePct: before > 0 ? r2(((latest - before) / before) * 100) : null,
      stalled: lastThree.length === 3 && lastThree[2]! <= lastThree[0]!,
    });
  }
  return out.sort((a, b) => b.sessions - a.sessions);
}

export function sessionTotals(s: SessionData): { sets: number; volumeKg: number; exercises: number } {
  let sets = 0, volumeKg = 0, exercises = 0;
  for (const e of s.exercises) {
    const work = e.sets.filter(x => x.reps > 0);
    if (!work.length) continue;
    exercises++; sets += work.length;
    volumeKg += work.reduce((a, x) => a + x.reps * x.kg, 0);
  }
  return { sets, volumeKg: Math.round(volumeKg), exercises };
}
