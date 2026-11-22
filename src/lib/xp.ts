/**
 * Gamification rules: XP, levels, achievements. Pure functions.
 *
 * Fairness principles (also shown to users):
 *  - XP is an append-only ledger keyed by an `event_key`. The key for "completed habit H
 *    on date D" is always the same, so un-ticking and re-ticking can never earn it twice,
 *    and editing or undoing something never removes XP that was already earned.
 *  - Daily caps stop the system rewarding sheer volume (e.g. creating dozens of tiny tasks).
 *  - Rest is never penalised: there is no XP loss and no "streak broken" punishment.
 */
import type { XpKind } from '@/types/db';
import type { LocalDate } from './dates';

export const XP_VALUES = {
  habit: 10,
  gratitude: 15,
  journal: 15,
  checkin_morning: 10,
  checkin_evening: 15,
  plan: 5,
  weekly_goal: 40,
  workout: 20,
} as const;

/** Maximum XP of each kind that can be earned per calendar day. */
export const DAILY_CAPS: Partial<Record<XpKind, number>> = {
  habit: 80,
  plan: 25,
  workout: 40,
};

export const MIN_JOURNAL_CHARS = 20;

export interface XpAward { event_key: string; kind: XpKind; xp: number; local_date: LocalDate }

export const keys = {
  habit: (habitId: string, d: LocalDate) => `habit:${habitId}:${d}`,
  gratitude: (d: LocalDate) => `gratitude:${d}`,
  journal: (d: LocalDate) => `journal:${d}`,
  checkinMorning: (d: LocalDate) => `checkin_morning:${d}`,
  checkinEvening: (d: LocalDate) => `checkin_evening:${d}`,
  plan: (planId: string) => `plan:${planId}`,
  weeklyGoal: (weekStart: LocalDate) => `weekly_goal:${weekStart}`,
  workout: (sessionId: string) => `workout:${sessionId}`,
};

export interface LedgerEntry { event_key: string; kind: XpKind; xp: number; local_date: LocalDate }

/**
 * Decide whether `award` should be written. Returns null when it's a duplicate (already
 * earned) or the daily cap for its kind is reached.
 */
export function evaluateAward(award: XpAward, ledger: readonly LedgerEntry[]): XpAward | null {
  if (ledger.some(e => e.event_key === award.event_key)) return null;
  const cap = DAILY_CAPS[award.kind];
  if (cap !== undefined) {
    const earnedToday = ledger
      .filter(e => e.kind === award.kind && e.local_date === award.local_date)
      .reduce((s, e) => s + e.xp, 0);
    if (earnedToday + award.xp > cap) return null;
  }
  return award;
}

// ---------------------------------------------------------------------------
// Levels: total XP needed to reach level L is 50 * L * (L - 1)
//   L2 = 100, L3 = 300, L4 = 600, L5 = 1000, L10 = 4500
// ---------------------------------------------------------------------------
export function xpForLevel(level: number): number {
  return 50 * level * (level - 1);
}

export function levelForXp(xp: number): number {
  const total = Math.max(0, Math.floor(xp));
  let level = Math.max(1, Math.floor((1 + Math.sqrt(1 + total / 12.5)) / 2));
  while (xpForLevel(level + 1) <= total) level++;
  while (level > 1 && xpForLevel(level) > total) level--;
  return level;
}

export interface LevelProgress { level: number; xp: number; intoLevel: number; levelSize: number; toNext: number; fraction: number }
export function levelProgress(xp: number): LevelProgress {
  const total = Math.max(0, Math.floor(xp));
  const level = levelForXp(total);
  const base = xpForLevel(level), next = xpForLevel(level + 1);
  return { level, xp: total, intoLevel: total - base, levelSize: next - base, toNext: next - total, fraction: (total - base) / (next - base) };
}

export const LEVEL_TITLES = ['Seedling', 'Sprout', 'Sapling', 'Steady', 'Rooted', 'Growing', 'Thriving', 'Flourishing', 'Evergreen', 'Grove'];
export const levelTitle = (level: number) => LEVEL_TITLES[Math.min(level, LEVEL_TITLES.length) - 1] ?? 'Seedling';

