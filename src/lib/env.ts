/** Public configuration. Only the project URL and the PUBLISHABLE (anon) key belong here. */
const url = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

export const SUPABASE_URL = url;
export const SUPABASE_KEY = key;
export const isConfigured = /^https?:\/\//.test(url) && key.length > 20;

/** A secret/service-role key pasted by mistake would be a serious leak: refuse to run with it. */
export const looksLikeSecretKey = key.startsWith('sb_secret_') || (() => {
  try {
    const payload = JSON.parse(atob(key.split('.')[1] ?? ''));
    return payload?.role === 'service_role';
  } catch { return false; }
})();
