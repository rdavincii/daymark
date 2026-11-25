# How Daymark works

## Stack
React + TypeScript + Vite, Tailwind CSS, Lucide icons, Recharts (Progress page only, loaded on demand), Cloudflare Pages (hosting) + Pages Functions (the API, `server/`) + Cloudflare D1 (SQLite database), a PWA service worker (vite-plugin-pwa).

## Local-first data
The screen always reads from memory, which is loaded from **IndexedDB** (one database per user on the device). Every edit is applied immediately, saved to IndexedDB, and queued as a *pending mutation* (one per record, coalesced). A sync loop pushes the queue to the Daymark API (`/api/data/...`), then pulls changes made elsewhere. The badge shows **Syncing / Synced / Offline / Sync failed**. localStorage is used only for tiny conveniences (the last user for offline start-up, reminders already shown today), never as the database.

Triggers for sync: app start, coming back online, the app becoming visible, and every 30 s while visible.

## Conflicts (two devices editing the same record)
Each row has a server-bumped `version`. A push says “update where version = what I last saw”.
- If nobody else changed it: it applies.
- If someone did: a **three-way, per-field merge** runs (what I started from / what I changed / what the server has now). Edits to *different* fields merge automatically.
- If both changed the *same* field differently: the server value stays, and the clash is kept for you in **Settings → Sync** (“keep other device’s” or “keep this device’s”). Nothing is silently lost.
- Delete beats a concurrent edit. Re-creating a deleted record restores it.
- Permanent server refusals (validation) become *rejected* changes you can retry or discard; temporary errors retry with backoff (2 s → 60 s).

## One-per-day records never duplicate
Completions, gratitude entries, check-ins, XP events and achievements use **deterministic UUIDv5 ids** built from (user, kind, date…), so two offline devices creating “today’s gratitude” produce the *same* row, which merges instead of duplicating. Recurring tasks create the next occurrence the same way.

## Dates and time zones
Dates are plain `YYYY-MM-DD` and times `HH:MM` (“floating”, no hidden UTC conversion), and day arithmetic is DST-safe. “Today” is computed in your chosen time zone (follows the device by default, or a fixed zone), and rolls over at midnight even while the app is open. Old entries keep the date they were made on.

## Streak and rate rules
- Unscheduled days are neutral (a weekday habit survives the weekend).
- Today still open is neutral; future days are never failures.
- Skipped days are neutral and left out of the completion rate.
- Weekly-target habits count in **weeks**; the week in progress never breaks a streak.
- A rate is `null` (shown “–”) when nothing was due. There is never a fake 0%.

## Rewards (restrained, optional)
XP is an **append-only ledger** keyed by `event_key`, so repeating an action can’t double-award. Daily caps (habits 80 XP, tasks 25 XP) stop gaming it. 13 badges, idempotent. All of it can be switched off in Settings; history is kept.

## Security
- Accounts are email + password. Passwords are hashed with PBKDF2-SHA256 (random salt per user); sign-in is rate-limited per email and per IP, and gives the same answer for unknown emails and wrong passwords.
- Sessions are random 256-bit tokens in an `HttpOnly; Secure; SameSite=Lax` cookie (`__Host-` prefixed), valid 90 days and refreshed while you use the app. Only a SHA-256 of each token is stored. Changing your password signs out your other devices.
- Every API request must carry `X-Requested-With: daymark` (blocks cross-site request forgery) and JSON bodies.
- Every query is scoped to the signed-in user's id on the server, which replaces Postgres Row Level Security. A completion can only reference the same user's habit.
- All writes are validated on the server (`server/tables.ts`: types, lengths, allowed values, cross-field rules, per-user unique keys). Ids, owner, timestamps and versions are server-managed.
- The XP and badge ledgers are insert-only.
- Deletes are soft (tombstones) so deletions sync; private text is wiped on delete by the server (and locally). Deleting a habit tombstones its history.
- Account deletion requires your password and removes your account, sessions and all records.
- No password reset by email yet (needs a custom domain for Cloudflare Email Service).
## Reminders (honest version)
In-app only: they show while Daymark is open (or reopened) within a window around the chosen time, respecting quiet hours, with an optional system notification when permitted. Nothing fires when the app is closed. That would need a push server.

## Workouts

Two synced tables, `workout_routines` (a rotation of days, each a list of exercises) and `workout_sessions` (one workout; the sets live in a JSON `log`). The server only size-checks the JSON, so the app reads it through `parseLog` / `parseRoutineDays`, which drop anything malformed.

