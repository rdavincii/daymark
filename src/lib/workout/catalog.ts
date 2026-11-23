/**
 * Static knowledge for the workout feature: the muscle groups, an exercise library and
 * ready-made routine templates. Pure data, no React.
 *
 * The numbers here (recovery time, weekly set targets, rep ranges) are common
 * evidence-informed rules of thumb, not medical advice. They are starting points the app
 * uses to make suggestions; real recovery varies with sleep, stress, age and experience.
 */

export type MuscleId =
  | 'chest' | 'shoulders' | 'rear_delts' | 'traps' | 'lats' | 'upper_back' | 'lower_back'
  | 'biceps' | 'triceps' | 'forearms' | 'abs' | 'obliques' | 'glutes' | 'quads' | 'hamstrings' | 'calves';

export type FocusGroup = 'push' | 'pull' | 'legs' | 'core';

export interface MuscleDef {
  id: MuscleId;
  label: string;
  group: FocusGroup;
  /** Hours before the muscle is generally ready for hard work again. */
  recoveryHours: number;
  /** Hard sets per rolling week: [enough to progress, upper end before diminishing returns]. */
  weeklySets: readonly [number, number];
}

export const MUSCLES: readonly MuscleDef[] = [
  { id: 'chest', label: 'Chest', group: 'push', recoveryHours: 60, weeklySets: [10, 20] },
  { id: 'shoulders', label: 'Shoulders', group: 'push', recoveryHours: 48, weeklySets: [8, 18] },
  { id: 'triceps', label: 'Triceps', group: 'push', recoveryHours: 48, weeklySets: [8, 16] },
  { id: 'lats', label: 'Lats', group: 'pull', recoveryHours: 60, weeklySets: [10, 20] },
  { id: 'upper_back', label: 'Upper back', group: 'pull', recoveryHours: 60, weeklySets: [10, 20] },
  { id: 'rear_delts', label: 'Rear delts', group: 'pull', recoveryHours: 48, weeklySets: [6, 14] },
  { id: 'traps', label: 'Traps', group: 'pull', recoveryHours: 48, weeklySets: [4, 12] },
  { id: 'biceps', label: 'Biceps', group: 'pull', recoveryHours: 48, weeklySets: [8, 16] },
  { id: 'forearms', label: 'Forearms', group: 'pull', recoveryHours: 24, weeklySets: [4, 12] },
  { id: 'lower_back', label: 'Lower back', group: 'pull', recoveryHours: 72, weeklySets: [4, 10] },
  { id: 'quads', label: 'Quads', group: 'legs', recoveryHours: 72, weeklySets: [10, 20] },
  { id: 'hamstrings', label: 'Hamstrings', group: 'legs', recoveryHours: 72, weeklySets: [8, 16] },
  { id: 'glutes', label: 'Glutes', group: 'legs', recoveryHours: 60, weeklySets: [8, 18] },
  { id: 'calves', label: 'Calves', group: 'legs', recoveryHours: 36, weeklySets: [8, 16] },
  { id: 'abs', label: 'Abs', group: 'core', recoveryHours: 24, weeklySets: [6, 16] },
  { id: 'obliques', label: 'Obliques', group: 'core', recoveryHours: 24, weeklySets: [4, 12] },
];

export const MUSCLE_BY_ID: Readonly<Record<MuscleId, MuscleDef>> = Object.fromEntries(MUSCLES.map(m => [m.id, m])) as Record<MuscleId, MuscleDef>;
export const isMuscleId = (v: unknown): v is MuscleId => typeof v === 'string' && v in MUSCLE_BY_ID;
export const muscleLabel = (id: MuscleId) => MUSCLE_BY_ID[id].label;

export const GROUP_LABEL: Record<FocusGroup, string> = { push: 'Push', pull: 'Pull', legs: 'Legs', core: 'Core' };

