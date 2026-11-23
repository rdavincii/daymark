/**
 * What the person is training for. A goal, how many days a week and their experience turn the
 * generic rules in analysis.ts into something specific: rep ranges, set counts, weekly volume
 * targets, rest times and which template to start from.
 *
 * Like the rest of the workout feature these are common rules of thumb, not medical advice.
 */
import { EXERCISE_BY_ID, TEMPLATES, type ExerciseDef, type Place, type RoutineDay, type RoutineTemplate } from './catalog';

export type Goal = 'muscle' | 'strength' | 'fat_loss' | 'fitness';
export type Level = 'beginner' | 'intermediate' | 'advanced';
export interface WorkoutPlan { goal: Goal; days: number; level: Level }

export const DEFAULT_PLAN: WorkoutPlan = { goal: 'muscle', days: 3, level: 'beginner' };

export interface GoalDef {
  label: string;
  blurb: string;
  /** Working sets per exercise. */
  sets: number;
  rest: string;
  /** Multiplies the weekly sets a muscle is expected to get. */
  volume: number;
  /** Add a skipping finisher to every day. */
  finisher: boolean;
  tips: string[];
}

export const GOALS: Record<Goal, GoalDef> = {
  muscle: {
    label: 'Build muscle', blurb: 'Moderate weights, 8–12 reps, plenty of weekly sets.', sets: 3, rest: '60–90 seconds', volume: 1, finisher: false,
    tips: ['Stop each set about 1–2 reps before you cannot do another.', 'Eat enough protein and sleep 7+ hours; that is where the growth happens.'],
  },
  strength: {
    label: 'Get stronger', blurb: 'Heavier weights, 3–6 reps on the big lifts, longer rests.', sets: 4, rest: '2–3 minutes', volume: 0.7, finisher: false,
    tips: ['Keep form strict; add weight only when every rep is clean.', 'Fewer exercises, done heavy, beat lots of exercises done tired.'],
  },
  fat_loss: {
    label: 'Lose fat, keep muscle', blurb: 'Keep lifting to hold your muscle, shorter rests, skipping to finish.', sets: 3, rest: '45–60 seconds', volume: 0.85, finisher: true,
    tips: ['Keep the weights as heavy as you can; that tells your body to keep the muscle.', 'Daily steps and a modest calorie deficit do most of the fat loss.'],
  },
  fitness: {
    label: 'General fitness', blurb: 'Whole-body work at 10–15 reps with skipping to build stamina.', sets: 3, rest: '45–60 seconds', volume: 0.7, finisher: true,
    tips: ['Consistency beats intensity. Three steady weeks beat one heroic one.', 'Move a little every day, even a walk on rest days.'],
  },
};

export const LEVELS: Record<Level, { label: string; blurb: string; volume: number }> = {
  beginner: { label: 'Beginner', blurb: 'New, or under 6 months of regular training.', volume: 0.7 },
  intermediate: { label: 'Intermediate', blurb: '6 months to 2 years of regular training.', volume: 1 },
  advanced: { label: 'Advanced', blurb: 'More than 2 years of consistent training.', volume: 1.15 },
};

export const GOAL_IDS = Object.keys(GOALS) as Goal[];
export const LEVEL_IDS = Object.keys(LEVELS) as Level[];

/** The weekly set targets are multiplied by this (goal x experience). */
export const volumeScale = (p: Pick<WorkoutPlan, 'goal' | 'level'>) => GOALS[p.goal].volume * LEVELS[p.level].volume;

/** Weekly set range for a muscle after the goal/experience scale; with scale 1 the ranges are unchanged. */
export const scaledTarget = (t: readonly [number, number], scale: number): [number, number] =>
  [Math.max(1, Math.round(t[0] * scale)), Math.max(2, Math.round(t[1] * scale))];

