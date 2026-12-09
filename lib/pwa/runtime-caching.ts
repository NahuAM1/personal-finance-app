import { ExpirationPlugin, NetworkFirst, NetworkOnly, Strategy } from 'serwist';
import type { ExpirationPluginOptions, RuntimeCaching, SerwistPlugin } from 'serwist';
import { SUPABASE_DATA_CACHE, isSupabaseAuthRequest, isSupabaseRestRead } from './data-cache';

/**
 * The runtime caching rules of the service worker (app/sw.ts), which only wires them: which rule
 * answers each request, in order, and what a rule may store.
 *
 * Two things are never stored. The answers of personal routes, which must be neither stale nor
 * shared by the accounts of one device: a cache is keyed by URL only. And redirects: the
 * middleware moves a page navigation to /onboarding, or from it to /, and a stored copy of that
 * move, served offline under the address it left from, would loop between both pages.
 */

/** Same-origin routes whose answers are the state of the person who is signed in. */
export const NETWORK_ONLY_APIS = ['/api/onboarding', '/api/ai-key', '/api/agent'] as const;

export function isNetworkOnlyApi(pathname: string): boolean {
  return NETWORK_ONLY_APIS.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

/** What the decision needs of a request: whether it is a navigation. */
export interface CachedRequest {
  readonly mode: RequestMode;
}

/** What the decision needs of a response. */
export interface CachedResponse {
  readonly status: number;
  readonly type: ResponseType;
  readonly redirected: boolean;
}

/**
 * Whether a response from the network may be stored: a 200 that no redirect led to, or an opaque
 * cross-origin answer (an image without CORS), which Serwist stored before. A redirected answer,
 * a page or the router's payload of one, would be served under the address it left from. A
 * navigation never gets an opaque answer: its status 0 is the redirect of the middleware, as
 * `opaqueredirect`.
 */
export function isStorableResponse(request: CachedRequest, response: CachedResponse): boolean {
  if (response.type === 'opaqueredirect' || response.redirected) return false;
  if (response.status === 0) return request.mode !== 'navigate' && response.type === 'opaque';
  return response.status === 200;
}

/** The response, when it may be stored; null otherwise, as Serwist's `cacheWillUpdate` wants it. */
export function storableOrNull<T extends CachedResponse>(request: CachedRequest, response: T): T | null {
  return isStorableResponse(request, response) ? response : null;
}

/**
 * Given to every strategy that stores. Serwist runs the `cacheWillUpdate` of every plugin in
 * order and stores nothing once one says null, so it also holds after the default plugin of
 * NetworkFirst and StaleWhileRevalidate, which takes any status 200 or 0.
 */
export const NO_STORED_REDIRECTS: SerwistPlugin = {
  cacheWillUpdate: ({ request, response }) => storableOrNull(request, response),
};

/** A strategy that stores what it gets refuses redirects. NetworkOnly stores nothing. */
function withoutStoredRedirects(rule: RuntimeCaching): RuntimeCaching {
  const { handler } = rule;
  const stores = handler instanceof Strategy && !(handler instanceof NetworkOnly);
  if (stores && !handler.plugins.includes(NO_STORED_REDIRECTS)) handler.plugins.push(NO_STORED_REDIRECTS);
  return rule;
}

/** Makes the plugin that expires what a cache holds: Serwist's, which needs a service worker. */
export type ExpirationOf = (options: ExpirationPluginOptions) => SerwistPlugin;

const serwistExpiration: ExpirationOf = (options) => new ExpirationPlugin(options);

/**
 * The rules, first match wins: the app's own, then `defaults` (Serwist's `defaultCache`, whose
 * strategies get the plugin as well). `appOrigin`: the origin of the service worker.
 */
export function runtimeCaching(
  appOrigin: string,
  defaults: readonly RuntimeCaching[],
  expiration: ExpirationOf = serwistExpiration,
): RuntimeCaching[] {
  const own: RuntimeCaching[] = [
    // Tokens and user details: always straight to the network.
    {
      matcher: ({ url }) => isSupabaseAuthRequest(url, appOrigin),
      handler: new NetworkOnly(),
    },
    // Last loaded data for offline use. Network first without a timeout, so online reads are always fresh.
    {
      matcher: ({ request, url }) => isSupabaseRestRead(request.method, url, appOrigin),
      handler: new NetworkFirst({
        cacheName: SUPABASE_DATA_CACHE,
        plugins: [
          expiration({ maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 30, purgeOnQuotaError: true }),
        ],
      }),
    },
    // The person's own state: never stale, never another account's. Before the rule for /api/.
    {
      matcher: ({ sameOrigin, url }) => sameOrigin && isNetworkOnlyApi(url.pathname),
      handler: new NetworkOnly(),
    },
    // Same-origin API reads and other cross-origin GETs (avatar, receipts): the network answers
    // whenever it can, however slow, and the cached copy is used only when it fails.
    {
      matcher: ({ request, sameOrigin, url }) =>
        request.method === 'GET' && sameOrigin && url.pathname.startsWith('/api/'),
      handler: new NetworkFirst({
        cacheName: 'apis',
        plugins: [expiration({ maxEntries: 32, maxAgeSeconds: 60 * 60 * 24, purgeOnQuotaError: true })],
      }),
    },
    {
      matcher: ({ request, sameOrigin }) => request.method === 'GET' && !sameOrigin,
      handler: new NetworkFirst({
        cacheName: 'cross-origin',
        plugins: [
          expiration({ maxEntries: 64, maxAgeSeconds: 60 * 60 * 24 * 30, purgeOnQuotaError: true }),
        ],
      }),
    },
  ];
  return [...own, ...defaults].map(withoutStoredRedirects);
}
