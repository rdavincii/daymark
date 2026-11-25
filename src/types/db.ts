/**
 * Row types: these mirror the database tables column-for-column (snake_case) so the
 * same object can be cached in IndexedDB, sent to the server and read back with no mapping.
 */
import type { LocalDate } from '@/lib/dates';

export interface BaseRow {
  id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  version: number;
}
export interface OwnedRow extends BaseRow { user_id: string }

export type HabitCategory =
  | 'health' | 'fitness' | 'learning' | 'productivity' | 'personal'
  | 'mindfulness' | 'finance' | 'relationships' | 'custom';
export type FrequencyType = 'daily' | 'weekdays' | 'weekly_target';

export interface Profile extends BaseRow {
  display_name: string;
  tz_mode: 'auto' | 'fixed';
  timezone: string;
  week_start: 0 | 1 | 6;
  theme: 'light' | 'dark' | 'system';
  date_format: 'auto' | 'dmy' | 'mdy' | 'ymd';
  time_format: 'auto' | '12h' | '24h';
  gamification_enabled: boolean;
  weekly_goal_days: number;
  reminders: ReminderSettings;
  prompts: PromptSettings;
  onboarding: OnboardingState;
}

export interface ReminderSettings {
  habits?: { enabled: boolean; time: string };
  morning?: { enabled: boolean; time: string };
  evening?: { enabled: boolean; time: string };
  gratitude?: { enabled: boolean; time: string };
  quiet?: { enabled: boolean; start: string; end: string };
}
export interface PromptSettings {
  morning_priority?: string;
  morning_meaningful?: string;
  morning_remember?: string;
  evening_went_well?: string;
  evening_improve?: string;
  learned?: string;
  evening_tomorrow?: string;
}
export interface OnboardingState {
  demo_dismissed?: boolean;
  tips_dismissed?: boolean;
  /**
   * Workout goal, training days, experience and the habit that workouts tick off. It lives in this
   * JSON column so it syncs across devices without a database change. Read it with parsePlan().
   * habit_id is a habit id, or 'off' to turn the automatic tick off.
   */
  workout?: { goal?: string; days?: number; level?: string; habit_id?: string; weekdays?: number[] };
  /** Skincare skin type, retinol experience, when the frequency was set and the two habits the routines tick. Read with parseSkincare(). */
  skincare?: { skin?: string; experience?: string; since?: string; am_habit?: string; pm_habit?: string };
}

export interface Habit extends OwnedRow {
  name: string;
  description: string | null;
  category: HabitCategory;
  icon: string;
  color: string | null;
  frequency_type: FrequencyType;
  weekdays: number[];
  weekly_target: number | null;
  target_value: number | null;
  target_unit: string | null;
  reminder_time: string | null;
  start_date: LocalDate;
  archived_at: string | null;
  sort_order: number;
}

export type CompletionStatus = 'done' | 'skipped' | 'progress';
export interface HabitCompletion extends OwnedRow {
  habit_id: string;
  local_date: LocalDate;
  status: CompletionStatus;
  value: number | null;
  note: string | null;
}

export type PlanKind = 'task' | 'appointment' | 'event' | 'goal' | 'deadline' | 'note' | 'reminder';
export type Recurrence = 'daily' | 'weekdays' | 'weekly' | 'monthly';
export interface Plan extends OwnedRow {
  title: string;
  notes: string | null;
  kind: PlanKind;
  plan_date: LocalDate;
  all_day: boolean;
  start_time: string | null;
  end_time: string | null;
  priority: 0 | 1 | 2 | 3;
  category: string | null;
  status: 'open' | 'done';
  completed_at: string | null;
  recurrence: Recurrence | null;
  recurrence_until: LocalDate | null;
  series_id: string | null;
}

export interface GratitudeEntry extends OwnedRow {
  local_date: LocalDate;
  grateful_1: string | null;
  grateful_2: string | null;
  grateful_3: string | null;
  person: string | null;
  happy_moment: string | null;
  learned: string | null;
  achievement: string | null;
  free_text: string | null;
}

export interface JournalEntry extends OwnedRow {
  local_date: LocalDate;
  title: string;
  body: string;
  mood: number | null;
}

export interface DailyCheckin extends OwnedRow {
  local_date: LocalDate;
  morning_mood: number | null;
  morning_priority: string | null;
  morning_meaningful: string | null;
  morning_remember: string | null;
  morning_completed_at: string | null;
  evening_mood: number | null;
  evening_went_well: string | null;
  evening_improve: string | null;
  evening_tomorrow: string | null;
  evening_completed_at: string | null;
}

export type XpKind = 'habit' | 'gratitude' | 'journal' | 'checkin_morning' | 'checkin_evening' | 'plan' | 'weekly_goal' | 'milestone' | 'workout';
export interface XpEvent extends Omit<OwnedRow, 'deleted_at'> {
  event_key: string;
  kind: XpKind;
  xp: number;
  local_date: LocalDate;
  deleted_at?: null;
}
export interface Achievement extends Omit<OwnedRow, 'deleted_at'> {
  key: string;
  earned_on: LocalDate;
  deleted_at?: null;
}

export interface WorkoutRoutine extends OwnedRow {
  name: string;
  active: boolean;
  /** { days: RoutineDay[] } - read through parseRoutineDays(), never trusted directly */
  days: Record<string, unknown>;
}
export interface WorkoutSession extends OwnedRow {
  local_date: LocalDate;
  title: string;
  routine_id: string | null;
  day_key: string | null;
  /** { exercises: LoggedExercise[] } - read through parseLog(), never trusted directly */
  log: Record<string, unknown>;
  note: string | null;
  duration_min: number | null;
  finished_at: string | null;
}

/** Every synced table, with its row type. */
export interface TableMap {
  profiles: Profile;
  habits: Habit;
  habit_completions: HabitCompletion;
  plans: Plan;
  gratitude_entries: GratitudeEntry;
  journal_entries: JournalEntry;
  daily_checkins: DailyCheckin;
  xp_events: XpEvent;
  achievements: Achievement;
  workout_routines: WorkoutRoutine;
  workout_sessions: WorkoutSession;
}
export type TableName = keyof TableMap;
export const TABLES: TableName[] = [
  'profiles', 'habits', 'habit_completions', 'plans', 'gratitude_entries',
  'journal_entries', 'daily_checkins', 'xp_events', 'achievements', 'workout_routines', 'workout_sessions',
];
