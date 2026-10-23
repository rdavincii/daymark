import { Cloud, CloudAlert, CloudOff, RefreshCw } from 'lucide-react';
import { useEngine, useSyncStatus } from '@/data/DataProvider';
import { cn } from '@/lib/cn';

const LABEL = { synced: 'Synced', syncing: 'Syncing', offline: 'Offline', failed: 'Sync failed' } as const;

/** Always-visible honest sync state. Tapping it retries. */
export function SyncBadge({ compact }: { compact?: boolean }) {
  const engine = useEngine();
  const s = useSyncStatus();
  const Icon = s.state === 'offline' ? CloudOff : s.state === 'failed' ? CloudAlert : s.state === 'syncing' ? RefreshCw : Cloud;
  const detail = s.state === 'offline' ? `${s.pending} change${s.pending === 1 ? '' : 's'} saved on this device, waiting for a connection`
    : s.state === 'failed' ? (s.error ?? 'Could not sync') : s.state === 'syncing' ? 'Saving to your account…'
    : s.lastSyncedAt ? `Everything is saved to your account` : 'Connected';
  return (
    <button type="button" onClick={() => { engine.retryRejected(); void engine.sync(); }}
      aria-label={`${LABEL[s.state]}. ${detail}. Tap to sync now.`} title={detail}
      className={cn('press inline-flex items-center gap-1.5 rounded-full px-3 min-h-9 text-xs font-medium border',
        s.state === 'failed' ? 'border-danger text-danger bg-danger-soft' : s.state === 'offline' ? 'border-warn text-warn bg-warn-soft' : 'border-line text-muted bg-surface')}>
      <Icon size={14} className={cn(s.state === 'syncing' && 'animate-spin')} aria-hidden />
      {!compact && <span>{LABEL[s.state]}{s.pending > 0 && s.state !== 'synced' ? ` · ${s.pending}` : ''}</span>}
    </button>
  );
}
