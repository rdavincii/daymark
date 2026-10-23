import { describe, it, expect } from 'vitest';
import { evaluateAward, keys, XP_VALUES, DAILY_CAPS, levelForXp, xpForLevel, levelProgress, earnedAchievementKeys, activeDays, type LedgerEntry } from '@/lib/xp';

const D = '2026-10-22';
const award = (habit: string, d = D) => ({ event_key: keys.habit(habit, d), kind: 'habit' as const, xp: XP_VALUES.habit, local_date: d });

describe('XP is idempotent', () => {
  it('awards a new event once', () => {
    expect(evaluateAward(award('h1'), [])).not.toBeNull();
  });
  it('toggling a habit off and on cannot earn XP twice', () => {
    const ledger: LedgerEntry[] = [];
    let total = 0;
    for (let i = 0; i < 20; i++) {                       // tick, untick, tick, untick ...
      const a = evaluateAward(award('h1'), ledger);
      if (a) { ledger.push(a); total += a.xp; }
    }
    expect(total).toBe(XP_VALUES.habit);
    expect(ledger).toHaveLength(1);
  });
  it('the same habit on a different day is a different event', () => {
    const ledger = [award('h1', '2026-10-21')];
    expect(evaluateAward(award('h1', '2026-10-22'), ledger)).not.toBeNull();
  });
  it('two devices earning the same event produce the same key (so the database rejects the duplicate)', () => {
    expect(award('h1').event_key).toBe(award('h1').event_key);
  });
  it('never removes XP: evaluateAward only ever returns additions', () => {
    const ledger = [award('h1')];
    const r = evaluateAward({ ...award('h1'), xp: 0 }, ledger);
    expect(r).toBeNull(); // duplicate ignored, nothing subtracted
  });
});

describe('daily caps', () => {
  it('stops habit XP at the daily cap', () => {
    const ledger: LedgerEntry[] = [];
    let granted = 0;
    for (let i = 0; i < 30; i++) {
      const a = evaluateAward(award(`h${i}`), ledger);
      if (a) { ledger.push(a); granted++; }
    }
    expect(granted * XP_VALUES.habit).toBe(DAILY_CAPS.habit);
  });
  it('the cap resets on the next day', () => {
    const ledger: LedgerEntry[] = Array.from({ length: 8 }, (_, i) => award(`h${i}`));
    expect(evaluateAward(award('x'), ledger)).toBeNull();
    expect(evaluateAward(award('x', '2026-10-23'), ledger)).not.toBeNull();
  });
  it('journal and gratitude have no cap but are once per day by key', () => {
    const g = { event_key: keys.gratitude(D), kind: 'gratitude' as const, xp: XP_VALUES.gratitude, local_date: D };
    expect(evaluateAward(g, [g])).toBeNull();
  });
});

describe('levels', () => {
  it('has clear thresholds', () => {
    expect([1, 2, 3, 4, 5, 10].map(xpForLevel)).toEqual([0, 100, 300, 600, 1000, 4500]);
  });
  it('maps XP to level at the boundaries', () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(99)).toBe(1);
    expect(levelForXp(100)).toBe(2);
    expect(levelForXp(299)).toBe(2);
    expect(levelForXp(300)).toBe(3);
    expect(levelForXp(999)).toBe(4);
    expect(levelForXp(1000)).toBe(5);
    expect(levelForXp(4500)).toBe(10);
    expect(levelForXp(-5)).toBe(1);
  });
  it('is monotonic', () => {
    let prev = 1;
    for (let xp = 0; xp < 6000; xp += 7) { const l = levelForXp(xp); expect(l).toBeGreaterThanOrEqual(prev); prev = l; }
  });
  it('reports progress within a level', () => {
    expect(levelProgress(150)).toMatchObject({ level: 2, intoLevel: 50, levelSize: 200, toNext: 150, fraction: 0.25 });
    expect(levelProgress(0)).toMatchObject({ level: 1, intoLevel: 0, toNext: 100 });
  });
});

describe('achievements', () => {
  const base = { totalHabitCompletions: 0, bestHabitStreakDays: 0, gratitudeCount: 0, gratitudeStreakBest: 0, journalCount: 0, checkinsCompleted: 0, hadPerfectDay: false, weeklyGoalMet: false, level: 1 };
  it('earns nothing from an empty state', () => expect(earnedAchievementKeys(base)).toEqual([]));
  it('earns streak badges at thresholds', () => {
    expect(earnedAchievementKeys({ ...base, totalHabitCompletions: 7, bestHabitStreakDays: 7 })).toEqual(['first_habit', 'streak_7']);
    expect(earnedAchievementKeys({ ...base, totalHabitCompletions: 1, bestHabitStreakDays: 100 })).toContain('streak_100');
  });
  it('earns journal and gratitude badges', () => {
    const k = earnedAchievementKeys({ ...base, gratitudeCount: 9, gratitudeStreakBest: 7, journalCount: 10 });
    expect(k).toEqual(expect.arrayContaining(['first_gratitude', 'gratitude_7', 'first_journal', 'journal_10']));
  });
});

describe('weekly consistency', () => {
  it('counts distinct active days in the week only', () => {
    const done = ['2026-10-18', '2026-10-19', '2026-10-19', '2026-10-21', '2026-10-25', '2026-10-26'];
    expect(activeDays(done, '2026-10-19', '2026-10-25')).toBe(3);
  });
});
