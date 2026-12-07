/**
 * Offline data for the PWA.
 *
 * The service worker keeps the last Supabase reads in `SUPABASE_DATA_CACHE` so the app can show
 * the latest balances and movements without a connection. Every cache that can hold the signed-in
 * user's data is deleted on sign out, so the next person using the device never sees it.
 */

/** Last successful Supabase REST reads, served only when the network fails. */
export const SUPABASE_DATA_CACHE = 'supabase-data';

/**
 * Runtime caches that may contain personal data:
 * - `apis`: same-origin `/api/*` GET responses.
 * - `cross-origin`: other GETs, such as receipt images.
 *
 * Both come from the Serwist default rules.
 */
export const PERSONAL_DATA_CACHES = [SUPABASE_DATA_CACHE, 'apis', 'cross-origin'] as const;

/** A read of the Supabase REST API (PostgREST) issued by supabase-js from the browser. */
export function isSupabaseRestRead(method: string, url: URL, appOrigin: string): boolean {
  return method === 'GET' && url.origin !== appOrigin && url.pathname.startsWith('/rest/v1/');
}

/** Supabase Auth calls carry tokens and user details, so they must never be cached. */
export function isSupabaseAuthRequest(url: URL, appOrigin: string): boolean {
  return url.origin !== appOrigin && url.pathname.startsWith('/auth/v1/');
}

export const OFFLINE_READ_MESSAGE = 'Sin conexión: este dato no está guardado en el dispositivo.';
export const OFFLINE_WRITE_MESSAGE = 'Para cargar o editar necesitás conexión.';

/**
 * Message for a failed save. In offline mode every write is refused with the OFFLINE code (or, once
 * wrapped in an Error, the offline read message), which asks for a connection. Anything else keeps
 * the previous behavior: an Error's own message, otherwise the fallback.
 */
export function describeWriteError(error: unknown, fallback: string): string {
  const refusedOffline =
    (typeof error === 'object' && error !== null && 'code' in error && error.code === 'OFFLINE') ||
    (error instanceof Error && error.message === OFFLINE_READ_MESSAGE);
  if (refusedOffline) return OFFLINE_WRITE_MESSAGE;
  return error instanceof Error ? error.message : fallback;
}

type CacheOpener = { open: (cacheName: string) => Promise<Pick<Cache, 'match'>> };

/**
 * `fetch` for the offline session mode: answers Supabase reads with the last saved response and
 * never touches the network, where the anonymous key would get empty rows that overwrite the copy.
 * Writes always fail, so nothing is saved by mistake while offline.
 */
export async function readFromOfflineCache(
  input: RequestInfo | URL,
  init?: RequestInit,
  storage: CacheOpener | undefined = typeof caches === 'undefined' ? undefined : caches
): Promise<Response> {
  const request = input instanceof Request ? input : null;
  const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
  const url = request ? request.url : String(input);

  if (method === 'GET' && storage) {
    const cache = await storage.open(SUPABASE_DATA_CACHE);
    const cached = await cache.match(url);
    if (cached) return cached;
  }

  return new Response(JSON.stringify({ message: OFFLINE_READ_MESSAGE, code: 'OFFLINE' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' },
  });
}

type CacheDeleter = Pick<CacheStorage, 'delete'>;

/** Deletes the personal data caches. Never throws: sign out must complete even if this fails. */
export async function clearPersonalDataCaches(
  storage: CacheDeleter | undefined = typeof caches === 'undefined' ? undefined : caches
): Promise<void> {
  if (!storage) return;
  await Promise.allSettled(PERSONAL_DATA_CACHES.map((name) => storage.delete(name)));
}
