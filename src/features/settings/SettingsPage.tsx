import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Download, LogOut, Trash2, Upload } from 'lucide-react';
import { Button } from '@/ui/Button';
import { Card, Section } from '@/ui/Card';
import { Segmented, Select, TextInput, Toggle } from '@/ui/Field';
import { SyncBadge } from '@/ui/SyncBadge';
import { useConfirm } from '@/ui/Confirm';
import { useAuth } from '@/auth/AuthProvider';
import { validateDisplayName, validatePassword } from '@/auth/validation';
import { useEngine, useSyncStatus } from '@/data/DataProvider';
import { useSettings } from '@/data/settings';
import { TABLES, type TableName } from '@/types/db';
import { buildJson, CSV_COLUMNS, download, toCsv, type ExportRow } from '@/lib/export';
import { deviceTimeZone } from '@/lib/dates';
import { APP_VERSION, CHANGELOG } from '@/lib/changelog';
import { toast } from '@/lib/toast';
import { IMPORT_LABELS, ImportError, planImport } from '@/lib/importData';
import { CUSTOMISABLE_PROMPTS, DEFAULT_PROMPTS } from '@/features/journal/prompts';
import { mergedReminders, notificationSupport, requestNotificationPermission, type ReminderKind } from './reminders';

const REMINDER_LABEL: Record<ReminderKind, string> = { habits: 'Habits nudge', morning: 'Morning check-in', evening: 'Evening reflection', gratitude: 'Gratitude' };

