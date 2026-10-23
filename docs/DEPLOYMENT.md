# Deploying Daymark (beginner guide for Windows)

You will: install a few tools, create a free Supabase project (the database and sign-in), run Daymark on your own computer, then publish it on Cloudflare Pages so you can open it on your phone. Plan for about 45–60 minutes the first time.

**Costs:** nothing. Supabase, Cloudflare Pages and GitHub all have free plans that are enough for personal use. Daymark uses no paid AI or paid API. Free-tier limits are in section 16.

> **Never share or commit a “service_role” or “secret” key.** Daymark only ever needs the *public* URL and *publishable* key. If a page asks for anything else, stop.

---

## 1. Prerequisites

Install these on Windows (all free):

| Tool | Why | Get it |
|---|---|---|
| **Node.js 20.19 or newer (LTS)** | runs and builds the app | https://nodejs.org (choose “LTS”, accept defaults) |
| **Git** | uploads your code to GitHub | https://git-scm.com/download/win (accept defaults) |
| **VS Code** (optional) | easy file editing | https://code.visualstudio.com |
| **A GitHub account** | Cloudflare builds from it | https://github.com |
| **A Supabase account** | database + sign-in | https://supabase.com |
| **A Cloudflare account** | hosting | https://dash.cloudflare.com/sign-up |

Check the install: open **PowerShell** (Start menu → type “PowerShell”) and run:

```powershell
node --version
npm --version
git --version
```

Each should print a version number (Node should be `v20.19` or higher; `v22` is fine).

## 2. Project folder structure

Put the project somewhere simple, for example `C:\Users\<you>\daymark`. It should look like this:

```
daymark/
├─ .env.example            ← names of the settings (no secrets)
├─ .gitignore              ← keeps .env.local and node_modules out of Git
├─ index.html
├─ package.json
├─ vite.config.ts
├─ tsconfig.json
├─ public/                 ← icons, _redirects (makes page refresh work)
├─ src/
│  ├─ main.tsx, App.tsx, index.css
│  ├─ auth/                ← sign-in logic
│  ├─ data/                ← offline-first sync engine
│  ├─ features/            ← today, habits, planner, journal, progress, settings, search
│  ├─ lib/                 ← dates, streaks, XP, quick-add parser, export
│  ├─ ui/                  ← buttons, cards, sheets
│  └─ types/
├─ supabase/
│  └─ migrations/20261022000000_init.sql   ← the database schema + security rules
├─ tests/                  ← automated tests
└─ docs/
```

## 3. Create a free Supabase project

1. Go to https://supabase.com/dashboard and sign in.
2. Click **New project**. Choose your organization (the default is fine).
3. **Name:** `daymark`. **Database password:** click *Generate*, and **save it in a password manager**. (Daymark never uses it. It’s only for direct database access.)
4. **Region:** pick the one closest to you.
5. Plan: **Free**. Click **Create new project** and wait 1–2 minutes.

## 4. Run the database SQL (schema + security)

1. In the Supabase dashboard open **SQL Editor** (left sidebar) → **New query**.
2. Open `supabase/migrations/20261022000000_init.sql` in VS Code or Notepad, select all, copy.
3. Paste it into the SQL Editor and click **Run**.
4. You should see “Success. No rows returned.” If you see an error, see section 17.
5. Check: **Table Editor** should list `profiles`, `habits`, `habit_completions`, `plans`, `gratitude_entries`, `journal_entries`, `daily_checkins`, `xp_events`, `achievements`. Each shows an **RLS enabled** badge. RLS (Row Level Security) is what makes sure you can only ever read and change your own rows.

Run the file **once**. If you ever need to start over, create a fresh Supabase project rather than re-running it.

## 5. Find the project URL and publishable key

1. Dashboard → **Project Settings** (gear icon) → **API Keys** (or **Data API**).
2. Copy the **Project URL**, like `https://abcdefghijklmnop.supabase.co`.
3. Copy the **Publishable key** (starts with `sb_publishable_…`). If your project only shows the older **anon** key, that works too.
4. **Do not** copy the `secret` or `service_role` key.

## 6. Configure local environment variables

