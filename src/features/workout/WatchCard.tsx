import { useState } from 'react';
import { Copy, Watch } from 'lucide-react';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Select } from '@/ui/Field';
import { useSettings } from '@/data/settings';
import { toast } from '@/lib/toast';
import { EXERCISE_BY_ID, amount } from '@/lib/workout/catalog';
import { suggestProgression } from '@/lib/workout/analysis';
import { GOALS, startSets } from '@/lib/workout/goals';
import type { WorkoutData } from './workoutData';

/** Take a routine day to Apple Watch: the day as text, plus how to build it as a Custom workout on the Watch. */
export function WatchCard({ data }: { data: WorkoutData }) {
  const { today } = useSettings();
  const [pick, setPick] = useState(0);
  const { plan, days } = data;
  if (days.length === 0) return null;
  const day = days[Math.min(pick, days.length - 1)]!;

  const lines = day.exercises.map(id => {
    const def = EXERCISE_BY_ID.get(id);
    if (!def) return id;
    const weekSets = data.analysis.muscles.find(m => m.id === def.primary)?.weekSets ?? 0;
    const s = suggestProgression(id, data.sessions, today, weekSets, plan);
    return `${def.name}: ${s.tag === 'start' ? `${startSets(plan)} sets of ${def.reps[0]}–${amount(def.reps[1], def.unit)}` : `${s.sets} × ${amount(s.reps, s.unit)}${s.kg > 0 ? ` at ${s.kg} kg` : ''}`}`;
  });
  const rest = GOALS[plan.goal].rest;
  const text = `${day.name}\n${lines.join('\n')}\nRest ${rest} between sets.`;

  async function copy() {
    try { await navigator.clipboard.writeText(text); toast('Copied. Paste it into Notes or a message.', { kind: 'success' }); }
    catch { toast('Could not copy. Select the text above instead.', { kind: 'info' }); }
  }

  return (
    <Card className="p-4 space-y-4">
      <div>
        <h2 className="font-display text-lg font-semibold flex items-center gap-2"><Watch size={18} aria-hidden /> Use it on Apple Watch</h2>
        <p className="text-sm text-muted">Apple Watch can’t import a routine from a web app, so build the day once in its Workout app. It takes about a minute.</p>
      </div>
      {days.length > 1 && (
        <Select label="Routine day" value={pick} onChange={e => setPick(Number(e.target.value))}>
          {days.map((d, i) => <option key={d.key} value={i}>{d.name}</option>)}
        </Select>
      )}
      <pre className="whitespace-pre-wrap rounded-md bg-surface-2 p-3 text-sm font-sans">{text}</pre>
      <Button variant="secondary" block icon={<Copy size={16} />} onClick={copy}>Copy this day as text</Button>
      <ol className="text-sm text-muted space-y-1.5 list-decimal pl-5">
        <li>On the Watch, open Workout and turn the Digital Crown to Traditional Strength Training.</li>
        <li>Tap the Goals button, tap Custom, then tap Add.</li>
        <li>Add a Work interval set to Open for each set ({lines.length} exercises, so about {lines.length * startSets(plan)} sets), each followed by a Recovery interval set to Time ({rest}).</li>
        <li>Name it “{day.name}”, tap Create Workout, then tap it to start. Turn the Crown to Up Next to see what’s coming.</li>
        <li>Keep the exercise list from above in Notes. The Watch times your sets and heart rate; it doesn’t hold exercise names or reps.</li>
      </ol>
      <p className="text-xs text-muted">After training, log the sets in Daymark so your analysis and habit tick stay up to date.</p>
    </Card>
  );
}