export type Equipment = 'barbell' | 'dumbbell' | 'machine' | 'cable' | 'bodyweight' | 'rope';

/** Where you train. Home only offers exercises you can do with a bar, dumbbells, a skipping rope or your own body. */
export type Place = 'gym' | 'home';
export const HOME_EQUIPMENT: readonly Equipment[] = ['bodyweight', 'dumbbell', 'rope'];
export const fitsPlace = (e: { equipment: Equipment }, place: Place) => place === 'gym' || HOME_EQUIPMENT.includes(e.equipment);

/** 'sec' exercises (skipping, planks) are logged in seconds in the reps box. */
export type RepUnit = 'reps' | 'sec';
export const amount = (n: number, unit: RepUnit) => (unit === 'sec' ? `${n}s` : `${n}`);

export interface ExerciseDef {
  id: string;
  name: string;
  primary: MuscleId;
  secondary: readonly MuscleId[];
  equipment: Equipment;
  compound: boolean;
  /** Double-progression range: add reps until the top of the range, then add weight. */
  reps: readonly [number, number];
  /** Smallest sensible weight jump in kg (0 = bodyweight, progress by reps/variation). */
  step: number;
  unit: RepUnit;
}

const ex = (id: string, name: string, primary: MuscleId, secondary: MuscleId[], equipment: Equipment, compound: boolean, reps: [number, number], step: number, unit: RepUnit = 'reps'): ExerciseDef =>
  ({ id, name, primary, secondary, equipment, compound, reps, step, unit });