// ---------------------------------------------------------------------------
// Achievements
// ---------------------------------------------------------------------------
export interface AchievementDef { key: string; title: string; description: string; icon: string }

export const ACHIEVEMENTS: AchievementDef[] = [
  { key: 'first_habit', title: 'First step', description: 'Complete your first habit.', icon: 'footprints' },
  { key: 'streak_7', title: 'One week strong', description: 'Reach a 7-day habit streak.', icon: 'flame' },
  { key: 'streak_30', title: 'Thirty and counting', description: 'Reach a 30-day habit streak.', icon: 'flame' },
  { key: 'streak_100', title: 'Century', description: 'Reach a 100-day habit streak.', icon: 'trophy' },
  { key: 'first_gratitude', title: 'Thankful start', description: 'Write your first gratitude entry.', icon: 'heart' },
  { key: 'gratitude_7', title: 'A week of gratitude', description: 'Record gratitude 7 days in a row.', icon: 'heart-handshake' },
  { key: 'gratitude_30', title: 'Grateful month', description: 'Record gratitude 30 days in a row.', icon: 'sun' },
  { key: 'first_journal', title: 'Dear diary', description: 'Write your first journal entry.', icon: 'notebook-pen' },
  { key: 'journal_10', title: 'Finding your voice', description: 'Write 10 journal entries.', icon: 'book-open' },
  { key: 'first_checkin', title: 'Checking in', description: 'Finish a morning check-in or evening reflection.', icon: 'sunrise' },
  { key: 'perfect_day', title: 'Full house', description: 'Complete every habit scheduled for a day (3 or more habits).', icon: 'check-check' },
  { key: 'weekly_goal', title: 'Goal met', description: 'Meet your weekly consistency goal.', icon: 'target' },
  { key: 'level_5', title: 'Rooted', description: 'Reach level 5.', icon: 'sprout' },
  { key: 'first_workout', title: 'First rep', description: 'Finish your first workout.', icon: 'dumbbell' },
  { key: 'workouts_10', title: 'Iron habit', description: 'Finish 10 workouts.', icon: 'dumbbell' },
];

export interface AchievementContext {
  totalHabitCompletions: number;
  bestHabitStreakDays: number;
  gratitudeCount: number;
  gratitudeStreakBest: number;
  journalCount: number;
  checkinsCompleted: number;
  hadPerfectDay: boolean;
  weeklyGoalMet: boolean;
  level: number;
  workoutsFinished?: number;
}

export function earnedAchievementKeys(c: AchievementContext): string[] {
  const out: string[] = [];
  if (c.totalHabitCompletions >= 1) out.push('first_habit');
  if (c.bestHabitStreakDays >= 7) out.push('streak_7');
  if (c.bestHabitStreakDays >= 30) out.push('streak_30');
  if (c.bestHabitStreakDays >= 100) out.push('streak_100');
  if (c.gratitudeCount >= 1) out.push('first_gratitude');
  if (c.gratitudeStreakBest >= 7) out.push('gratitude_7');
  if (c.gratitudeStreakBest >= 30) out.push('gratitude_30');
  if (c.journalCount >= 1) out.push('first_journal');
  if (c.journalCount >= 10) out.push('journal_10');
  if (c.checkinsCompleted >= 1) out.push('first_checkin');
  if (c.hadPerfectDay) out.push('perfect_day');
  if (c.weeklyGoalMet) out.push('weekly_goal');
  if (c.level >= 5) out.push('level_5');
  if ((c.workoutsFinished ?? 0) >= 1) out.push('first_workout');
  if ((c.workoutsFinished ?? 0) >= 10) out.push('workouts_10');
  return out;
}

/** Weekly consistency: how many distinct days in the week had at least one completed habit. */
export function activeDays(doneDates: Iterable<LocalDate>, weekStart: LocalDate, weekEnd: LocalDate): number {
  const s = new Set<LocalDate>();
  for (const d of doneDates) if (d >= weekStart && d <= weekEnd) s.add(d);
  return s.size;
}
