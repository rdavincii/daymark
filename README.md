# Daymark

A calm habit tracker and daily journal that works offline and syncs across your devices.

Today dashboard · habits with schedule-aware streaks · planner with natural-language quick-add · gratitude journal · morning check-in and evening reflection · optional XP and badges · progress charts · search · export · installable PWA.

- **Deploy it (beginner, Windows):** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- **How it works (sync, conflicts, security, limits):** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Quick start
```powershell
npm install
copy .env.example .env.local   # then fill in your Supabase URL + publishable key
npm run dev
npm test
npm run build                  # output in dist/
```
Run `supabase/migrations/20261022000000_init.sql` in the Supabase SQL Editor first (see the guide).

Only the **public** Supabase URL and publishable key belong in `.env.local`. Never use a `service_role` / secret key in this app.