All the rules are pure functions in `src/lib/workout/` (`catalog.ts` = muscles, exercises, templates; `analysis.ts` = the logic) and are covered by `tests/workout.test.ts`:

- **Volume:** a working set counts 1 for the primary muscle and 0.5 for each secondary muscle, over a rolling 7 days.
- **Rotation:** with a routine, the next day follows the last routine day you trained. If more than half of that day's muscles are still inside their recovery window, a better-fitting group is offered. Without a routine, it picks the rested group furthest behind its weekly range.
- **Suggestions:** double progression. Reach the top of the exercise's rep range on every working set, then add weight and restart at the bottom. Three flat sessions or repeated misses suggest a deload. The set count nudges up or down against the muscle's weekly range.
- Recovery hours, weekly set ranges and rep ranges are rules of thumb, not medical advice.

- **Gym or home:** a switch on the Workout page (a per-device preference, not synced). Home limits suggestions, templates and the exercise picker to bodyweight, dumbbell and skipping-rope exercises (`fitsPlace` in `catalog.ts`). Timed exercises (`unit: 'sec'`, e.g. plank, skipping) are logged in seconds in the reps box and progress by 5 seconds.

- **Goal and plan:** goal (build muscle, get stronger, lose fat, general fitness), training days and experience live in the profile's `onboarding.workout` JSON (synced, no migration; read with `parsePlan`). `src/lib/workout/goals.ts` turns them into rep ranges, starting sets, weekly volume targets (`volumeScale`), rest times and a recommended template (`recommend`).
- **Dates:** a workout can be started or moved to any past day (`startWorkout`, `moveWorkout`; never the future). Gratitude and check-in sheets on the Journal page also have a date picker.
- **Workout → habit:** finishing a workout calls `syncWorkoutHabit`, which marks the linked habit done for the workout's date (note "Logged from a workout"). The habit is the one chosen in Workout → Plan, else an active habit named like "workout/gym/exercise", else a new "Workout" habit. Deleting, reopening or moving the workout clears that tick only if it carries the workout note, so a tick made by hand is never removed. It earns the normal habit XP once per day.

IndexedDB moved to version 2 to add the two stores; the upgrade only creates missing stores, so existing data is untouched (tested).

- Training and rest days: `profiles.onboarding.workout.weekdays` (0 = Sunday) are the days the person trains; the rest are rest days, and the count of days is always saved with them. `lib/workout/week.ts` lays the routine days onto them in rotation (`weekPlan`), flags missed days, and says when today is a rest day (only once days are chosen). On a rest day Today and Workout show the rest message and the next session, with "Train anyway".

### Today card and Apple Watch
- Once a routine is active, Today shows `TodayWorkout`: the suggested day with its exercises, Start (opens `/workout?open=<session id>`), Continue if one is in progress, or done/rest states.
- Apple Watch: `WatchCard` (Plan tab) copies a routine day as plain text and walks through building a Custom workout in the Watch Workout app. Watch custom workouts are time/distance/open intervals only (no exercise names or reps), so the card suggests one Work interval per set plus a Recovery interval for rest. A PWA cannot be a watchOS app, start the Watch app or read HealthKit; no calendar/.ics export (the user declined it).

## Not implemented
Calendar integration; background/push notifications; any paid AI (the quick-add task parser is rule-based and runs on your device).

## Tests
`npm test` runs: streak and schedule logic, date/time-zone helpers, the quick-add parser, XP and badges, merge rules, the sync engine against a fake two-device server (offline queue, conflicts, retries, duplicates), IndexedDB storage, user actions, export, response validation, and **end-to-end API tests** (accounts, sessions, rate limits, validation, cross-user isolation, and two devices syncing through the real API) against Node's built-in SQLite standing in for D1.

## Skincare

- Settings (skin type, retinol experience, when the frequency was set, the two habit ids) live in `profiles.onboarding.skincare`, so no migration. Read with `parseSkincare()` in `lib/skincare.ts`.
- Rotation: vitamin C every morning (every other morning on sensitive skin) under SPF; at night, retinol on 2/3/4 spread-out nights by experience (sensitive skin capped at 2) and niacinamide on the recovery nights between.
- Each routine ticks its own habit ("Morning skincare", "Night skincare"), so skincare counts in Habits, the garden and XP. "Skin felt irritated" is stored as a note on that day's completion; irritation in the last 3 days pauses retinol, and four calm weeks with 8+ night routines suggests stepping up.
- Suggestions are general guidance (concentrations, sunscreen, one new active at a time, no retinol with AHA/BHA, pregnancy caution), not medical advice.
