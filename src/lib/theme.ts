export type ThemePref = 'light' | 'dark' | 'system';
const KEY = 'daymark.theme';

export function readStoredTheme(): ThemePref {
  try { const v = localStorage.getItem(KEY); if (v === 'light' || v === 'dark' || v === 'system') return v; } catch { /* storage unavailable */ }
  return 'system';
}

/** Apply a theme to the page, the browser chrome colour and (for next load) localStorage. */
export function applyTheme(pref: ThemePref): void {
  try { localStorage.setItem(KEY, pref); } catch { /* ignore */ }
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const root = document.documentElement;
  if (dark) root.setAttribute('data-theme', 'dark'); else root.removeAttribute('data-theme');
  // The status bar follows the page, whatever the OS setting says.
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.remove());
  const meta = document.createElement('meta');
  meta.name = 'theme-color';
  meta.content = dark ? '#141815' : '#faf8f4';
  document.head.appendChild(meta);
}
