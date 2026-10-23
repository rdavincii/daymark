import type { PromptSettings } from '@/types/db';
import { toDayNumber, type LocalDate } from '@/lib/dates';

export const DEFAULT_PROMPTS: Required<PromptSettings> & { morning_mood: string; evening_mood: string; grateful: string } = {
  morning_mood: 'How am I feeling today?',
  morning_priority: 'What is my main priority?',
  morning_meaningful: 'What would make today meaningful?',
  morning_remember: 'What is one thing I want to remember?',
  evening_mood: 'How was my day?',
  evening_went_well: 'What went well?',
  evening_improve: 'What could I improve?',
  grateful: 'What am I grateful for?',
  learned: 'What is one thing I learned?',
  evening_tomorrow: 'What is tomorrow’s priority?',
};
export type PromptKey = keyof PromptSettings;
export const CUSTOMISABLE_PROMPTS: { key: PromptKey; label: string }[] = [
  { key: 'morning_priority', label: 'Morning: main priority' },
  { key: 'morning_meaningful', label: 'Morning: what makes today meaningful' },
  { key: 'morning_remember', label: 'Morning: one thing to remember' },
  { key: 'evening_went_well', label: 'Evening: what went well' },
  { key: 'evening_improve', label: 'Evening: what could improve' },
  { key: 'learned', label: 'Evening: one thing learned' },
  { key: 'evening_tomorrow', label: 'Evening: tomorrow’s priority' },
];

export function promptText(key: keyof typeof DEFAULT_PROMPTS, overrides: PromptSettings | undefined): string {
  const o = overrides?.[key as PromptKey]?.trim();
  return o ? o : DEFAULT_PROMPTS[key];
}

/** Gentle, varied prompts for the gratitude fields. One is chosen per day so they stay fresh without feeling random. */
export const GRATITUDE_PROMPTS = {
  grateful: [
    'Something that made today a little easier',
    'A thing I’d miss if it were gone',
    'Something small I noticed today',
    'Something that went right, however minor',
    'A comfort I’m glad to have',
    'Something I often take for granted',
    'Something someone did that helped',
  ],
  person: ['A person I appreciate, and why', 'Someone who made a difference lately', 'Someone I’m glad is in my life'],
  happy_moment: ['A small moment that made me smile', 'A moment I want to remember', 'A bit of joy from today'],
  learned: ['Something I learned today', 'Something that surprised me', 'A lesson, big or small'],
  achievement: ['Something I’m proud of', 'A small win', 'Something I got done'],
  free_text: ['Anything else on my mind', 'Free writing'],
} as const;

export function gratitudePrompt(field: keyof typeof GRATITUDE_PROMPTS, date: LocalDate, slot = 0): string {
  const list = GRATITUDE_PROMPTS[field];
  return list[(toDayNumber(date) + slot * 3) % list.length]!;
}

export const DAILY_MESSAGES = [
  'Small steps still move you forward.',
  'Showing up counts, however it looks today.',
  'Pick one thing. Do it gently.',
  'Progress, not perfection.',
  'Rest is part of the routine too.',
  'You don’t have to do it all. Just the next small thing.',
  'A good day can start at any hour.',
  'Consistency is built from ordinary days.',
  'Be kind to yourself while you build.',
  'One habit at a time is plenty.',
];
export const dailyMessage = (d: LocalDate) => DAILY_MESSAGES[((toDayNumber(d) % DAILY_MESSAGES.length) + DAILY_MESSAGES.length) % DAILY_MESSAGES.length]!;