export const EXERCISES: readonly ExerciseDef[] = [
  // chest
  ex('bench-press', 'Barbell bench press', 'chest', ['shoulders', 'triceps'], 'barbell', true, [5, 8], 2.5),
  ex('incline-db-press', 'Incline dumbbell press', 'chest', ['shoulders', 'triceps'], 'dumbbell', true, [8, 12], 2),
  ex('machine-chest-press', 'Machine chest press', 'chest', ['shoulders', 'triceps'], 'machine', true, [8, 12], 5),
  ex('push-up', 'Push-up', 'chest', ['shoulders', 'triceps'], 'bodyweight', true, [8, 20], 0),
  ex('cable-fly', 'Cable fly', 'chest', [], 'cable', false, [10, 15], 2.5),
  // shoulders
  ex('overhead-press', 'Overhead press', 'shoulders', ['triceps', 'traps'], 'barbell', true, [5, 8], 2.5),
  ex('db-shoulder-press', 'Dumbbell shoulder press', 'shoulders', ['triceps'], 'dumbbell', true, [8, 12], 2),
  ex('lateral-raise', 'Lateral raise', 'shoulders', [], 'dumbbell', false, [12, 20], 1),
  ex('face-pull', 'Face pull', 'rear_delts', ['upper_back', 'traps'], 'cable', false, [12, 20], 2.5),
  ex('rear-delt-fly', 'Rear delt fly', 'rear_delts', ['upper_back'], 'dumbbell', false, [12, 20], 1),
  // back
  ex('pull-up', 'Pull-up', 'lats', ['biceps', 'upper_back', 'forearms'], 'bodyweight', true, [5, 10], 0),
  ex('lat-pulldown', 'Lat pulldown', 'lats', ['biceps', 'upper_back'], 'cable', true, [8, 12], 2.5),
  ex('one-arm-row', 'One-arm dumbbell row', 'lats', ['upper_back', 'biceps'], 'dumbbell', true, [8, 12], 2),
  ex('barbell-row', 'Barbell row', 'upper_back', ['lats', 'biceps', 'lower_back'], 'barbell', true, [6, 10], 2.5),
  ex('seated-cable-row', 'Seated cable row', 'upper_back', ['lats', 'biceps'], 'cable', true, [8, 12], 2.5),
  ex('barbell-shrug', 'Barbell shrug', 'traps', ['forearms'], 'barbell', false, [8, 12], 5),
  ex('back-extension', 'Back extension', 'lower_back', ['glutes', 'hamstrings'], 'bodyweight', false, [10, 15], 0),
  // arms
  ex('barbell-curl', 'Barbell curl', 'biceps', ['forearms'], 'barbell', false, [8, 12], 2.5),
  ex('db-curl', 'Dumbbell curl', 'biceps', ['forearms'], 'dumbbell', false, [8, 12], 2),
  ex('hammer-curl', 'Hammer curl', 'biceps', ['forearms'], 'dumbbell', false, [8, 12], 2),
  ex('triceps-pushdown', 'Triceps pushdown', 'triceps', [], 'cable', false, [10, 15], 2.5),
  ex('skullcrusher', 'Skullcrusher', 'triceps', [], 'barbell', false, [8, 12], 2.5),
  ex('overhead-triceps-ext', 'Overhead triceps extension', 'triceps', [], 'cable', false, [10, 15], 2.5),
  ex('close-grip-bench', 'Close-grip bench press', 'triceps', ['chest', 'shoulders'], 'barbell', true, [6, 10], 2.5),
  ex('wrist-curl', 'Wrist curl', 'forearms', [], 'dumbbell', false, [12, 20], 1),
  // core
  ex('hanging-leg-raise', 'Hanging leg raise', 'abs', ['forearms'], 'bodyweight', false, [8, 15], 0),
  ex('cable-crunch', 'Cable crunch', 'abs', [], 'cable', false, [10, 15], 2.5),
  ex('ab-wheel', 'Ab wheel rollout', 'abs', ['shoulders'], 'bodyweight', false, [8, 15], 0),
  ex('russian-twist', 'Russian twist', 'obliques', ['abs'], 'bodyweight', false, [12, 20], 0),
  ex('cable-woodchop', 'Cable woodchop', 'obliques', ['abs'], 'cable', false, [10, 15], 2.5),
  // legs
  ex('back-squat', 'Back squat', 'quads', ['glutes', 'hamstrings', 'lower_back'], 'barbell', true, [5, 8], 5),
  ex('goblet-squat', 'Goblet squat', 'quads', ['glutes'], 'dumbbell', true, [8, 12], 2),
  ex('leg-press', 'Leg press', 'quads', ['glutes', 'hamstrings'], 'machine', true, [8, 12], 5),
  ex('leg-extension', 'Leg extension', 'quads', [], 'machine', false, [10, 15], 2.5),
  ex('bulgarian-split-squat', 'Bulgarian split squat', 'quads', ['glutes'], 'dumbbell', true, [8, 12], 2),
  ex('walking-lunge', 'Walking lunge', 'quads', ['glutes', 'hamstrings'], 'dumbbell', true, [8, 12], 2),
  ex('deadlift', 'Deadlift', 'hamstrings', ['glutes', 'lower_back', 'traps', 'forearms'], 'barbell', true, [3, 6], 5),
  ex('romanian-deadlift', 'Romanian deadlift', 'hamstrings', ['glutes', 'lower_back'], 'barbell', true, [6, 10], 5),
  ex('leg-curl', 'Leg curl', 'hamstrings', [], 'machine', false, [10, 15], 2.5),
  ex('hip-thrust', 'Hip thrust', 'glutes', ['hamstrings'], 'barbell', true, [8, 12], 5),
  ex('standing-calf-raise', 'Standing calf raise', 'calves', [], 'machine', false, [10, 20], 5),
  // home: bodyweight, dumbbells, bar and rope
  ex('db-floor-press', 'Dumbbell floor press', 'chest', ['shoulders', 'triceps'], 'dumbbell', true, [8, 12], 2),
  ex('diamond-push-up', 'Diamond push-up', 'triceps', ['chest', 'shoulders'], 'bodyweight', true, [6, 15], 0),
  ex('pike-push-up', 'Pike push-up', 'shoulders', ['triceps'], 'bodyweight', true, [6, 15], 0),
  ex('bench-dip', 'Bench dip', 'triceps', ['chest', 'shoulders'], 'bodyweight', false, [8, 20], 0),
  ex('db-overhead-ext', 'Dumbbell overhead triceps extension', 'triceps', [], 'dumbbell', false, [10, 15], 2),
  ex('chin-up', 'Chin-up', 'lats', ['biceps', 'upper_back', 'forearms'], 'bodyweight', true, [5, 10], 0),
  ex('db-bent-row', 'Bent-over dumbbell row', 'upper_back', ['lats', 'biceps', 'lower_back'], 'dumbbell', true, [8, 12], 2),
  ex('db-shrug', 'Dumbbell shrug', 'traps', ['forearms'], 'dumbbell', false, [10, 15], 2),
  ex('bodyweight-squat', 'Bodyweight squat', 'quads', ['glutes', 'hamstrings'], 'bodyweight', true, [15, 30], 0),
  ex('jump-squat', 'Jump squat', 'quads', ['glutes', 'calves'], 'bodyweight', true, [10, 20], 0),
  ex('reverse-lunge', 'Reverse lunge', 'quads', ['glutes', 'hamstrings'], 'bodyweight', true, [10, 20], 0),
  ex('single-leg-rdl', 'Single-leg dumbbell Romanian deadlift', 'hamstrings', ['glutes', 'lower_back'], 'dumbbell', true, [8, 12], 2),
  ex('glute-bridge', 'Glute bridge', 'glutes', ['hamstrings'], 'bodyweight', false, [12, 25], 0),
  ex('bodyweight-calf-raise', 'Single-leg calf raise', 'calves', [], 'bodyweight', false, [12, 25], 0),
  ex('crunch', 'Crunch', 'abs', [], 'bodyweight', false, [15, 30], 0),
  ex('bicycle-crunch', 'Bicycle crunch', 'obliques', ['abs'], 'bodyweight', false, [16, 30], 0),
  ex('plank', 'Plank', 'abs', ['obliques', 'shoulders'], 'bodyweight', false, [30, 90], 0, 'sec'),
  ex('side-plank', 'Side plank (each side)', 'obliques', ['abs'], 'bodyweight', false, [20, 60], 0, 'sec'),
  ex('skipping', 'Skipping (jump rope)', 'calves', ['shoulders', 'forearms'], 'rope', false, [60, 180], 0, 'sec'),
  ex('seated-calf-raise', 'Seated calf raise', 'calves', [], 'machine', false, [10, 20], 2.5),
];