1. In the project folder, copy `.env.example` to a new file named **`.env.local`** (PowerShell: `Copy-Item .env.example .env.local`).
2. Open `.env.local` and fill in:

```
VITE_SUPABASE_URL=https://abcdefghijklmnop.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_xxxxxxxxxxxxxxxx
```

`.env.local` is ignored by Git, so it will not be uploaded.

## 7. Run the app locally

```powershell
cd C:\Users\<you>\daymark
npm install
npm run dev
```

Open the address it prints (usually http://localhost:5173). If you see “Almost ready”, the two settings are missing. Re-check `.env.local`, then stop (Ctrl+C) and run `npm run dev` again.

### Allow local sign-in links (do this now)

Supabase → **Authentication** → **URL Configuration**:
- **Site URL:** `http://localhost:5173` (you will change this to your live address in section 13).
- **Redirect URLs:** add `http://localhost:5173/**`

While you are in **Authentication → Sign In / Providers → Email**, you can switch **Confirm email** off for easier personal testing. Leave it on if you prefer: sign-up will then ask you to click a link in your email first.

## 8. Test the core features

Work through this checklist:

1. **Create an account** (email + password of 8+ characters), and sign in.
2. **Today:** pick a starter habit and tick it. The ring should fill and a streak should appear.
3. **Habits:** add your own habit, choose a schedule (e.g. weekdays), open it to see its history.
4. **Planner:** type `Dentist friday at 3pm` in quick-add and check the date and time it understood.
5. **Journal:** add a gratitude line, write a journal entry, finish a morning check-in.
6. **Progress:** your data appears. With nothing yet, honest empty states show instead of fake numbers.
7. **Settings → Your data → Export** downloads a file.
8. **Offline test:** in Chrome press F12 → **Network** → set “Offline”, tick a habit. The badge shows **Offline**. Set back to “No throttling” and it returns to **Synced**.

Run the automated tests any time with `npm test`.

## 9. Build the production version

```powershell
npm run build
```

This checks the code for type errors and creates the `dist` folder. To try the built app locally: `npm run preview`.

## 10. Deploy to Cloudflare Pages (GitHub workflow)

**a) Put the code on GitHub**

1. On github.com click **New repository**, name it `daymark`, set it to **Private**, don’t add a README, and create it.
2. In PowerShell, in your project folder:

```powershell
git init
git add .
git commit -m "Daymark"
git branch -M main
git remote add origin https://github.com/<your-username>/daymark.git
git push -u origin main
```

Before pushing, run `git status` and confirm `.env.local` is **not** listed. (It shouldn’t be.)

**b) Create the Pages project**

1. Cloudflare dashboard → **Workers & Pages** → **Create application** → the **Pages** tab → **Connect to Git**. (If you only see Workers options, look for the “Looking to deploy Pages? Get started” link.)
2. Authorize GitHub, choose the `daymark` repository, click **Begin setup**.
3. Settings:

| Setting | Value |
|---|---|
| Production branch | `main` |
| Framework preset | `None` (or `Vite`) |
| **Build command** | `npm run build` |
| **Build output directory** | `dist` |
| Root directory | *(leave empty)* |

## 11. Environment variables on Cloudflare

Still on the setup page (or later in **Settings → Variables and Secrets**), add these as **plain text** variables for **Production** (and Preview if you use it):

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | your Project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | your publishable key |
| `NODE_VERSION` | `22` |

These values are baked into the app when it’s built. That is expected and safe: they are *public* values, and your data is protected by RLS, not by hiding the key. **If you add or change a variable later, trigger a new deployment** (Deployments → Retry deployment), otherwise the old build keeps the old values.

Click **Save and Deploy**. After a minute or two you get an address like `https://daymark.pages.dev`.

## 12. Page refresh and deep links

`public/_redirects` contains `/* /index.html 200`, so opening `/habits` directly or pressing refresh works. Nothing else to do.

## 13. Supabase redirect URLs for local and live

Supabase → **Authentication** → **URL Configuration**:

- **Site URL:** `https://daymark.pages.dev` (your real address)
- **Redirect URLs** (add all):
  - `http://localhost:5173/**`
  - `https://daymark.pages.dev/**`
  - `https://*.daymark.pages.dev/**` (only if you use Cloudflare preview deployments)

