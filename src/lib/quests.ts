import type { LocalDate } from './dates';

/** Extra XP for finishing every daily quest (once per day; the ledger key stops repeats). */
export const QUEST_BONUS = 25;
export const questKey = (d: LocalDate) => `quests:${d}`;

export interface QuestInput {
  /** Habits due today and how many are done. */
  due: number; done: number;
  /** null when the person has no water habit. */
  water: boolean | null;
  /** null when they have no active routine; 'rest' counts as done because resting as planned is the plan. */
  workout: 'done' | 'rest' | 'todo' | null;
  reflected: boolean;
}
export interface Quest { key: string; title: string; done: boolean; progress?: string }

/** Today's quests. Only the ones that apply to this person appear, so nobody gets a quest they can't do. */
export function dailyQuests(i: QuestInput): Quest[] {
  const q: Quest[] = [];
  if (i.due > 0) q.push({ key: 'habits', title: 'Finish today’s habits', done: i.done >= i.due, progress: `${Math.min(i.done, i.due)}/${i.due}` });
  if (i.water !== null) q.push({ key: 'water', title: 'Hit your water goal', done: i.water });
  if (i.workout !== null) q.push({ key: 'move', title: i.workout === 'rest' ? 'Rest day: let your body recover' : 'Do today’s workout', done: i.workout !== 'todo' });
  q.push({ key: 'reflect', title: 'Check in or write a gratitude', done: i.reflected });
  return q;
}

/** The chest opens when every quest is done, and only if there were at least two (one habit alone already earns XP). */
export const chestReady = (q: readonly Quest[]) => q.length >= 2 && q.every(x => x.done);
