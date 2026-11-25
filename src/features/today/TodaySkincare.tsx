import { Check, Moon, Sparkles, Sun } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card } from '@/ui/Card';
import { cn } from '@/lib/cn';
import { ACTIVE_NAME, nightActive } from '@/lib/skincare';
import { useSettings } from '@/data/settings';
import { weekdayOf } from '@/lib/dates';
import { useSkincare } from '@/features/skincare/skincareData';

/** Today's skincare at a glance: morning and night status, and tonight's active. Opens the full routine. */
export function TodaySkincare() {
  const { today } = useSettings();
  const s = useSkincare();
  if (!s.configured) {
    return (
      <Link to="/skincare" className="press block"><Card className="p-4 flex items-center gap-3">
        <Sparkles size={20} className="text-accent shrink-0" aria-hidden />
        <div className="min-w-0"><p className="font-semibold">Set up your skincare</p><p className="text-sm text-muted">Day and night routine with retinol, niacinamide and vitamin C rotated.</p></div>
      </Card></Link>
    );
  }
  const night = nightActive(weekdayOf(today), s.cfg, s.paused);
  const pill = (done: boolean, Icon: typeof Sun, label: string) => (
    <span className={cn('flex items-center gap-1.5 text-sm rounded-full px-3 py-1.5 border', done ? 'bg-accent-soft border-accent/30 text-accent' : 'border-line text-muted')}>
      {done ? <Check size={14} aria-hidden /> : <Icon size={14} aria-hidden />} {label}<span className="sr-only">{done ? ' done' : ' not done'}</span>
    </span>
  );
  return (
    <Link to="/skincare" className="press block"><Card className="p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold flex items-center gap-2"><Sparkles size={16} className="text-accent" aria-hidden /> Skincare</p>
        <p className="text-xs text-muted">Tonight: {night === 'retinol' ? ACTIVE_NAME.retinol : `${ACTIVE_NAME.niacinamide} (recovery)`}</p>
      </div>
      <div className="flex gap-2">{pill(s.am.done, Sun, 'Day')}{pill(s.pm.done, Moon, 'Night')}</div>
    </Card></Link>
  );
}