Without this, confirmation and password-reset emails link to the wrong place or are rejected.

## 14. Install on iPhone and iPad

1. Open your live address in **Safari** (it must be Safari, not Chrome, for installing on iOS).
2. Tap **Share** → **Add to Home Screen** → **Add**.
3. Open Daymark from the new icon. It runs full-screen.

**Honest limits on iOS:**
- Reminders only appear while the app is open or when you come back to it. Daymark cannot wake a closed app. (That needs a paid-style push setup, which this version doesn’t use.)
- Changes sync when the app is opened or in use; iOS doesn’t reliably allow background sync.
- iOS can erase a web app’s on-device storage if you don’t use it for a long time. Your account copy in Supabase is the safe one, and your device re-downloads it when you sign in.
- Calendar integration is not implemented.

On Android (Chrome): menu → **Install app**.

## 15. Check that a change on one device appears on another

1. Sign in with the **same account** on your computer and your phone.
2. On the computer, tick a habit or add a gratitude line. Watch the badge: **Syncing → Synced**.
3. On the phone, bring the app to the front (or pull it open again). Within about a minute the change appears; usually in seconds if Realtime is on.
4. Offline test: put the phone in airplane mode, add a plan, then turn it off. The plan reaches your computer after the phone shows **Synced**.
5. If both devices edit the same field while offline, Daymark never silently overwrites. It keeps the other device’s value and shows a notice; **Settings → Sync** lets you choose which to keep.

## 16. Free-tier limits worth knowing

(Limits change. Check the providers’ pricing pages for current numbers.)

- **Supabase Free:** a small database (hundreds of MB, far more than a personal journal needs) and limited monthly bandwidth. **Free projects are paused after about a week without activity.** If your app stops working after a long break, open the Supabase dashboard and click **Restore project**. Your data is kept, and Daymark’s on-device copy keeps working offline meanwhile. Supabase free has no automatic backups you can rely on, so use **Settings → Export** now and then.
- **Cloudflare Pages Free:** a monthly cap on builds and files per site, with unlimited bandwidth for static sites. Plenty for this project.
- **GitHub:** private repositories are free.

## 17. Troubleshooting

**Build / install**
- `npm` is not recognized → close and reopen PowerShell after installing Node. Still failing: reinstall Node LTS.
- `npm install` fails with `EACCES`/permissions → run PowerShell as normal user (not in `C:\Program Files`), and put the project under your user folder.
- Cloudflare build fails with a Node version error → add `NODE_VERSION = 22`.
- Cloudflare build fails with TypeScript errors → run `npm run build` locally; fix or share the first error line.
- Page is blank on Cloudflare but fine locally → almost always missing variables (section 11). Add them and **retry deployment**.
- Opening `/habits` directly gives 404 → confirm `public/_redirects` was committed.

**Sign-in**
- “Almost ready” screen → variables missing or misspelled (they must start with `VITE_`).
- Confirmation link opens a wrong or “localhost refused” page → fix **Site URL / Redirect URLs** (section 13).
- “Email not confirmed” → click the email link, or turn off **Confirm email** while testing.
- Emails don’t arrive → check spam. Supabase’s built-in email sender is rate-limited (a few per hour) and is meant for testing.
- Signed out unexpectedly after a long offline period → sign in again. Changes saved on the device are kept until you sign out.

**Database**
- SQL Editor error “already exists” → the file was run before. Don’t re-run it; use a fresh project if needed.
- Everything shows **Sync failed** with a permission/“RLS” message → the SQL didn’t finish. Re-check section 4 and that all 9 tables exist.
- “relation … does not exist” → the SQL wasn’t run on *this* project.
- Data from one account never appears in another. That’s intended.

**Sync**
- Badge says **Offline** while your internet works → tap the badge to retry. Check the Supabase project isn’t paused.
- “Some changes could not be saved” → open **Settings → Sync** to retry or discard them.

**Deleting your account:** **Settings → Delete account** permanently removes your auth user and all your data, using a database function; no admin key is involved.
