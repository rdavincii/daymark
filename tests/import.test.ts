import { afterEach, describe, expect, it } from 'vitest';
import { planImport, parseExport, ImportError } from '@/lib/importData';
import { buildJson } from '@/lib/export';
import { stableId } from '@/lib/uuid';
import { completionId, gratitudeId, checkinId } from '@/data/actions';
import { SyncEngine } from '@/data/engine';
import { MemoryStorage } from '@/data/storage';
import { createHttpRemote } from '@/data/remote';
import { handleApi } from '../server/app';
import { createTestD1 } from './helpers/d1';

const OLD = '11111111-1111-4111-8111-111111111111';
const NEW = '22222222-2222-4222-8222-222222222222';
const H = 'aaaaaaaa-0000-4000-8000-000000000001';
const P = 'bbbbbbbb-0000-4000-8000-000000000001';
const J = 'dddddddd-0000-4000-8000-000000000001';
const meta = { id: 'x', user_id: OLD, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', version: 3, deleted_at: null };

function sample() {
  const nextDate = '2026-03-02';
  const nextId = stableId(OLD, 'plan-next', P, nextDate);
  return buildJson({
    profiles: [{ ...meta, id: OLD, display_name: 'Syamim', tz_mode: 'fixed', timezone: 'Asia/Kuala_Lumpur', week_start: 1, theme: 'dark', date_format: 'dmy', time_format: '24h', gamification_enabled: true, weekly_goal_days: 4, reminders: {}, prompts: {}, onboarding: { done: true } }],
    habits: [
      { ...meta, id: H, name: 'Read', description: null, category: 'learning', icon: 'book', color: '#336699', frequency_type: 'daily', weekdays: [], weekly_target: null, target_value: null, target_unit: null, reminder_time: '07:30:00', start_date: '2026-01-01', archived_at: null, sort_order: 0 },
      { ...meta, id: 'aaaaaaaa-0000-4000-8000-000000000009', name: 'deleted', deleted_at: '2026-02-01T00:00:00Z' },
    ],
    habit_completions: [
      { ...meta, id: stableId(OLD, 'completion', H, '2026-03-01'), habit_id: H, local_date: '2026-03-01', status: 'done', value: null, note: 'good', extra_column: 1 },
      { ...meta, id: 'eeeeeeee-0000-4000-8000-000000000001', habit_id: 'aaaaaaaa-0000-4000-8000-000000000099', local_date: '2026-03-01', status: 'done' },
    ],
    plans: [
      { ...meta, id: P, title: 'Gym', notes: null, kind: 'task', plan_date: '2026-03-01', all_day: false, start_time: '18:00:00', end_time: null, priority: 1, category: null, status: 'done', completed_at: '2026-03-01T19:00:00+08:00', recurrence: 'daily', recurrence_until: null, series_id: P },
      { ...meta, id: nextId, title: 'Gym', notes: null, kind: 'task', plan_date: nextDate, all_day: false, start_time: '18:00', end_time: null, priority: 1, category: null, status: 'open', completed_at: null, recurrence: 'daily', recurrence_until: null, series_id: P },
    ],
    gratitude_entries: [{ ...meta, id: stableId(OLD, 'gratitude', '2026-03-01'), local_date: '2026-03-01', grateful_1: 'Coffee', grateful_2: null, grateful_3: null, person: null, happy_moment: null, learned: null, achievement: null, free_text: null }],
    journal_entries: [{ ...meta, id: J, local_date: '2026-03-01', title: 'Day', body: 'Hello', mood: 4 }],
    daily_checkins: [{ ...meta, id: stableId(OLD, 'checkin', '2026-03-01'), local_date: '2026-03-01', morning_mood: 3, morning_priority: 'Ship', morning_meaningful: null, morning_remember: null, morning_completed_at: '2026-03-01T01:00:00Z', evening_mood: null, evening_went_well: null, evening_improve: null, evening_tomorrow: null, evening_completed_at: null }],
    xp_events: [
      { ...meta, id: 'x1', event_key: `habit:${H}:2026-03-01`, kind: 'habit', xp: 10, local_date: '2026-03-01' },
      { ...meta, id: 'x2', event_key: `plan:${P}`, kind: 'plan', xp: 5, local_date: '2026-03-01' },
      { ...meta, id: 'x3', event_key: 'gratitude:2026-03-01', kind: 'gratitude', xp: 10, local_date: '2026-03-01' },
    ],
    achievements: [{ ...meta, id: 'a1', key: 'first_habit', earned_on: '2026-03-01' }],
  }, { exportedAt: '2026-03-05T00:00:00Z' });
}

describe('planImport', () => {
  it('rejects files that are not Daymark exports', () => {
    expect(() => parseExport('nope')).toThrow(ImportError);
    expect(() => parseExport('{"foo":1}')).toThrow(ImportError);
    expect(() => parseExport('{"tables":{"other":[]}}')).toThrow(ImportError);
  });

  it('rewrites ids for the new owner so later edits hit the same records', () => {
    const plan = planImport(sample(), NEW);
    const byTable = (t: string) => plan.items.filter(i => i.table === t);
    const newH = byTable('habits')[0]!.id;
    expect(newH).toBe(stableId(NEW, 'import', 'habits', H));
    expect(byTable('habits')[0]!.fields.reminder_time).toBe('07:30');

    const c = byTable('habit_completions');
    expect(c).toHaveLength(1);                       // the orphan (unknown habit) is skipped
    expect(c[0]!.id).toBe(completionId({ userId: NEW }, newH, '2026-03-01'));
    expect(c[0]!.fields).toMatchObject({ habit_id: newH, note: 'good' });
    expect(c[0]!.fields).not.toHaveProperty('extra_column');
    expect(c[0]!.fields).not.toHaveProperty('user_id');

    expect(byTable('gratitude_entries')[0]!.id).toBe(gratitudeId({ userId: NEW }, '2026-03-01'));
    expect(byTable('daily_checkins')[0]!.id).toBe(checkinId({ userId: NEW }, '2026-03-01'));
    expect(byTable('achievements')[0]!.id).toBe(stableId(NEW, 'achievement', 'first_habit'));

    const plans = byTable('plans');
    const series = stableId(NEW, 'import', 'plans', P);
    expect(plans[0]!.id).toBe(series);
    expect(plans[0]!.fields).toMatchObject({ series_id: series, start_time: '18:00', completed_at: '2026-03-01T11:00:00.000Z' });
    expect(plans[1]!.id).toBe(stableId(NEW, 'plan-next', series, '2026-03-02'));

    const keys = byTable('xp_events').map(i => i.fields.event_key);
    expect(keys).toEqual([`habit:${newH}:2026-03-01`, `plan:${series}`, 'gratitude:2026-03-01']);
    expect(byTable('xp_events')[0]!.id).toBe(stableId(NEW, 'xp', `habit:${newH}:2026-03-01`));

    expect(plan.profile).toMatchObject({ display_name: 'Syamim', timezone: 'Asia/Kuala_Lumpur', theme: 'dark' });
    expect(plan.skipped).toBe(2);
    expect(plan.counts).toMatchObject({ habits: 1, habit_completions: 1, plans: 2, xp_events: 3 });
    expect(plan.exportedAt).toBe('2026-03-05T00:00:00Z');
  });

  it('is deterministic: importing twice gives the same ids', () => {
    expect(planImport(sample(), NEW).items.map(i => i.id)).toEqual(planImport(sample(), NEW).items.map(i => i.id));
    expect(planImport(sample(), NEW).items[0]!.id).not.toBe(planImport(sample(), OLD).items[0]!.id);
  });

  it('skips invalid rows instead of failing the whole import', () => {
    const text = buildJson({ habits: [{ id: H, name: '' }, { id: P, name: 'Ok', frequency_type: 'daily' }] }, { exportedAt: 'x' });
    const plan = planImport(text, NEW);
    expect(plan.items).toHaveLength(1);
    expect(plan.skipped).toBe(1);
  });
});

describe('import end to end through the real API', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; });

  it('every imported record is accepted by the server and re-importing changes nothing', async () => {
    const env = { DB: createTestD1() };
    let now = Date.parse('2026-11-01T10:00:00.000Z');
    let cookie = '';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      if (cookie) headers.set('cookie', cookie);
      now += 5;
      const res = await handleApi(new Request('https://daymark.test' + String(input), { ...init, headers }), env, now);
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0]!;
      return res;
    }) as typeof fetch;

    const res = await fetch('/api/auth/signup', {
      method: 'POST', headers: { 'X-Requested-With': 'daymark', 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'me@example.com', password: 'correct horse' }),
    });
    const userId = ((await res.json()) as { user: { id: string } }).user.id;
    const engine = new SyncEngine({ userId, storage: new MemoryStorage(), remote: createHttpRemote('/api/data'), now: () => new Date(now), schedule: () => () => {} });
    await engine.init();
    await engine.sync();

    const plan = planImport(sample(), userId);
    for (const it of plan.items) engine.upsert(it.table, it.id, it.fields, it.defaults);
    engine.upsert('profiles', userId, plan.profile!);
    await engine.sync(); await engine.sync();
    expect(engine.getStatus()).toMatchObject({ pending: 0, rejected: 0, conflicts: 0 });
    expect(engine.rows('habits')).toHaveLength(1);
    expect(engine.rows('xp_events')).toHaveLength(3);
    expect(engine.get('profiles', userId)).toMatchObject({ display_name: 'Syamim' });

    for (const it of planImport(sample(), userId).items) engine.upsert(it.table, it.id, it.fields, it.defaults);
    expect(engine.getStatus().pending).toBe(0);
  });
});