function timeZones(): string[] {
  try {
    const f = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
    if (f) return f('timeZone');
  } catch { /* fall through */ }
  return ['UTC', 'Asia/Kuala_Lumpur', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney'];
}

export default function SettingsPage() {
  const { profile, update, tz, weeklyGoalDays, ctx } = useSettings();
  const { user, signOut, updatePassword, deleteAccount } = useAuth();
  const engine = useEngine();
  const status = useSyncStatus();
  const confirm = useConfirm();
  const { hash } = useLocation();
  const reminders = mergedReminders(profile.reminders);

  const [name, setName] = useState(profile.display_name);
  const [nameErr, setNameErr] = useState<string | null>(null);
  const [pw, setPw] = useState(''); const [pwErr, setPwErr] = useState<string | null>(null); const [pwBusy, setPwBusy] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [perm, setPerm] = useState(notificationSupport());
  const [del, setDel] = useState(''); const [delBusy, setDelBusy] = useState(false);
  const [delPw, setDelPw] = useState('');
  const [delErr, setDelErr] = useState<string | null>(null);

  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }); }, [hash]);

  const saveName = () => {
    const e = validateDisplayName(name); setNameErr(e);
    if (!e) { update({ display_name: name.trim() }); toast('Name saved', { kind: 'success' }); }
  };
  async function changePassword() {
    const e = validatePassword(pw); setPwErr(e); if (e) return;
    setPwBusy(true); const r = await updatePassword(curPw, pw); setPwBusy(false);
    if (r.error) setPwErr(r.error); else { setPw(''); setCurPw(''); toast('Password changed', { kind: 'success' }); }
  }
  const setReminder = (k: ReminderKind, patch: Partial<{ enabled: boolean; time: string }>) =>
    update({ reminders: { ...profile.reminders, [k]: { ...reminders[k], ...patch } } });

  async function toggleReminder(k: ReminderKind, enabled: boolean) {
    setReminder(k, { enabled });
    if (enabled && notificationSupport() === 'default') setPerm(await requestNotificationPermission());
  }

  function exportJson() {
    const tables: Record<string, ExportRow[]> = {};
    for (const t of TABLES) tables[t] = engine.rows(t as TableName).map(r => ({ ...r })) as ExportRow[];
    download(`daymark-export-${new Date().toISOString().slice(0, 10)}.json`, buildJson(tables, { exportedAt: new Date().toISOString() }), 'application/json');
  }
  async function importJson(file: File) {
    let plan;
    try { plan = planImport(await file.text(), ctx.userId); }
    catch (e) { toast(e instanceof ImportError ? e.message : 'Could not read that file.', { kind: 'error' }); return; }
    const parts = (Object.entries(plan.counts) as [TableName, number][]).map(([t, n]) => `${n} ${IMPORT_LABELS[t]}`);
    if (plan.profile) parts.push('your settings');
    if (parts.length === 0) { toast('Nothing to import in that file.', { kind: 'error' }); return; }
    const ok = await confirm({
      title: 'Import this data?',
      message: `This adds ${parts.join(', ')} to your account${plan.exportedAt ? ` (exported ${new Date(plan.exportedAt).toLocaleDateString()})` : ''}. Records for the same day are overwritten with the file's version. Importing the same file twice does not create duplicates.${plan.skipped ? ` ${plan.skipped} record${plan.skipped === 1 ? '' : 's'} will be skipped (deleted or not valid).` : ''}`,
      confirmLabel: 'Import',
    });
    if (!ok) return;
    try {
      for (const it of plan.items) engine.upsert(it.table, it.id, it.fields, it.defaults);
      if (plan.profile) update(plan.profile);
      engine.requestSync(0);
      toast(`Imported ${plan.items.length} records`, { kind: 'success' });
    } catch (e) {
      toast(`Import stopped: ${e instanceof Error ? e.message : String(e)}`, { kind: 'error' });
    }
  }
  function exportCsv(t: keyof typeof CSV_COLUMNS) {
    download(`daymark-${t}.csv`, toCsv(engine.rows(t as TableName) as unknown as ExportRow[], CSV_COLUMNS[t]!), 'text/csv');
  }

  async function doSignOut() {
    const pending = status.pending + status.rejected;
    const ok = await confirm({
      title: 'Sign out?',
      message: pending > 0 ? `${pending} change${pending === 1 ? ' has' : 's have'} not reached your account yet. Signing out removes this device’s copy, so those changes would be lost. Sync first if you can.` : 'Your data stays in your account. This removes the copy stored on this device.',
      confirmLabel: pending > 0 ? 'Sign out anyway' : 'Sign out', danger: pending > 0,
    });
    if (ok) await signOut({ wipeLocal: true });
  }
  async function doDelete() {
    setDelBusy(true); setDelErr(null);
    const r = await deleteAccount(delPw);
    setDelBusy(false);
    if (r.error) setDelErr(r.error);
  }

  const conflicts = engine.getConflicts(); const rejected = engine.getRejected();
  const show = (v: unknown) => (v === null || v === undefined || v === '' ? '(empty)' : typeof v === 'object' ? JSON.stringify(v) : String(v));

  return (
    <div className="space-y-7">
      <h1 className="font-display text-2xl font-semibold">Settings</h1>

      <Section title="Account">
        <Card className="p-4 space-y-4">
          <p className="text-sm text-muted">Signed in as <span className="text-ink font-medium">{user?.email}</span></p>
          <div className="flex gap-2 items-end">
            <div className="flex-1"><TextInput label="Display name" value={name} error={nameErr} onChange={e => setName(e.target.value)} maxLength={60} /></div>
            <Button variant="secondary" onClick={saveName} disabled={name.trim() === profile.display_name}>Save</Button>
          </div>
          <form className="space-y-3" onSubmit={e => { e.preventDefault(); void changePassword(); }}>
            <TextInput label="Current password" type="password" autoComplete="current-password" value={curPw} onChange={e => setCurPw(e.target.value)} />
            <div className="flex gap-2 items-end">
              <div className="flex-1"><TextInput label="New password" type="password" autoComplete="new-password" value={pw} error={pwErr} hint="At least 8 characters. Signs out your other devices." onChange={e => setPw(e.target.value)} /></div>
              <Button type="submit" variant="secondary" loading={pwBusy} disabled={!pw || !curPw}>Change</Button>
            </div>
          </form>
        </Card>
      </Section>

      <Section title="Appearance">
        <Segmented label="Theme" value={profile.theme} onChange={v => update({ theme: v })} options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
      </Section>

      <Section title="Time & format">
        <Card className="p-4 space-y-4">
          <Segmented label="Time zone mode" value={profile.tz_mode} onChange={v => update({ tz_mode: v, ...(v === 'fixed' && profile.timezone === 'UTC' ? { timezone: deviceTimeZone() } : {}) })}
            options={[{ value: 'auto', label: 'Follow device' }, { value: 'fixed', label: 'Fixed' }]} />
          {profile.tz_mode === 'fixed'
            ? <Select label="Time zone" value={profile.timezone} onChange={e => update({ timezone: e.target.value })}>{timeZones().map(z => <option key={z}>{z}</option>)}</Select>
            : <p className="text-sm text-muted">Using <span className="font-medium text-ink">{tz}</span>. “Today” follows your device, so travelling shifts your day with you. Past entries keep the date you made them.</p>}
          <Select label="Week starts on" value={String(profile.week_start)} onChange={e => update({ week_start: Number(e.target.value) as 0 | 1 | 6 })}>
            <option value="1">Monday</option><option value="0">Sunday</option><option value="6">Saturday</option></Select>
          <Select label="Date format" value={profile.date_format} onChange={e => update({ date_format: e.target.value as typeof profile.date_format })}>
            <option value="auto">Automatic</option><option value="dmy">Day / Month</option><option value="mdy">Month / Day</option><option value="ymd">Year-Month-Day</option></Select>
          <Select label="Time format" value={profile.time_format} onChange={e => update({ time_format: e.target.value as typeof profile.time_format })}>
            <option value="auto">Automatic</option><option value="12h">12-hour</option><option value="24h">24-hour</option></Select>
        </Card>
      </Section>

      <Section title="Reminders">
        <Card className="p-4 space-y-4">
          <p className="text-sm text-muted">Reminders appear <strong>while Daymark is open</strong> (or when you return to it). Daymark cannot wake your phone when the app is closed; that needs a push server, which this free version does not use.</p>
          {(Object.keys(REMINDER_LABEL) as ReminderKind[]).map(k => (
            <div key={k} className="space-y-2">
              <Toggle label={REMINDER_LABEL[k]} checked={reminders[k].enabled} onChange={v => void toggleReminder(k, v)} />
              {reminders[k].enabled && <TextInput aria-label={`${REMINDER_LABEL[k]} time`} type="time" value={reminders[k].time} onChange={e => e.target.value && setReminder(k, { time: e.target.value })} />}
            </div>
          ))}
          <div className="space-y-2 pt-1 border-t border-line">
            <Toggle label="Quiet hours" description="No reminders in this window." checked={reminders.quiet.enabled} onChange={v => update({ reminders: { ...profile.reminders, quiet: { ...reminders.quiet, enabled: v } } })} />
            {reminders.quiet.enabled && <div className="grid grid-cols-2 gap-3">
              <TextInput label="From" type="time" value={reminders.quiet.start} onChange={e => e.target.value && update({ reminders: { ...profile.reminders, quiet: { ...reminders.quiet, start: e.target.value } } })} />
              <TextInput label="Until" type="time" value={reminders.quiet.end} onChange={e => e.target.value && update({ reminders: { ...profile.reminders, quiet: { ...reminders.quiet, end: e.target.value } } })} />
            </div>}
          </div>
          <p className="text-xs text-muted">
            {perm === 'unsupported' && 'This browser does not support system notifications. In-app reminders still work.'}
            {perm === 'default' && 'System notifications are optional. You will be asked for permission when you turn a reminder on.'}
            {perm === 'granted' && 'System notifications are allowed (shown only while the app is running).'}
            {perm === 'denied' && 'System notifications are blocked in your browser settings. In-app reminders still work.'}
          </p>
        </Card>
      </Section>

      <Section title="Rewards">
        <Card className="p-4 space-y-4">
          <Toggle label="Show XP, levels and badges" description="Turn off for a quieter app. Your history is kept." checked={profile.gamification_enabled} onChange={v => update({ gamification_enabled: v })} />
          {profile.gamification_enabled && <Select label="Weekly goal (active days)" value={String(weeklyGoalDays)} onChange={e => update({ weekly_goal_days: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5, 6, 7].map(n => <option key={n} value={n}>{n} {n === 1 ? 'day' : 'days'} a week</option>)}</Select>}
        </Card>
      </Section>

      <Section title="Check-in questions">
        <Card className="p-4 space-y-3">
          <p className="text-sm text-muted">Reword the questions to suit you. Leave blank to use the default.</p>
          {CUSTOMISABLE_PROMPTS.map(p => (
            <TextInput key={p.key} label={p.label} placeholder={DEFAULT_PROMPTS[p.key]} maxLength={120} defaultValue={profile.prompts[p.key] ?? ''}
              onBlur={e => { const v = e.target.value.trim(); if (v !== (profile.prompts[p.key] ?? '')) update({ prompts: { ...profile.prompts, [p.key]: v || undefined } }); }} />
          ))}
        </Card>
      </Section>

      <Section title="Your data">
        <Card className="p-4 space-y-3">
          <p className="text-sm text-muted">Download everything in your account. Files are created on this device and are not sent anywhere.</p>
          <Button variant="secondary" icon={<Download size={18} />} onClick={exportJson}>Export everything (JSON)</Button>
          <div>
            <input id="import-file" aria-label="Import a Daymark JSON export" type="file" accept=".json,application/json" className="hidden"
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importJson(f); }} />
            <Button variant="secondary" icon={<Upload size={18} />} onClick={() => document.getElementById('import-file')?.click()}>Import from a JSON export</Button>
          </div>
          <p className="text-xs text-muted">Moving from another account? Export JSON there, then import it here.</p>
          <div className="flex flex-wrap gap-2">
            {([['habits', 'Habits'], ['habit_completions', 'Habit log'], ['plans', 'Plans'], ['gratitude_entries', 'Gratitude'], ['journal_entries', 'Journal'], ['daily_checkins', 'Check-ins']] as const).map(([t, l]) =>
              <Button key={t} size="sm" variant="soft" onClick={() => exportCsv(t)}>{l} CSV</Button>)}
          </div>
        </Card>
      </Section>

      <Section title="Sync" id="sync">
        <Card className="p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <SyncBadge />
            <p className="text-xs text-muted text-right">{status.lastSyncedAt ? `Last synced ${new Date(status.lastSyncedAt).toLocaleTimeString()}` : 'Not synced yet'}</p>
          </div>
          {status.error && <p role="alert" className="text-sm text-danger">{status.error}</p>}
          {status.needsSignIn && <p className="text-sm">Your session expired. Sign out and back in to resume syncing. Unsynced changes are kept on this device until you sign out.</p>}
          {conflicts.length > 0 && (
            <div className="space-y-3">
              <p className="text-sm font-semibold">Edits that clashed</p>
              {conflicts.map(c => (
                <div key={c.id} className="rounded-md border border-line p-3 space-y-2 text-sm">
                  <p className="text-muted">{c.table.replace(/_/g, ' ')} · {c.field.replace(/_/g, ' ')}</p>
                  <p><span className="text-muted">This device: </span>{show(c.local)}</p>
                  <p><span className="text-muted">Other device: </span>{show(c.remote)}</p>
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => engine.resolveConflict(c.id, 'theirs')}>Keep other device’s</Button>
                    <Button size="sm" onClick={() => engine.resolveConflict(c.id, 'mine')}>Keep this device’s</Button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {rejected.length > 0 && (
            <div className="space-y-3">
              <p className="text-sm font-semibold">Changes that could not be saved</p>
              {rejected.map(m => (
                <div key={m.key} className="rounded-md border border-danger p-3 space-y-2 text-sm">
                  <p>{m.table.replace(/_/g, ' ')}: {m.error ?? 'The server refused this change.'}</p>
                  <Button size="sm" variant="secondary" onClick={() => engine.discardRejected(m.key)}>Discard this change</Button>
                </div>
              ))}
              <Button size="sm" onClick={() => engine.retryRejected()}>Try again</Button>
            </div>
          )}
          {conflicts.length === 0 && rejected.length === 0 && !status.error && <p className="text-sm text-muted">Nothing needs your attention.</p>}
        </Card>
      </Section>

      <Section title="Install on your phone">
        <Card className="p-4 space-y-2 text-sm">
          <p><strong>iPhone / iPad:</strong> open Daymark in <strong>Safari</strong>, tap Share, then <strong>Add to Home Screen</strong>.</p>
          <p><strong>Android:</strong> in Chrome, open the menu and choose <strong>Install app</strong>.</p>
          <p className="text-muted">Honest limits on iPhone: reminders only show while the app is open, background sync is not guaranteed (changes sync when you open the app), and iOS can clear a web app’s stored data if it is unused for a long time. Your account copy is the safe one.</p>
          <p className="text-muted">Calendar integration (Apple/Google Calendar) is not implemented. Daymark has its own planner.</p>
        </Card>
      </Section>

      <Section title="What’s New">
        <Card className="p-4 space-y-4">
          <p className="text-sm text-muted">Daymark <span className="font-semibold text-ink">v{APP_VERSION}</span></p>
          {CHANGELOG.map((r, i) => (
            <details key={r.version} open={i === 0} className="group">
              <summary className="press cursor-pointer min-h-9 flex items-baseline gap-2 list-none">
                <span className="font-semibold">v{r.version}</span><span className="text-sm text-muted">{r.title}</span>
                <span className="ml-auto text-xs text-muted">{r.date}</span>
              </summary>
              <ul className="mt-2 space-y-1.5 text-sm list-disc pl-5 marker:text-accent">{r.items.map(t => <li key={t}>{t}</li>)}</ul>
            </details>
          ))}
        </Card>
      </Section>

      <Section title="Sign out & delete">
        <Card className="p-4 space-y-4">
          <Button variant="secondary" icon={<LogOut size={18} />} onClick={() => void doSignOut()}>Sign out</Button>
          <div className="border-t border-line pt-4 space-y-3">
            <p className="font-semibold text-danger">Delete account</p>
            <p className="text-sm text-muted">Permanently deletes your account and all your habits, plans, gratitude, journal and check-ins from every device. This cannot be undone. Export first if you want a copy.</p>
            <TextInput label="Your password" type="password" value={delPw} onChange={e => setDelPw(e.target.value)} autoComplete="current-password" />
            <TextInput label="Type DELETE to confirm" value={del} onChange={e => setDel(e.target.value)} autoComplete="off" error={delErr} />
            <Button variant="danger" icon={<Trash2 size={18} />} disabled={del !== 'DELETE' || !delPw} loading={delBusy} onClick={() => void doDelete()}>Delete my account</Button>
          </div>
        </Card>
      </Section>
    </div>
  );
}
