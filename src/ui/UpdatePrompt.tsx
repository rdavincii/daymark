import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from './Button';

/** Shows a small banner when a new version of Daymark has been downloaded. Never reloads on its own, so nothing you are typing is lost. */
export function UpdatePrompt() {
  const { needRefresh: [needRefresh, setNeedRefresh], updateServiceWorker } = useRegisterSW({
    onRegisterError: e => console.warn('Service worker registration failed', e),
  });
  if (!needRefresh) return null;
  return (
    <div role="status" className="fixed z-[60] inset-x-4 bottom-[calc(var(--nav-height)+env(safe-area-inset-bottom)+0.75rem)] md:bottom-6 md:left-auto md:right-6 md:w-80 bg-surface border border-line rounded-lg shadow-pop p-4 space-y-3">
      <p className="text-sm"><strong>A new version is ready.</strong> Update when you’re at a good stopping point.</p>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => void updateServiceWorker(true)}>Update now</Button>
        <Button size="sm" variant="ghost" onClick={() => setNeedRefresh(false)}>Later</Button>
      </div>
    </div>
  );
}
