/**
 * Tiny client for the Daymark API (Cloudflare Pages Functions at /api/*).
 * The session lives in an HttpOnly cookie, so no token is ever handled by JavaScript.
 */

export class ApiError extends Error {
  constructor(public status: number, public code: string | undefined, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiResponse<T> { status: number; body: T }

type Listener = () => void;
const unauthorizedListeners = new Set<Listener>();

/** Called whenever the server answers 401 to a signed-in request (session expired or revoked). */
export function onUnauthorized(fn: Listener): () => void {
  unauthorizedListeners.add(fn);
  return () => { unauthorizedListeners.delete(fn); };
}

const TIMEOUT_MS = 20_000;

/**
 * Low-level request. Resolves with the parsed JSON body for 2xx responses. Throws:
 *  - TypeError for network failures (offline, DNS, timeout),
 *  - ApiError for non-2xx answers (with the server's `code` and `message`),
 *  - ApiError(status, 'bad_response') when the reply isn't JSON (captive portal, outage page).
 */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; notifyUnauthorized?: boolean } = {}): Promise<ApiResponse<T>> {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'X-Requested-With': 'daymark',
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: ctrl?.signal,
    });
  } catch (e) {
    throw new TypeError(`Network request failed: ${(e as Error)?.message ?? e}`);
  } finally {
    if (timer) clearTimeout(timer);
  }

  let body: unknown;
  const type = res.headers.get('content-type') ?? '';
  try {
    if (!type.includes('application/json')) throw new Error('not json');
    body = await res.json();
  } catch {
    throw new ApiError(res.status, 'bad_response', 'The server sent an unexpected response.');
  }

  if (!res.ok) {
    const b = (body ?? {}) as { code?: string; message?: string };
    if (res.status === 401 && init.notifyUnauthorized !== false) unauthorizedListeners.forEach(fn => fn());
    throw new ApiError(res.status, b.code, b.message || `Request failed (${res.status}).`);
  }
  return { status: res.status, body: body as T };
}