/** Sets to start a new exercise with. Beginners start lighter. */
export const startSets = (p: Pick<WorkoutPlan, 'goal' | 'level'>) => (p.level === 'beginner' ? Math.min(3, GOALS[p.goal].sets) : GOALS[p.goal].sets);

/** The rep range for an exercise under a goal. Bodyweight and timed exercises keep their own range. */
export function repRange(def: ExerciseDef | null, goal: Goal): [number, number] {
  const base: [number, number] = def ? [def.reps[0], def.reps[1]] : [8, 12];
  if (!def || def.unit === 'sec' || def.step === 0) return base;
  if (goal === 'strength') return def.compound ? [3, 6] : [6, 10];
  if (base[1] <= 6) return base;            // already a heavy-low-rep lift (deadlift)
  if (goal === 'fat_loss') return def.compound ? [8, 12] : [12, 15];
  if (goal === 'fitness') return def.compound ? [10, 15] : [12, 20];
  return base;
}

/** Read the saved plan defensively: it lives in the profile's JSON, which the server only size-checks. */
export function parsePlan(raw: unknown): { plan: WorkoutPlan; configured: boolean; habitId: string | null; habitOff: boolean } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const goal = GOAL_IDS.includes(r.goal as Goal) ? (r.goal as Goal) : null;
  const level = LEVEL_IDS.includes(r.level as Level) ? (r.level as Level) : null;
  const days = typeof r.days === 'number' && Number.isInteger(r.days) && r.days >= 1 && r.days <= 7 ? r.days : null;
  const habit = typeof r.habit_id === 'string' ? r.habit_id : null;
  return {
    plan: { goal: goal ?? DEFAULT_PLAN.goal, level: level ?? DEFAULT_PLAN.level, days: days ?? DEFAULT_PLAN.days },
    configured: !!(goal && level && days),
    habitId: habit && habit !== 'off' ? habit : null,
    habitOff: habit === 'off',
  };
}

// ---------------------------------------------------------------------------
// Which routine fits this person
// ---------------------------------------------------------------------------
export interface Recommendation { template: RoutineTemplate; name: string; days: RoutineDay[]; why: string[] }

function templateId(p: WorkoutPlan, place: Place): string {
  if (place === 'home') return p.days <= 3 ? 'home-dumbbell' : p.days === 4 ? 'home-upper-lower' : 'home-bodyweight';
  if (p.days <= 2) return 'full-body';
  if (p.days === 3) return p.goal === 'muscle' && p.level !== 'beginner' ? 'ppl' : 'full-body';
  if (p.days === 4) return 'upper-lower';
  if (p.days === 5) return 'body-part';
  return 'ppl';
}

export function recommend(p: WorkoutPlan, place: Place): Recommendation {
  const template = TEMPLATES.find(t => t.id === templateId(p, place))!;
  const g = GOALS[p.goal];
  // Beginners get shorter sessions; fat-loss and fitness goals finish each day with skipping.
  const days = template.days.map(d => {
    let exercises = p.level === 'beginner' ? d.exercises.filter(id => id !== 'skipping').slice(0, 5) : [...d.exercises];
    if (g.finisher && EXERCISE_BY_ID.has('skipping') && !exercises.includes('skipping')) exercises = [...exercises, 'skipping'];
    return { ...d, exercises };
  });
  const rotation = template.days.length;
  const why = [
    `${p.days} day${p.days === 1 ? '' : 's'} a week suits ${template.name.toLowerCase()}${p.days > rotation ? ', repeating the rotation' : ''}.`,
    `For "${g.label.toLowerCase()}" aim for ${startSets(p)} sets per exercise and rest ${g.rest} between sets.`,
    ...(p.level === 'beginner' ? ['Sessions are kept to about 5 exercises so you can recover and learn good form.'] : []),
    ...(g.finisher ? ['Each day ends with skipping to build stamina.'] : []),
  ];
  return { template, name: `${template.name} · ${g.label}`, days, why };
}