export const EXERCISE_BY_ID: ReadonlyMap<string, ExerciseDef> = new Map(EXERCISES.map(e => [e.id, e]));

// ---------------------------------------------------------------------------
// Routine templates
// ---------------------------------------------------------------------------
export interface RoutineDay { key: string; name: string; exercises: string[] }
export interface RoutineTemplate { id: string; name: string; blurb: string; place: Place; days: RoutineDay[] }

const day = (key: string, name: string, exercises: string[]): RoutineDay => ({ key, name, exercises });

export const TEMPLATES: readonly RoutineTemplate[] = [
  {
    id: 'ppl', place: 'gym', name: 'Push / Pull / Legs', blurb: '3 days in rotation. Run it 3 or 6 days a week.',
    days: [
      day('push', 'Push', ['bench-press', 'overhead-press', 'incline-db-press', 'lateral-raise', 'triceps-pushdown']),
      day('pull', 'Pull', ['barbell-row', 'lat-pulldown', 'seated-cable-row', 'face-pull', 'db-curl']),
      day('legs', 'Legs', ['back-squat', 'romanian-deadlift', 'leg-press', 'leg-curl', 'standing-calf-raise']),
    ],
  },
  {
    id: 'upper-lower', place: 'gym', name: 'Upper / Lower', blurb: '2 days in rotation. Works well for 4 days a week.',
    days: [
      day('upper', 'Upper', ['bench-press', 'barbell-row', 'overhead-press', 'lat-pulldown', 'db-curl', 'triceps-pushdown']),
      day('lower', 'Lower', ['back-squat', 'romanian-deadlift', 'leg-press', 'leg-curl', 'standing-calf-raise', 'cable-crunch']),
    ],
  },
  {
    id: 'full-body', place: 'gym', name: 'Full body A / B', blurb: 'Two full-body days that alternate. Good for 3 days a week.',
    days: [
      day('a', 'Full body A', ['back-squat', 'bench-press', 'barbell-row', 'lateral-raise', 'hanging-leg-raise']),
      day('b', 'Full body B', ['deadlift', 'overhead-press', 'lat-pulldown', 'leg-press', 'db-curl', 'triceps-pushdown']),
    ],
  },
  {
    id: 'body-part', place: 'gym', name: '5-day body-part split', blurb: 'One main area a day. Needs 5 days a week.',
    days: [
      day('chest', 'Chest', ['bench-press', 'incline-db-press', 'cable-fly', 'push-up']),
      day('back', 'Back', ['pull-up', 'barbell-row', 'seated-cable-row', 'barbell-shrug', 'back-extension']),
      day('shoulders', 'Shoulders', ['overhead-press', 'lateral-raise', 'rear-delt-fly', 'face-pull']),
      day('arms', 'Arms', ['barbell-curl', 'hammer-curl', 'skullcrusher', 'triceps-pushdown', 'wrist-curl']),
      day('legs', 'Legs', ['back-squat', 'romanian-deadlift', 'leg-extension', 'leg-curl', 'standing-calf-raise']),
    ],
  },
  {
    id: 'home-dumbbell', place: 'home', name: 'Home dumbbells, full body A / B', blurb: 'A pair of dumbbells is enough. Alternate A and B, 3 days a week.',
    days: [
      day('a', 'Full body A', ['goblet-squat', 'db-floor-press', 'one-arm-row', 'db-shoulder-press', 'db-curl', 'plank']),
      day('b', 'Full body B', ['single-leg-rdl', 'push-up', 'db-bent-row', 'lateral-raise', 'db-overhead-ext', 'bicycle-crunch']),
    ],
  },
  {
    id: 'home-bodyweight', place: 'home', name: 'Bodyweight push / pull / legs', blurb: 'No weights. Needs a pull-up bar for the pull day. Skipping finishes the leg day.',
    days: [
      day('push', 'Push', ['push-up', 'pike-push-up', 'diamond-push-up', 'bench-dip', 'plank']),
      day('pull', 'Pull', ['pull-up', 'chin-up', 'back-extension', 'hanging-leg-raise', 'side-plank']),
      day('legs', 'Legs', ['bodyweight-squat', 'reverse-lunge', 'glute-bridge', 'jump-squat', 'bodyweight-calf-raise', 'skipping']),
    ],
  },
  {
    id: 'home-upper-lower', place: 'home', name: 'Home upper / lower + skipping', blurb: 'Dumbbells, a bar and a rope. 4 days a week: upper, lower, upper, lower.',
    days: [
      day('upper', 'Upper', ['db-floor-press', 'pull-up', 'db-shoulder-press', 'db-bent-row', 'db-curl', 'db-overhead-ext']),
      day('lower', 'Lower', ['goblet-squat', 'single-leg-rdl', 'walking-lunge', 'glute-bridge', 'bodyweight-calf-raise', 'skipping']),
    ],
  },
];

/** The muscles a routine day mainly trains (the primary muscle of each exercise, in order, no repeats). */
export function dayMuscles(d: RoutineDay): MuscleId[] {
  const out: MuscleId[] = [];
  for (const id of d.exercises) {
    const e = EXERCISE_BY_ID.get(id);
    if (e && !out.includes(e.primary)) out.push(e.primary);
  }
  return out;
}
