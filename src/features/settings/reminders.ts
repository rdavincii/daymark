/**
 * In-app reminders.
 *
 * HONEST LIMITS: a web page cannot wake itself up. These reminders are shown while Daymark is
 * open (in a tab or the installed app). When the app is closed nothing can run, so no reminder
 * appears. True background push notifications would need a push server, which this free-tier
 * setup deliberately does not include. If the browser grants notification permission, the
 * same reminders are also sent as system notifications while the app is open in the background.
 */
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useRows } from '@/data/DataProvider';
import { useSettings } from '@/data/settings';
import { toast } from '@/lib/toast';
import { timeToMinutes } from '@/lib/dates';
import { isScheduled } from '@/lib/streaks';
import { hasGratitudeContent } from '@/data/actions';
import type { ReminderSettings } from '@/types/db';

export type ReminderKind = 'habits' | 'morning' | 'evening' | 'gratitude';

export const REMINDER_DEFAULTS: Required<ReminderSettings> = {
  habits: { enabled: false, time: '19:00' },
  morning: { enabled: false, time: '08:00' },
  evening: { enabled: false, time: '21:00' },
  gratitude: { enabled: false, time: '20:00' },
  quiet: { enabled: true, start: '22:30', end: '07:00' },
};

export const REMINDER_COPY: Record<ReminderKind, { title: string; body: string; to: string; action: string }> = {
  habits: { title: 'A gentle nudge', body: 'A few habits are still open today. Even one small one counts.', to: '/', action: 'See habits' },
  morning: { title: 'Plan your day', body: 'Take a minute to set your main priority for today.', to: '/?checkin=morning', action: 'Check in' },
  evening: { title: 'Evening reflection', body: 'How did today go? A few words is plenty.', to: '/?checkin=evening', action: 'Reflect' },
  gratitude: { title: 'One good thing', body: 'What’s something small you’re grateful for today?', to: '/journal', action: 'Write it down' },
};

export function mergedReminders(r: ReminderSettings | undefined): Required<ReminderSettings> {
  return {
    habits: { ...REMINDER_DEFAULTS.habits, ...r?.habits },
    morning: { ...REMINDER_DEFAULTS.morning, ...r?.morning },
    evening: { ...REMINDER_DEFAULTS.evening, ...r?.evening },
    gratitude: { ...REMINDER_DEFAULTS.gratitude, ...r?.gratitude },
    quiet: { ...REMINDER_DEFAULTS.quiet, ...r?.quiet },
  };
}

/** Is `minutes` inside quiet hours? Handles ranges that wrap past midnight (22:30 to 07:00). */
export function inQuietHours(minutes: number, q: Required<ReminderSettings>['quiet']): boolean {
  if (!q.enabled) return false;
  const s = timeToMinutes(q.start), e = timeToMinutes(q.end);
  if (s === e) return false;
  return s < e ? minutes >= s && minutes < e : minutes >= s || minutes < e;
}

/** A reminder is offered from its time until 3 hours later, so opening the app much later doesn't feel like nagging. */
export const REMINDER_WINDOW_MIN = 180;

export function notificationSupport(): 'unsupported' | 'default' | 'granted' | 'denied' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}
export async function requestNotificationPermission(): Promise<'unsupported' | 'default' | 'granted' | 'denied'> {
  if (notificationSupport() === 'unsupported') return 'unsupported';
  try { return await Notification.requestPermission(); } catch { return notificationSupport(); }
}

async function systemNotify(title: string, body: string) {
  try {
    if (notificationSupport() !== 'granted') return;
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, icon: '/icon-192.png', tag: 'daymark-reminder' });
    else new Notification(title, { body, icon: '/icon-192.png' });
  } catch { /* not supported here (e.g. some iOS versions): the in-app reminder still shows */ }
}

const seenKey = (uid: string, d: string) => `daymark.reminders.${uid}.${d}`;
function readSeen(uid: string, d: string): ReminderKind[] {
  try { return JSON.parse(localStorage.getItem(seenKey(uid, d)) ?? '[]') as ReminderKind[]; } catch { return []; }
}
function writeSeen(uid: string, d: string, v: ReminderKind[]) {
  try { localStorage.setItem(seenKey(uid, d), JSON.stringify(v)); } catch { /* ignore */ }
}

export function useReminders() {
  const { profile, today, minutesNow, ctx } = useSettings();
  const navigate = useNavigate();
  const habits = useRows('habits');
  const completions = useRows('habit_completions');
  const checkins = useRows('daily_checkins');
  const gratitude = useRows('gratitude_entries');
  const latest = useRef({ habits, completions, checkins, gratitude });
  latest.current = { habits, completions, checkins, gratitude };

  useEffect(() => {
    const r = mergedReminders(profile.reminders);
    if (inQuietHours(minutesNow, r.quiet)) return;
    const seen = readSeen(ctx.userId, today);
    const { habits, completions, checkins, gratitude } = latest.current;

    const unmet: Record<ReminderKind, () => boolean> = {
      habits: () => {
        const open = habits.filter(h => !h.archived_at && h.frequency_type !== 'weekly_target' && isScheduled(h, today));
        return open.some(h => !completions.some(c => c.habit_id === h.id && c.local_date === today && (c.status === 'done' || c.status === 'skipped')));
      },
      morning: () => !checkins.some(c => c.local_date === today && c.morning_completed_at),
      evening: () => !checkins.some(c => c.local_date === today && c.evening_completed_at),
      gratitude: () => !gratitude.some(g => g.local_date === today && hasGratitudeContent(g)),
    };

    for (const kind of ['morning', 'habits', 'gratitude', 'evening'] as const) {
      const cfg = r[kind];
      if (!cfg.enabled || seen.includes(kind)) continue;
      const at = timeToMinutes(cfg.time);
      if (minutesNow < at || minutesNow > at + REMINDER_WINDOW_MIN) continue;
      if (!unmet[kind]()) continue;
      const c = REMINDER_COPY[kind];
      writeSeen(ctx.userId, today, [...seen, kind]);
      toast(c.title, { detail: c.body, ms: 9000, action: { label: c.action, run: () => navigate(c.to) } });
      if (document.visibilityState === 'hidden') void systemNotify(c.title, c.body);
      break; // at most one reminder at a time
    }
  }, [minutesNow, today, profile.reminders, ctx.userId, navigate]);
}
