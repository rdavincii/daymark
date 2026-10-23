-- =============================================================================
-- Daymark database schema + Row Level Security
-- Run this ONCE in Supabase: Dashboard -> SQL Editor -> New query -> paste -> Run.
--
-- Design notes (read these, they explain the "why"):
--  * Every record has a client-generated UUID `id`, so the app can create records
--    offline and sync them later without clashes.
--  * Calendar dates (`local_date`, `plan_date`) are plain DATE values and times are
--    plain TIME values ("floating" local time). They are NOT timestamps, so an entry
--    written for 22 Oct stays on 22 Oct when you travel or change device time zone.
--  * `version` is bumped by the database on every update. The app sends the version
--    it last saw; if the row has moved on, the app knows another device edited it
--    and resolves the conflict instead of silently overwriting.
--  * Deleting sets `deleted_at` (a "tombstone") so other devices learn about the
--    deletion when they sync. A trigger wipes the private text at that moment.
--  * Row Level Security (RLS) is ON for every table. A signed-in user can only see
--    and change rows where user_id = their own id. This is enforced by Postgres,
--    not by the app.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Generic trigger functions
-- ---------------------------------------------------------------------------

-- On INSERT: the server decides version and updated_at; created_at may be set by
-- the client (offline creation time) but never in the future.
create or replace function public.dm_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.version    := 1;
  new.created_at := least(coalesce(new.created_at, now()), now());
  new.updated_at := now();
  return new;
end;
$$;

-- On UPDATE: identity/ownership columns can never change, version always goes up,
-- updated_at is strictly increasing (used as the sync cursor).
create or replace function public.dm_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.id         := old.id;
  new.user_id    := old.user_id;
  new.created_at := old.created_at;
  new.version    := old.version + 1;
  new.updated_at := greatest(now(), old.updated_at + interval '1 microsecond');
  return new;
end;
$$;

-- profiles has no separate user_id column (its id IS the user id).
create or replace function public.dm_profile_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.id         := old.id;
  new.created_at := old.created_at;
  new.version    := old.version + 1;
  new.updated_at := greatest(now(), old.updated_at + interval '1 microsecond');
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles: one row per user, holds settings that follow you across devices
-- ---------------------------------------------------------------------------
create table public.profiles (
  id                   uuid primary key references auth.users (id) on delete cascade,
  display_name         text not null default 'Friend' check (char_length(display_name) between 1 and 60),
  tz_mode              text not null default 'auto'   check (tz_mode in ('auto', 'fixed')),
  timezone             text not null default 'UTC'    check (char_length(timezone) between 1 and 64),
  week_start           smallint not null default 1    check (week_start in (0, 1, 6)),  -- 0 Sun, 1 Mon, 6 Sat
  theme                text not null default 'system' check (theme in ('light', 'dark', 'system')),
  date_format          text not null default 'auto'   check (date_format in ('auto', 'dmy', 'mdy', 'ymd')),
  time_format          text not null default 'auto'   check (time_format in ('auto', '12h', '24h')),
  gamification_enabled boolean not null default true,
  weekly_goal_days     smallint not null default 5 check (weekly_goal_days between 1 and 7),  -- "active days per week" goal
  reminders            jsonb not null default '{}'::jsonb
                       check (jsonb_typeof(reminders) = 'object' and pg_column_size(reminders) < 4096),
  prompts              jsonb not null default '{}'::jsonb
                       check (jsonb_typeof(prompts) = 'object' and pg_column_size(prompts) < 8192),
  onboarding           jsonb not null default '{}'::jsonb
                       check (jsonb_typeof(onboarding) = 'object' and pg_column_size(onboarding) < 2048),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  deleted_at           timestamptz,
  version              integer not null default 1
);

-- Automatically create the profile row when someone signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
                  nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
                  'Friend'), 60)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- habits
