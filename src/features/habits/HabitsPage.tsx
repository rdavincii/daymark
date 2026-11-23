import { useMemo, useState } from 'react';
import { ChevronDown, ListChecks, Plus } from 'lucide-react';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Field';
import { Card, EmptyState } from '@/ui/Card';
import { useHabitData } from './habitData';
import { HabitRow } from './HabitRow';
import { HabitForm, categoryLabel } from './HabitForm';
import { StarterPicker } from './StarterPicker';
import { Garden } from './Garden';
import { restoreHabit } from '@/data/actions';
import { useSettings } from '@/data/settings';
import { Icon } from '@/ui/Icon';
import { toast } from '@/lib/toast';
import { Link } from 'react-router-dom';

export function HabitsPage() {
  const { ctx } = useSettings();
  const data = useHabitData();
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<string>('all');
  const [showArchived, setShowArchived] = useState(false);

  const cats = useMemo(() => [...new Set(data.active.map(h => h.category))], [data.active]);
  const shown = filter === 'all' ? data.active : data.active.filter(h => h.category === filter);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold">Habits</h1>
        <Button icon={<Plus size={18} />} onClick={() => setAdding(true)}>Add habit</Button>
      </div>

      {data.active.length === 0 && data.archived.length === 0 ? (
        <div className="space-y-4">
          <EmptyState icon={<ListChecks size={24} />} title="No habits yet">Start small. One or two habits you can do on your worst day is plenty.</EmptyState>
          <StarterPicker />
        </div>
      ) : (
        <>
          <Card className="p-3"><Garden data={data} /><p className="text-xs text-muted text-center mt-1">Each habit is a flower. It grows a little every day you do it.</p></Card>
          {cats.length > 1 && (
            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 dm-fade-x" role="group" aria-label="Filter by category">
              <Chip selected={filter === 'all'} onClick={() => setFilter('all')}>All</Chip>
              {cats.map(c => <Chip key={c} selected={filter === c} onClick={() => setFilter(c)}>{categoryLabel(c)}</Chip>)}
            </div>
          )}
          {shown.length === 0 ? <p className="text-muted text-center py-6">No active habits in this category.</p> : (
            <ul className="space-y-2.5 dm-stagger">{shown.map(h => <HabitRow key={h.id} habit={h} map={data.mapFor(h.id)} showDots />)}</ul>
          )}
        </>
      )}

      {data.archived.length > 0 && (
        <section>
          <button type="button" aria-expanded={showArchived} onClick={() => setShowArchived(s => !s)}
            className="press flex items-center gap-2 text-sm font-semibold text-muted uppercase tracking-wide min-h-11">
            <ChevronDown size={16} className={showArchived ? '' : '-rotate-90'} aria-hidden /> Archived ({data.archived.length})
          </button>
          {showArchived && (
            <ul className="space-y-2 mt-1">
              {data.archived.map(h => (
                <li key={h.id} className="flex items-center gap-3 bg-surface-2 rounded-lg px-3 py-2.5">
                  <span className="size-9 rounded-md grid place-items-center bg-surface text-muted"><Icon name={h.icon} size={18} /></span>
                  <Link to={`/habits/${h.id}`} className="flex-1 min-w-0 truncate text-muted">{h.name}</Link>
                  <Button size="sm" variant="secondary" onClick={() => { restoreHabit(ctx, h.id); toast(`${h.name} restored`, { kind: 'success' }); }}>Restore</Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <HabitForm open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
