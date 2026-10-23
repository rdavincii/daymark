import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useEngine, useRows } from './DataProvider';
import { deviceTimeZone, isValidTimeZone, minutesNowIn, todayIn, type DateFormatPref, type LocalDate, type TimeFormatPref, type Weekday } from '@/lib/dates';
import { applyTheme } from '@/lib/theme';
import type { Profile } from '@/types/db';
import type { Ctx } from './actions';
import { useAuth } from '@/auth/AuthProvider';

export const PROFILE_DEFAULTS = {
  display_name: 'Friend', tz_mode: 'auto', timezone: 'UTC', week_start: 1, theme: 'system', date_format: 'auto', time_format: 'auto',
  gamification_enabled: true, weekly_goal_days: 5, reminders: {}, prompts: {}, onboarding: {},
} as const;

interface SettingsValue {
  profile: Profile;
  tz: string;
  today: LocalDate;
  minutesNow: number;
  weekStart: Weekday;
  dateFormat: DateFormatPref;
  timeFormat: TimeFormatPref;
  gamification: boolean;
  weeklyGoalDays: number;
  ctx: Ctx;
  update(patch: Partial<Omit<Profile, 'id'>>): void;
}
const Ctx_ = createContext<SettingsValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const engine = useEngine();
  const { user } = useAuth();
  const userId = engine.userId;
  const rows = useRows('profiles');
  const row = rows.find(r => r.id === userId);

  const profile = useMemo<Profile>(() => ({
    ...(PROFILE_DEFAULTS as unknown as Profile),
    id: userId, created_at: '', updated_at: '', deleted_at: null, version: 0,
    display_name: user?.email.split('@')[0] || 'Friend',
    ...(row ?? {}),
  }), [row, userId, user?.email]);

  const tz = profile.tz_mode === 'fixed' && isValidTimeZone(profile.timezone) ? profile.timezone : deviceTimeZone();

  // "today" follows the clock in the chosen time zone and rolls over at midnight, even if the app stays open.
  const [clock, setClock] = useState(() => ({ today: todayIn(tz), minutes: minutesNowIn(tz) }));
  useEffect(() => {
    const tick = () => setClock(c => {
      const t = todayIn(tz), m = minutesNowIn(tz);
      return c.today === t && c.minutes === m ? c : { today: t, minutes: m };
    });
    tick();
    const id = window.setInterval(tick, 20_000);
    const vis = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', vis);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', vis); };
  }, [tz]);

  useEffect(() => {
    applyTheme(profile.theme);
    if (profile.theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => applyTheme('system');
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [profile.theme]);

  const update = useCallback((patch: Partial<Omit<Profile, 'id'>>) => {
    engine.upsert('profiles', userId, patch, {
      display_name: profile.display_name, tz_mode: profile.tz_mode, timezone: profile.timezone === 'UTC' ? deviceTimeZone() : profile.timezone,
      week_start: profile.week_start, theme: profile.theme, date_format: profile.date_format, time_format: profile.time_format,
      gamification_enabled: profile.gamification_enabled, weekly_goal_days: profile.weekly_goal_days,
      reminders: profile.reminders, prompts: profile.prompts, onboarding: profile.onboarding, deleted_at: null,
    });
  }, [engine, userId, profile]);

  const ctx = useMemo<Ctx>(() => ({
    engine, userId, today: clock.today, weekStart: profile.week_start as Weekday,
    gamification: profile.gamification_enabled, weeklyGoalDays: profile.weekly_goal_days,
  }), [engine, userId, clock.today, profile.week_start, profile.gamification_enabled, profile.weekly_goal_days]);

  const value = useMemo<SettingsValue>(() => ({
    profile, tz, today: clock.today, minutesNow: clock.minutes, weekStart: profile.week_start as Weekday,
    dateFormat: profile.date_format, timeFormat: profile.time_format, gamification: profile.gamification_enabled,
    weeklyGoalDays: profile.weekly_goal_days, ctx, update,
  }), [profile, tz, clock, ctx, update]);

  return <Ctx_.Provider value={value}>{children}</Ctx_.Provider>;
}

export function useSettings(): SettingsValue {
  const v = useContext(Ctx_);
  if (!v) throw new Error('useSettings must be used inside <SettingsProvider>');
  return v;
}
