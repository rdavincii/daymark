# Daymark

A calm habit tracker and daily journal that works offline and syncs across your devices.

Today dashboard · habits with schedule-aware streaks · planner with natural-language quick-add · gratitude journal · morning check-in and evening reflection · optional XP and badges · progress charts · search · export · installable PWA.

- **Deploy it (beginner, Windows):** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- **How it works (sync, conflicts, security, limits):** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Quick start
```powershell
npm install
npm run dev      # UI only (no API); sign-in needs the Cloudflare backend below
npm test         # includes end-to-end tests of the API against a local SQLite "D1"
npm run build    # output in dist/
```

## Backend: Cloudflare only
- **Hosting:** Cloudflare Pages (project `daymark`), auto-deployed from `main`.
- **API:** Pages Functions in `functions/api/[[path]].ts` → `server/app.ts` (accounts + sync).
- **Database:** Cloudflare D1 `daymark-db`, bound to the Pages project as `DB`. Schema: `migrations/0001_init.sql`.
- **Accounts:** email + password, session in an HttpOnly cookie. Sign in on every device with the same email to share your data.
- Optional: set a Pages environment variable `ALLOWED_EMAILS` (comma-separated) to stop anyone else from creating an account.

To test the full stack locally: `npm run build` then `npx wrangler pages dev dist --d1 DB=daymark-db` (apply `migrations/0001_init.sql` to the local D1 first with `npx wrangler d1 execute daymark-db --local --file migrations/0001_init.sql`).