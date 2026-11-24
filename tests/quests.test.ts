import { describe, expect, it } from 'vitest';
import { chestReady, dailyQuests } from '@/lib/quests';

describe('daily quests', () => {
  it('only lists quests that apply', () => {
    const q = dailyQuests({ due: 0, done: 0, water: null, workout: null, reflected: false });
    expect(q.map(x => x.key)).toEqual(['reflect']);
    expect(chestReady(q)).toBe(false);   // one quest alone never opens the chest
  });
  it('counts a planned rest day as done and opens the chest when everything is done', () => {
    const base = { due: 3, done: 3, water: true, workout: 'rest' as const, reflected: true };
    expect(chestReady(dailyQuests(base))).toBe(true);
    expect(chestReady(dailyQuests({ ...base, done: 2 }))).toBe(false);
    expect(chestReady(dailyQuests({ ...base, workout: 'todo' }))).toBe(false);
    expect(dailyQuests(base)[0]).toMatchObject({ progress: '3/3', done: true });
  });
});