-- ---------------------------------------------------------------------------
create table public.habits (
  id             uuid primary key,
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 80),
  description    text check (char_length(description) <= 500),
  category       text not null default 'custom'
                 check (category in ('health','fitness','learning','productivity','personal','mindfulness','finance','relationships','custom')),
  icon           text not null default 'sparkles' check (char_length(icon) between 1 and 40),
  color          text check (color ~ '^#[0-9a-fA-F]{6}$'),
  frequency_type text not null default 'daily' check (frequency_type in ('daily', 'weekdays', 'weekly_target')),
  weekdays       smallint[] not null default '{}'::smallint[]
                 check (weekdays <@ array[0,1,2,3,4,5,6]::smallint[]),            -- 0 Sun .. 6 Sat
  weekly_target  smallint check (weekly_target between 1 and 7),
  target_value   numeric(10,2) check (target_value > 0),
  target_unit    text check (char_length(target_unit) <= 20),
  reminder_time  time,
  start_date     date not null default current_date,                              -- "creation date" (local calendar date)
  archived_at    timestamptz,
  sort_order     integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  version        integer not null default 1,
  constraint habits_weekdays_required
    check (frequency_type <> 'weekdays' or cardinality(weekdays) > 0),
  constraint habits_weekly_target_required
    check (frequency_type <> 'weekly_target' or weekly_target is not null),
  constraint habits_unit_needs_target
    check (target_unit is null or target_value is not null),
  -- lets child tables prove the habit belongs to the SAME user (see habit_completions)
  constraint habits_id_user_unique unique (id, user_id)
);

