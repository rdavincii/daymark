# How Daymark works

## Stack
React + TypeScript + Vite, Tailwind CSS, Lucide icons, Recharts (Progress page only, loaded on demand), Supabase (Postgres, Auth, Row Level Security, optional Realtime), Cloudflare Pages hosting, a PWA service worker (vite-plugin-pwa).

## Local-first data
The screen always reads from memory, which is loaded from **IndexedDB** (one database per user on the device). Every edit is applied immediately, saved to IndexedDB, and queued as a *pending mutation* (one per record, coalesced). A sync loop pushes the queue to Supabase, then pulls changes made elsewhere. The badge shows **Syncing / Synced / Offline / Sync failed**. localStorage is used only for tiny conveniences (the last user for offline start-up, reminders already shown today), never as the database.

Triggers for sync: app start, coming back online, the app becoming visible, every 60 s while visible, and Realtime events (an accelerator only; sync is correct without it).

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
- Browser code only ever contains the public URL and publishable key. No service-role or secret key anywhere.
- RLS is enabled **and forced** on every table; policies allow only `auth.uid() = user_id`. A composite foreign key stops a row from referencing another user’s habit.
- The XP and badge ledgers are insert-only (no update/delete grants).
- Deletes are soft (tombstones) so deletions sync; private text is wiped on delete by a database trigger (and locally).
- Account deletion uses a `SECURITY DEFINER` function that removes only the caller’s own auth user (cascading to their data). No admin key needed.
- Passwords are handled by Supabase Auth only; nothing password-like is stored in app tables.

## Reminders (honest version)
In-app only: they show while Daymark is open (or reopened) within a window around the chosen time, respecting quiet hours, with an optional system notification when permitted. Nothing fires when the app is closed. That would need a push server.

## Not implemented
Calendar integration; background/push notifications; any paid AI (the quick-add task parser is rule-based and runs on your device).

## Tests
`npm test` runs: streak and schedule logic, date/time-zone helpers, the quick-add parser, XP and badges, merge rules, the sync engine against a fake two-device server (offline queue, conflicts, retries, duplicates), IndexedDB storage, user actions, export, response validation, and **real Postgres (PGlite) tests of the SQL and RLS** including cross-user isolation.
