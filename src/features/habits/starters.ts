import type { HabitInput } from '@/data/actions';

/** Suggestions offered to new users. They are only examples until the user chooses to add them. */
export const STARTER_HABITS: (HabitInput & { id: string })[] = [
  { id: 'water', name: 'Drink water', category: 'health', icon: 'droplets', frequency_type: 'daily', target_value: 2, target_unit: 'L' },
  { id: 'read', name: 'Read for 10 minutes', category: 'learning', icon: 'book-open', frequency_type: 'daily' },
  { id: 'walk', name: 'Go for a walk', category: 'fitness', icon: 'footprints', frequency_type: 'weekly_target', weekly_target: 4 },
  { id: 'stretch', name: 'Stretch', category: 'fitness', icon: 'person-standing', frequency_type: 'weekdays', weekdays: [1, 2, 3, 4, 5] },
  { id: 'breathe', name: 'Five quiet minutes', category: 'mindfulness', icon: 'brain', frequency_type: 'daily' },
  { id: 'tidy', name: 'Tidy one small thing', category: 'productivity', icon: 'sparkles', frequency_type: 'daily' },
];
