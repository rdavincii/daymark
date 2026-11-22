import { NavLink, Outlet, Link, useLocation } from 'react-router-dom';
import { BarChart3, BookHeart, CalendarDays, Dumbbell, Home, ListChecks, Search, Settings } from 'lucide-react';
import { useEffect } from 'react';
import { cn } from '@/lib/cn';
import { Logo } from './Logo';
import { SyncBadge } from '@/ui/SyncBadge';
import { IconButton } from '@/ui/Button';
import { useSyncStatus } from '@/data/DataProvider';
import { useReminders } from '@/features/settings/reminders';

const NAV: { to: string; label: string; Icon: typeof Home; end: boolean }[] = [
  { to: '/', label: 'Today', Icon: Home, end: true },
  { to: '/habits', label: 'Habits', Icon: ListChecks, end: false },
  { to: '/planner', label: 'Planner', Icon: CalendarDays, end: false },
  { to: '/workout', label: 'Workout', Icon: Dumbbell, end: false },
  { to: '/journal', label: 'Journal', Icon: BookHeart, end: false },
  { to: '/progress', label: 'Progress', Icon: BarChart3, end: false },
];

function ConflictNotice() {
  const s = useSyncStatus();
  if (s.conflicts === 0 && s.rejected === 0 && !s.needsSignIn) return null;
  return (
    <div role="alert" className="mx-4 mt-3 rounded-md border border-warn bg-warn-soft text-warn px-4 py-3 text-sm">
      {s.needsSignIn
        ? <>Your session has ended, so changes can’t sync. <Link className="underline font-semibold" to="/settings">Open Settings to sign in again</Link>.</>
        : <>{s.conflicts > 0 && `${s.conflicts} edit${s.conflicts === 1 ? ' was' : 's were'} made on two devices at once. `}{s.rejected > 0 && `${s.rejected} change${s.rejected === 1 ? '' : 's'} could not be saved. `}<Link className="underline font-semibold" to="/settings#sync">Review</Link></>}
    </div>
  );
}

export function AppShell() {
  const { pathname } = useLocation();
  useReminders();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  return (
    <div className="min-h-dvh md:flex">
      <a href="#main" className="sr-only-focusable fixed left-2 top-2 z-[70] bg-surface px-3 py-2 rounded-md border border-line">Skip to content</a>

      {/* Desktop / tablet sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-60 md:shrink-0 md:sticky md:top-0 md:h-dvh border-r border-line bg-surface/60 px-4 py-6 gap-6">
        <div className="flex items-center gap-3 px-2"><Logo /><span className="font-display text-xl font-semibold">Daymark</span></div>
        <nav aria-label="Main" className="flex flex-col gap-1">
          {[...NAV, { to: '/settings', label: 'Settings', Icon: Settings, end: false }].map(({ to, label, Icon, end }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) => cn('press flex items-center gap-3 rounded-md px-3 min-h-11 font-medium',
                isActive ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-surface-2 hover:text-ink')}>
              <Icon size={20} aria-hidden /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-3 items-start px-1">
          <Link to="/search" className="press flex items-center gap-2 text-sm text-muted hover:text-ink min-h-9 px-2"><Search size={16} /> Search</Link>
          <SyncBadge />
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile top bar */}
        <header className="md:hidden sticky top-0 z-30 flex items-center justify-between gap-2 pl-4 pr-2 pt-[env(safe-area-inset-top)] min-h-14 bg-bg/80 backdrop-blur-xl border-b border-line/60">
          <div className="flex items-center gap-2"><Logo size={26} /><span className="font-display font-semibold text-lg">Daymark</span></div>
          <div className="flex items-center gap-1">
            <SyncBadge compact />
            <Link to="/search" aria-label="Search" className="press size-11 grid place-items-center rounded-full hover:bg-surface-2"><Search size={20} /></Link>
            <Link to="/settings" aria-label="Settings" className="press size-11 grid place-items-center rounded-full hover:bg-surface-2"><Settings size={20} /></Link>
          </div>
        </header>

        <ConflictNotice />
        <main id="main" tabIndex={-1} className="flex-1 w-full max-w-3xl mx-auto px-4 pt-5 pb-[calc(var(--nav-height)+env(safe-area-inset-bottom)+2rem)] md:pb-12 md:pt-8 outline-none">
          <div key={pathname} className="dm-page"><Outlet /></div>
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav aria-label="Main" className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-bg/85 backdrop-blur-xl border-t border-line/70 pb-[env(safe-area-inset-bottom)] pl-safe pr-safe">
        <ul className="grid grid-cols-6 h-[var(--nav-height)]">
          {NAV.map(({ to, label, Icon, end }) => (
            <li key={to}>
              <NavLink to={to} end={end} className={({ isActive }) => cn('press h-full flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-medium transition-colors', isActive ? 'text-accent' : 'text-muted')}>
                {({ isActive }) => (<><Icon size={22} strokeWidth={isActive ? 2.4 : 2} aria-hidden /><span>{label}</span></>)}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

export { IconButton };
