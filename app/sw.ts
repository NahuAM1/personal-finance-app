import { defaultCache } from '@serwist/next/worker';
import type { PrecacheEntry, SerwistGlobalConfig } from 'serwist';
import { ExpirationPlugin, NetworkFirst, NetworkOnly, Serwist } from 'serwist';
import { SUPABASE_DATA_CACHE, isSupabaseAuthRequest, isSupabaseRestRead } from '../lib/pwa/data-cache';

// `self.__SW_MANIFEST` is replaced at build time with the list of files to precache.
declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    // Tokens and user details: always straight to the network.
    {
      matcher: ({ url }) => isSupabaseAuthRequest(url, self.location.origin),
      handler: new NetworkOnly(),
    },
    // Last loaded data for offline use. Network first without a timeout, so online reads are always fresh.
    {
      matcher: ({ request, url }) => isSupabaseRestRead(request.method, url, self.location.origin),
      handler: new NetworkFirst({
        cacheName: SUPABASE_DATA_CACHE,
        plugins: [
          new ExpirationPlugin({ maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 30, purgeOnQuotaError: true }),
        ],
      }),
    },
    ...defaultCache,
  ],
  fallbacks: {
    entries: [
      {
        url: '/~offline',
        matcher({ request }) {
          return request.destination === 'document';
        },
      },
    ],
  },
});

serwist.addEventListeners();