-- ---------------------------------------------------------------------------
-- habit_completions: one row per habit per calendar day
-- ---------------------------------------------------------------------------
create table public.habit_completions (
  id          uuid primary key,   -- deterministic (derived from habit + date) so two offline devices cannot duplicate
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  habit_id    uuid not null,
  local_date  date not null,
  status      text not null default 'done' check (status in ('done', 'skipped', 'progress')),
  value       numeric(12,2) check (value >= 0),
  note        text check (char_length(note) <= 500),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  version     integer not null default 1,
  constraint habit_completions_unique_day unique (habit_id, local_date),
  -- Composite FK: the habit must exist AND belong to this same user. (Plain foreign keys
  -- ignore RLS, so without this a user could point a row at someone else's habit id.)
  constraint habit_completions_habit_fk
    foreign key (habit_id, user_id) references public.habits (id, user_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- plans: tasks, appointments, events, goals, deadlines, notes, reminders
-- ---------------------------------------------------------------------------
create table public.plans (
  id               uuid primary key,
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title            text not null check (char_length(title) between 1 and 200),
  notes            text check (char_length(notes) <= 5000),
  kind             text not null default 'task'
                   check (kind in ('task','appointment','event','goal','deadline','note','reminder')),
  plan_date        date not null,
  all_day          boolean not null default false,
  start_time       time,
  end_time         time,
  priority         smallint not null default 0 check (priority between 0 and 3),   -- 0 none, 1 low, 2 medium, 3 high
  category         text check (char_length(category) <= 40),
  status           text not null default 'open' check (status in ('open', 'done')),
  completed_at     timestamptz,
  recurrence       text check (recurrence in ('daily', 'weekdays', 'weekly', 'monthly')),
  recurrence_until date,
  series_id        uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  version          integer not null default 1,
  constraint plans_time_order    check (start_time is null or end_time is null or end_time >= start_time),
  constraint plans_allday_notime check (not all_day or (start_time is null and end_time is null)),
  constraint plans_end_needs_start check (end_time is null or start_time is not null)
);

-- ---------------------------------------------------------------------------
-- gratitude_entries: one row per day
-- ---------------------------------------------------------------------------
create table public.gratitude_entries (
  id             uuid primary key,   -- deterministic per (user, date)
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  local_date     date not null,
  grateful_1     text check (char_length(grateful_1) <= 1000),
  grateful_2     text check (char_length(grateful_2) <= 1000),
  grateful_3     text check (char_length(grateful_3) <= 1000),
  person         text check (char_length(person) <= 1000),
  happy_moment   text check (char_length(happy_moment) <= 1000),
  learned        text check (char_length(learned) <= 1000),
  achievement    text check (char_length(achievement) <= 1000),
  free_text      text check (char_length(free_text) <= 5000),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  version        integer not null default 1,
  constraint gratitude_unique_day unique (user_id, local_date)
);

-- ---------------------------------------------------------------------------
-- journal_entries: free writing, any number per day
-- ---------------------------------------------------------------------------
create table public.journal_entries (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  local_date  date not null,
  title       text not null default '' check (char_length(title) <= 200),
  body        text not null default '' check (char_length(body) <= 20000),
  mood        smallint check (mood between 1 and 5),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  version     integer not null default 1
);

-- ---------------------------------------------------------------------------
-- daily_checkins: morning check-in + evening reflection, one row per day.
-- (Evening "grateful" and "learned" live in gratitude_entries so there is one
--  source of truth; the reflection screen reads and writes them there.)
-- ---------------------------------------------------------------------------
create table public.daily_checkins (
  id                    uuid primary key,   -- deterministic per (user, date)
  user_id               uuid not null default auth.uid() references auth.users (id) on delete cascade,
  local_date            date not null,
  morning_mood          smallint check (morning_mood between 1 and 5),
  morning_priority      text check (char_length(morning_priority) <= 500),
  morning_meaningful    text check (char_length(morning_meaningful) <= 1000),
  morning_remember      text check (char_length(morning_remember) <= 1000),
  morning_completed_at  timestamptz,
  evening_mood          smallint check (evening_mood between 1 and 5),
  evening_went_well     text check (char_length(evening_went_well) <= 2000),
  evening_improve       text check (char_length(evening_improve) <= 2000),
  evening_tomorrow      text check (char_length(evening_tomorrow) <= 500),
  evening_completed_at  timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  deleted_at            timestamptz,
  version               integer not null default 1,
  constraint checkins_unique_day unique (user_id, local_date)
);

-- ---------------------------------------------------------------------------
-- xp_events: append-only reward ledger. event_key is unique per user, which is
-- what makes rewards idempotent: toggling a habit off and on again cannot earn
-- XP twice, and editing an entry never removes XP already earned.
-- ---------------------------------------------------------------------------
create table public.xp_events (
  id          uuid primary key,   -- deterministic from event_key
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  event_key   text not null check (char_length(event_key) between 1 and 200),
  kind        text not null check (kind in ('habit','gratitude','journal','checkin_morning','checkin_evening','plan','weekly_goal','milestone')),
  xp          integer not null check (xp between 0 and 100),
  local_date  date not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  version     integer not null default 1,
  constraint xp_events_unique_key unique (user_id, event_key)
);

-- ---------------------------------------------------------------------------
-- achievements: append-only badges
-- ---------------------------------------------------------------------------
create table public.achievements (
  id          uuid primary key,   -- deterministic from key
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key         text not null check (char_length(key) between 1 and 80),
  earned_on   date not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  version     integer not null default 1,
  constraint achievements_unique_key unique (user_id, key)
);

-- ---------------------------------------------------------------------------
-- Triggers: version / timestamps
-- ---------------------------------------------------------------------------
create trigger profiles_bi          before insert on public.profiles          for each row execute function public.dm_before_insert();
create trigger profiles_bu          before update on public.profiles          for each row execute function public.dm_profile_before_update();

create trigger habits_bi            before insert on public.habits            for each row execute function public.dm_before_insert();
create trigger habits_bu            before update on public.habits            for each row execute function public.dm_before_update();
create trigger habit_completions_bi before insert on public.habit_completions for each row execute function public.dm_before_insert();
create trigger habit_completions_bu before update on public.habit_completions for each row execute function public.dm_before_update();
create trigger plans_bi             before insert on public.plans             for each row execute function public.dm_before_insert();
create trigger plans_bu             before update on public.plans             for each row execute function public.dm_before_update();
create trigger gratitude_bi         before insert on public.gratitude_entries for each row execute function public.dm_before_insert();
create trigger gratitude_bu         before update on public.gratitude_entries for each row execute function public.dm_before_update();
create trigger journal_bi           before insert on public.journal_entries   for each row execute function public.dm_before_insert();
create trigger journal_bu           before update on public.journal_entries   for each row execute function public.dm_before_update();
create trigger checkins_bi          before insert on public.daily_checkins    for each row execute function public.dm_before_insert();
create trigger checkins_bu          before update on public.daily_checkins    for each row execute function public.dm_before_update();
create trigger xp_events_bi         before insert on public.xp_events         for each row execute function public.dm_before_insert();
create trigger achievements_bi      before insert on public.achievements      for each row execute function public.dm_before_insert();

-- ---------------------------------------------------------------------------
-- Triggers: when a record is deleted (deleted_at set), wipe its private content.
-- Only a content-free tombstone remains, so other devices still learn about the
-- deletion but the text is gone from the database.
-- ---------------------------------------------------------------------------
create or replace function public.dm_wipe_habit() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.deleted_at is not null then
    new.name := 'deleted'; new.description := null; new.target_unit := null; new.reminder_time := null;
    -- tombstone the history too, so other devices drop it
    update public.habit_completions
       set deleted_at = coalesce(deleted_at, now()), note = null, value = null
     where habit_id = new.id and deleted_at is null;
  end if;
  return new;
end; $$;

create or replace function public.dm_wipe_completion() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.deleted_at is not null then new.note := null; new.value := null; end if;
  return new;
end; $$;

create or replace function public.dm_wipe_plan() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.deleted_at is not null then new.title := 'deleted'; new.notes := null; new.category := null; end if;
  return new;
end; $$;

create or replace function public.dm_wipe_gratitude() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.deleted_at is not null then
    new.grateful_1 := null; new.grateful_2 := null; new.grateful_3 := null; new.person := null;
    new.happy_moment := null; new.learned := null; new.achievement := null; new.free_text := null;
  end if;
  return new;
end; $$;

create or replace function public.dm_wipe_journal() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.deleted_at is not null then new.title := ''; new.body := ''; new.mood := null; end if;
  return new;
end; $$;

create or replace function public.dm_wipe_checkin() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.deleted_at is not null then
    new.morning_mood := null; new.morning_priority := null; new.morning_meaningful := null; new.morning_remember := null;
    new.morning_completed_at := null; new.evening_mood := null; new.evening_went_well := null;
    new.evening_improve := null; new.evening_tomorrow := null; new.evening_completed_at := null;
  end if;
  return new;
end; $$;

create trigger habits_wipe            before update on public.habits            for each row execute function public.dm_wipe_habit();
create trigger habit_completions_wipe before update on public.habit_completions for each row execute function public.dm_wipe_completion();
create trigger plans_wipe             before update on public.plans             for each row execute function public.dm_wipe_plan();
create trigger gratitude_wipe         before update on public.gratitude_entries for each row execute function public.dm_wipe_gratitude();
create trigger journal_wipe           before update on public.journal_entries   for each row execute function public.dm_wipe_journal();
create trigger checkins_wipe          before update on public.daily_checkins    for each row execute function public.dm_wipe_checkin();

-- ---------------------------------------------------------------------------
-- Indexes (the app pulls "everything changed since X" for sync)
-- ---------------------------------------------------------------------------
create index profiles_sync_idx          on public.profiles (updated_at);
create index habits_sync_idx            on public.habits (user_id, updated_at);
create index habit_completions_sync_idx on public.habit_completions (user_id, updated_at);
create index habit_completions_day_idx  on public.habit_completions (habit_id, local_date);
create index plans_sync_idx             on public.plans (user_id, updated_at);
create index plans_date_idx             on public.plans (user_id, plan_date);
create index gratitude_sync_idx         on public.gratitude_entries (user_id, updated_at);
create index journal_sync_idx           on public.journal_entries (user_id, updated_at);
create index checkins_sync_idx          on public.daily_checkins (user_id, updated_at);
create index xp_events_sync_idx         on public.xp_events (user_id, updated_at);
create index achievements_sync_idx      on public.achievements (user_id, updated_at);

-- ---------------------------------------------------------------------------
-- ROW LEVEL SECURITY
-- (select auth.uid()) is wrapped in a sub-select so Postgres evaluates it once per
-- query instead of once per row.
-- ---------------------------------------------------------------------------
alter table public.profiles          enable row level security;
alter table public.habits            enable row level security;
alter table public.habit_completions enable row level security;
alter table public.plans             enable row level security;
alter table public.gratitude_entries enable row level security;
alter table public.journal_entries   enable row level security;
alter table public.daily_checkins    enable row level security;
alter table public.xp_events         enable row level security;
alter table public.achievements      enable row level security;

-- Make sure RLS also applies to the table owner role used by migrations.
alter table public.profiles          force row level security;
alter table public.habits            force row level security;
alter table public.habit_completions force row level security;
alter table public.plans             force row level security;
alter table public.gratitude_entries force row level security;
alter table public.journal_entries   force row level security;
alter table public.daily_checkins    force row level security;
alter table public.xp_events         force row level security;
alter table public.achievements      force row level security;

-- profiles (no delete policy: accounts are removed with delete_my_account())
create policy "profiles_select_own" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "profiles_insert_own" on public.profiles for insert to authenticated with check (id = (select auth.uid()));
create policy "profiles_update_own" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- habits
create policy "habits_select_own" on public.habits for select to authenticated using (user_id = (select auth.uid()));
create policy "habits_insert_own" on public.habits for insert to authenticated with check (user_id = (select auth.uid()));
create policy "habits_update_own" on public.habits for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "habits_delete_own" on public.habits for delete to authenticated using (user_id = (select auth.uid()));

-- habit_completions
create policy "habit_completions_select_own" on public.habit_completions for select to authenticated using (user_id = (select auth.uid()));
create policy "habit_completions_insert_own" on public.habit_completions for insert to authenticated with check (user_id = (select auth.uid()));
create policy "habit_completions_update_own" on public.habit_completions for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "habit_completions_delete_own" on public.habit_completions for delete to authenticated using (user_id = (select auth.uid()));

-- plans
create policy "plans_select_own" on public.plans for select to authenticated using (user_id = (select auth.uid()));
create policy "plans_insert_own" on public.plans for insert to authenticated with check (user_id = (select auth.uid()));
create policy "plans_update_own" on public.plans for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "plans_delete_own" on public.plans for delete to authenticated using (user_id = (select auth.uid()));

-- gratitude_entries
create policy "gratitude_select_own" on public.gratitude_entries for select to authenticated using (user_id = (select auth.uid()));
create policy "gratitude_insert_own" on public.gratitude_entries for insert to authenticated with check (user_id = (select auth.uid()));
create policy "gratitude_update_own" on public.gratitude_entries for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "gratitude_delete_own" on public.gratitude_entries for delete to authenticated using (user_id = (select auth.uid()));

-- journal_entries
create policy "journal_select_own" on public.journal_entries for select to authenticated using (user_id = (select auth.uid()));
create policy "journal_insert_own" on public.journal_entries for insert to authenticated with check (user_id = (select auth.uid()));
create policy "journal_update_own" on public.journal_entries for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "journal_delete_own" on public.journal_entries for delete to authenticated using (user_id = (select auth.uid()));

-- daily_checkins
create policy "checkins_select_own" on public.daily_checkins for select to authenticated using (user_id = (select auth.uid()));
create policy "checkins_insert_own" on public.daily_checkins for insert to authenticated with check (user_id = (select auth.uid()));
create policy "checkins_update_own" on public.daily_checkins for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "checkins_delete_own" on public.daily_checkins for delete to authenticated using (user_id = (select auth.uid()));

-- xp_events and achievements: read + append only. No update/delete policy exists, so
-- earned progress can never be removed or altered from the client.
create policy "xp_events_select_own" on public.xp_events for select to authenticated using (user_id = (select auth.uid()));
create policy "xp_events_insert_own" on public.xp_events for insert to authenticated with check (user_id = (select auth.uid()));
create policy "achievements_select_own" on public.achievements for select to authenticated using (user_id = (select auth.uid()));
create policy "achievements_insert_own" on public.achievements for insert to authenticated with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Table privileges: signed-in users only; the anonymous role gets nothing.
-- (RLS decides WHICH rows; these grants decide whether the API may touch the table.)
-- ---------------------------------------------------------------------------
revoke all on public.profiles, public.habits, public.habit_completions, public.plans,
              public.gratitude_entries, public.journal_entries, public.daily_checkins,
              public.xp_events, public.achievements
  from anon, authenticated;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.habits, public.habit_completions, public.plans,
      public.gratitude_entries, public.journal_entries, public.daily_checkins to authenticated;
grant select, insert on public.xp_events, public.achievements to authenticated;

-- ---------------------------------------------------------------------------
-- Account deletion: lets a signed-in user delete THEIR OWN account and all their
-- data (every table above cascades from auth.users). It runs with elevated rights
-- but only ever deletes auth.uid(), so no service-role key is needed in the app.
-- ---------------------------------------------------------------------------
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime (optional): lets other open devices hear about changes instantly.
-- Realtime still respects RLS, so you only ever receive your own rows.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.profiles, public.habits, public.habit_completions, public.plans,
      public.gratitude_entries, public.journal_entries, public.daily_checkins,
      public.xp_events, public.achievements;
  end if;
end;
$$;
