/** Newest first. The first entry is the current version (a test keeps it equal to package.json). */
export interface Release { version: string; date: string; title: string; items: string[] }

export const CHANGELOG: Release[] = [
  {
    version: '0.2.0', date: '2026-11-03', title: 'Clearer habits, more motion, new charts',
    items: [
      'Habit names are no longer cut off: the weekly dots now sit under the name.',
      'New chart on Progress: habits completed per week or per month.',
      'A new motivational line every day on the Today screen.',
      'Smoother, calmer animations: page fades, list cascades, an animated progress ring and bars. They switch off if your device asks for reduced motion.',
      'What’s New in Settings (you’re reading it).',
    ],
  },
  {
    version: '0.1.0', date: '2026-10-23', title: 'First release',
    items: [
      'Habits with schedule-aware streaks, planner with quick-add, gratitude journal, check-ins.',
      'Works offline and syncs across devices, with clear sync status.',
      'Progress, search, export, optional XP and badges, installable app.',
    ],
  },
];

export const APP_VERSION = CHANGELOG[0]!.version;
