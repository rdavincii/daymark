# Deploying Daymark (Cloudflare only)

Daymark runs entirely on Cloudflare:

| Piece | What it is |
|---|---|
| Cloudflare Pages project `daymark` | Hosts the app (https://daymark-c6h.pages.dev) and rebuilds on every push to `main`. |
| Pages Functions (`functions/api/[[path]].ts`) | The API: accounts and sync. Code in `server/`. |
| Cloudflare D1 database `daymark-db` | Stores accounts, sessions and your data. Bound to the Pages project as `DB`. |

## Already set up
- D1 database `daymark-db` created and the schema in `migrations/0001_init.sql` applied.
- Pages project settings → Bindings: D1 `DB` → `daymark-db` (Production and Preview).
- Build: command `npm run build`, output `dist`, env var `NODE_VERSION`.

## Everyday use
1. Push to `main` → Cloudflare builds and deploys automatically (about a minute).
2. Other branches get preview URLs (they share the same D1 database).

## Settings you may want
- **Restrict sign-ups:** Pages project → Settings → Variables and secrets → add `ALLOWED_EMAILS` = `you@example.com` (comma-separate several). Redeploy.
- **Database console:** Cloudflare dashboard → Storage & Databases → D1 → `daymark-db` → Console.

## Changing the database schema
Add a new file `migrations/0002_....sql` (never edit applied ones) and run it:
```powershell
npx wrangler d1 execute daymark-db --remote --file migrations/0002_....sql
```

## Starting from scratch (another Cloudflare account)
```powershell
npx wrangler login
npx wrangler d1 create daymark-db
npx wrangler d1 execute daymark-db --remote --file migrations/0001_init.sql
```
Then in the dashboard: Workers & Pages → Create → Pages → connect the GitHub repo, build command `npm run build`, output `dist`, and under Settings → Bindings add a D1 binding named `DB` pointing to `daymark-db`. Redeploy.

## Installing on your devices
- **iPhone / iPad:** open the URL in Safari → Share → Add to Home Screen.
- **Android:** open in Chrome → menu → Install app.
- **Desktop:** Chrome/Edge → install icon in the address bar.

Sign in with the same email and password on each device to share your data.

## Limits
- No password reset by email yet. That needs a custom domain (for Cloudflare Email Service). Keep your password in a password manager.
- Free-plan Cloudflare limits are far above what one person's habit tracker uses.
