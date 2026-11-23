import { Watch } from 'lucide-react';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Select, TextInput } from '@/ui/Field';
import { useSettings } from '@/data/settings';
import { setWorkoutPrefs } from '@/data/actions';
import { cn } from '@/lib/cn';
import { weekdayName } from '@/lib/dates';
import { toast } from '@/lib/toast';
import { REMIND_CHOICES, buildIcs, parseSchedule } from '@/lib/workout/schedule';
import type { WorkoutData } from './workoutData';

const ORDER = [1, 2, 3, 4, 5, 6, 0];

/** Weekly workout reminders as a calendar file. iPhone Calendar syncs them, with alerts, to Apple Watch. */
export function WatchCard({ data }: { data: WorkoutData }) {
  const { ctx, today } = useSettings();
  const sched = parseSchedule(ctx.engine.get('profiles', ctx.userId)?.onboarding.workout, data.plan.days);
  const save = (patch: Parameters<typeof setWorkoutPrefs>[1]) => setWorkoutPrefs(ctx, { weekdays: sched.weekdays, time: sched.time, remind: sched.remind, ...patch });

  function toggle(d: number) {
    const next = sched.weekdays.includes(d) ? sched.weekdays.filter(x => x !== d) : [...sched.weekdays, d];
    if (next.length) save({ weekdays: next });
  }

  function download() {
    const names = data.days.map(d => d.name).join(' → ');
    const ics = buildIcs(sched, { today, title: 'Workout (Daymark)', description: names ? `Daymark routine: ${names}. Open Daymark > Workout to start.` : 'Open Daymark > Workout to start.' });
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'daymark-workouts.ics' });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast('Calendar file ready. Open it and tap Add All.', { kind: 'success' });
  }

  return (
    <Card className="p-4 space-y-4">
      <div>
        <h2 className="font-display text-lg font-semibold flex items-center gap-2"><Watch size={18} aria-hidden /> Remind me on Apple Watch</h2>
        <p className="text-sm text-muted">Pick your training days and time. Add them to your iPhone calendar and the Watch taps your wrist before each workout.</p>
      </div>
      <div role="group" aria-label="Training days" className="flex flex-wrap gap-2">
        {ORDER.map(d => (
          <button key={d} type="button" aria-pressed={sched.weekdays.includes(d)} onClick={() => toggle(d)}
            className={cn('press min-h-11 min-w-12 rounded-md border px-3 text-sm font-medium', sched.weekdays.includes(d) ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface')}>
            {weekdayName(d)}
          </button>
        ))}
      </div>
      {sched.weekdays.length !== data.plan.days && <p className="text-xs text-muted -mt-2">Your plan says {data.plan.days} days a week; you picked {sched.weekdays.length}.</p>}
      <div className="grid grid-cols-2 gap-3">
        <TextInput label="Time" type="time" value={sched.time} onChange={e => e.target.value && save({ time: e.target.value })} />
        <Select label="Alert" value={sched.remind} onChange={e => save({ remind: Number(e.target.value) })}>
          {REMIND_CHOICES.map(m => <option key={m} value={m}>{m === 0 ? 'At the time' : `${m} min before`}</option>)}
        </Select>
      </div>
      <Button block onClick={download}>Download calendar file (.ics)</Button>
      <ol className="text-sm text-muted space-y-1 list-decimal pl-5">
        <li>Open the downloaded file on your iPhone and tap Add All.</li>
        <li>In the Watch app, keep Calendar notifications on (Mirror my iPhone).</li>
        <li>Importing again adds a second copy, so delete the old “Workout (Daymark)” event first if you change days or time.</li>
      </ol>
      <p className="text-xs text-muted">Daymark is a web app, so it can’t install on the Watch, start the Watch Workout app, or read Health data. The calendar alert is the part it can do.</p>
    </Card>
  );
}
