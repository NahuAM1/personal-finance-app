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

type CacheDeleter = Pick<CacheStorage, 'delete'>;

/** Deletes the personal data caches. Never throws: sign out must complete even if this fails. */
export async function clearPersonalDataCaches(
  storage: CacheDeleter | undefined = typeof caches === 'undefined' ? undefined : caches
): Promise<void> {
  if (!storage) return;
  await Promise.allSettled(PERSONAL_DATA_CACHES.map((name) => storage.delete(name)));
}
