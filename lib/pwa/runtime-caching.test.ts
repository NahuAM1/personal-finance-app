import { describe, expect, it } from 'vitest';
import { CacheFirst, NetworkFirst, NetworkOnly, Strategy } from 'serwist';
import type { RuntimeCaching } from 'serwist';
import { SUPABASE_DATA_CACHE } from './data-cache';
import {
  NETWORK_ONLY_APIS,
  NO_STORED_REDIRECTS,
  isNetworkOnlyApi,
  isStorableResponse,
  runtimeCaching,
  storableOrNull,
} from './runtime-caching';
import type { ExpirationOf } from './runtime-caching';

// The rules of the service worker (app/sw.ts), without one: which rule answers a request, and
// whether what it gets from the network may be stored. Serwist's own default rules only exist in
// a production build, so these tests give it rules shaped like them.

const APP = 'https://wallet.example.com';
const SUPABASE = 'https://abc123.supabase.co';

/** What a fetch event carries, in Node: it only has to wait. */
class TestExtendableEvent extends Event {
  waitUntil(): void {}
}

/** Serwist's rule for pages, and for the payloads of the router (production `defaultCache`). */
const PAGES: RuntimeCaching = {
  matcher: ({ url: { pathname }, sameOrigin }) => sameOrigin && !pathname.startsWith('/api/'),
  handler: new NetworkFirst({ cacheName: 'others' }),
};
const RSC: RuntimeCaching = {
  matcher: ({ request, url: { pathname }, sameOrigin }) =>
    request.headers.get('RSC') === '1' && sameOrigin && !pathname.startsWith('/api/'),
  handler: new NetworkFirst({ cacheName: 'pages-rsc' }),
};
const STATIC_JS: RuntimeCaching = {
  matcher: /\/_next\/static.+\.js$/i,
  handler: new CacheFirst({ cacheName: 'next-static-js-assets' }),
};
const LAST: RuntimeCaching = { matcher: /.*/i, method: 'GET', handler: new NetworkOnly() };

/** Serwist's ExpirationPlugin needs a service worker to start: here it expires nothing. */
const noExpiration: ExpirationOf = () => ({});

const RULES = runtimeCaching(APP, [STATIC_JS, RSC, PAGES, LAST], noExpiration);

interface Asked {
  url: string;
  method?: string;
  headers?: HeadersInit;
}

/** The first rule that takes the request, as Serwist's router looks for it. */
function ruleFor({ url, method = 'GET', headers = {} }: Asked): RuntimeCaching | null {
  const asked = new URL(url);
  const request = new Request(asked, { method, headers });
  const options = { url: asked, request, sameOrigin: asked.origin === APP, event: new TestExtendableEvent('fetch') };
  for (const rule of RULES) {
    if ((rule.method ?? 'GET') !== method) continue;
    const { matcher } = rule;
    const taken =
      typeof matcher === 'function'
        ? Boolean(matcher(options))
        : typeof matcher === 'string'
          ? asked.href === new URL(matcher, APP).href
          : matcher.exec(asked.href) !== null;
    if (taken) return rule;
  }
  return null;
}

function cacheOf(rule: RuntimeCaching | null): string | null {
  return rule && rule.handler instanceof Strategy && !(rule.handler instanceof NetworkOnly)
    ? rule.handler.cacheName
    : null;
}

interface Answer {
  status: number;
  type?: ResponseType;
  redirected?: boolean;
}

/** A response as the network gives it to the service worker, which Node cannot construct. */
function networkAnswer({ status, type = 'basic', redirected = false }: Answer): Response {
  const response = new Response('<html></html>', { status: status === 0 ? 200 : status });
  Object.defineProperties(response, {
    status: { value: status },
    type: { value: type },
    redirected: { value: redirected },
  });
  return response;
}

function requestOf(url: string, mode: RequestMode): Request {
  const request = new Request(url);
  Object.defineProperty(request, 'mode', { value: mode });
  return request;
}

/** Whether the strategy stores the response: its `cacheWillUpdate` plugins in order, as Serwist runs them. */
async function stores(strategy: Strategy, request: Request, response: Response): Promise<boolean> {
  let kept: Response | null = response;
  let asked = false;
  for (const plugin of strategy.plugins) {
    if (!plugin.cacheWillUpdate) continue;
    asked = true;
    kept = (await plugin.cacheWillUpdate({ request, response: kept, event: new TestExtendableEvent('fetch') })) ?? null;
    if (kept === null) break;
  }
  return asked ? kept !== null : response.status === 200;
}

const MIDDLEWARE_REDIRECT: Required<Answer> = { status: 0, type: 'opaqueredirect', redirected: false };
const FOLLOWED_REDIRECT: Required<Answer> = { status: 200, type: 'basic', redirected: true };

describe('isStorableResponse', () => {
  it('never stores the redirect of a navigation, which the service worker sees as status 0', () => {
    expect(isStorableResponse({ mode: 'navigate' }, MIDDLEWARE_REDIRECT)).toBe(false);
    expect(isStorableResponse({ mode: 'navigate' }, { status: 0, type: 'basic', redirected: false })).toBe(false);
    expect(isStorableResponse({ mode: 'navigate' }, { status: 0, type: 'opaque', redirected: false })).toBe(false);
  });

  it('never stores a response that a redirect led to, nor an opaque redirect of a fetch', () => {
    expect(isStorableResponse({ mode: 'cors' }, FOLLOWED_REDIRECT)).toBe(false);
    expect(isStorableResponse({ mode: 'navigate' }, FOLLOWED_REDIRECT)).toBe(false);
    expect(isStorableResponse({ mode: 'same-origin' }, MIDDLEWARE_REDIRECT)).toBe(false);
  });

  it('stores a 200 page, and a 200 read', () => {
    expect(isStorableResponse({ mode: 'navigate' }, { status: 200, type: 'basic', redirected: false })).toBe(true);
    expect(isStorableResponse({ mode: 'cors' }, { status: 200, type: 'cors', redirected: false })).toBe(true);
  });

  it('still stores an opaque cross-origin answer, such as an image, as Serwist did', () => {
    expect(isStorableResponse({ mode: 'no-cors' }, { status: 0, type: 'opaque', redirected: false })).toBe(true);
  });

  it.each([204, 301, 307, 404, 500])('never stores a status %i', (status) => {
    expect(isStorableResponse({ mode: 'navigate' }, { status, type: 'basic', redirected: false })).toBe(false);
  });

  it('gives back the same response, or null', () => {
    const page: Required<Answer> = { status: 200, type: 'basic', redirected: false };
    expect(storableOrNull({ mode: 'navigate' }, page)).toBe(page);
    expect(storableOrNull({ mode: 'navigate' }, MIDDLEWARE_REDIRECT)).toBeNull();
  });
});

describe('runtimeCaching', () => {
  it.each([
    '/api/onboarding',
    '/api/onboarding/complete',
    '/api/ai-key',
    '/api/agent',
    '/api/agent/undo',
  ])('sends GET %s only to the network, before the rule that caches /api/', (pathname) => {
    const rule = ruleFor({ url: `${APP}${pathname}` });

    expect(rule?.handler).toBeInstanceOf(NetworkOnly);
    const apis = RULES.findIndex((each) => cacheOf(each) === 'apis');
    expect(apis).toBeGreaterThan(-1);
    expect(RULES.indexOf(rule ?? LAST)).toBeLessThan(apis);
  });

  it('lists exactly the personal routes', () => {
    expect(NETWORK_ONLY_APIS).toEqual(['/api/onboarding', '/api/ai-key', '/api/agent']);
    expect(isNetworkOnlyApi('/api/onboardingx')).toBe(false);
    expect(isNetworkOnlyApi('/api/agents')).toBe(false);
  });

  it('keeps caching the other API reads, the Supabase reads and the pages where they were', () => {
    expect(cacheOf(ruleFor({ url: `${APP}/api/exchange-rates` }))).toBe('apis');
    expect(cacheOf(ruleFor({ url: `${APP}/api/onboardingx` }))).toBe('apis');
    expect(cacheOf(ruleFor({ url: `${SUPABASE}/rest/v1/transactions?select=*` }))).toBe(SUPABASE_DATA_CACHE);
    expect(ruleFor({ url: `${SUPABASE}/auth/v1/user` })?.handler).toBeInstanceOf(NetworkOnly);
    expect(cacheOf(ruleFor({ url: `${APP}/` }))).toBe('others');
    expect(cacheOf(ruleFor({ url: `${APP}/onboarding`, headers: { RSC: '1' } }))).toBe('pages-rsc');
    expect(cacheOf(ruleFor({ url: `${APP}/_next/static/chunks/main.js` }))).toBe('next-static-js-assets');
  });

  it('gives every rule that stores, its own and the defaults, the plugin that refuses redirects', () => {
    const storing = RULES.map((rule) => rule.handler).filter(
      (handler): handler is Strategy => handler instanceof Strategy && !(handler instanceof NetworkOnly),
    );

    expect(storing.map((strategy) => strategy.cacheName)).toEqual([
      SUPABASE_DATA_CACHE,
      'apis',
      'cross-origin',
      'next-static-js-assets',
      'pages-rsc',
      'others',
    ]);
    for (const strategy of storing) expect(strategy.plugins).toContain(NO_STORED_REDIRECTS);
  });

  it('adds the plugin once, however often the rules are built', () => {
    const again = runtimeCaching(APP, [PAGES], noExpiration);
    const strategy = again.at(-1)?.handler;

    expect(strategy instanceof Strategy && strategy.plugins.filter((p) => p === NO_STORED_REDIRECTS)).toHaveLength(1);
  });

  it.each([
    ['the redirect of the middleware to /onboarding', `${APP}/`, 'navigate', MIDDLEWARE_REDIRECT],
    ['the redirect of the middleware back to /', `${APP}/onboarding`, 'navigate', MIDDLEWARE_REDIRECT],
    ['a router payload that a redirect led to', `${APP}/onboarding`, 'cors', FOLLOWED_REDIRECT],
  ] as const)('never stores %s', async (_, url, mode, answer) => {
    const rule = ruleFor({ url, headers: mode === 'cors' ? { RSC: '1' } : {} });
    const strategy = rule?.handler;

    expect(strategy).toBeInstanceOf(Strategy);
    if (!(strategy instanceof Strategy)) return;
    expect(await stores(strategy, requestOf(url, mode), networkAnswer(answer))).toBe(false);
  });

  it('stores a 200 page', async () => {
    const strategy = ruleFor({ url: `${APP}/` })?.handler;

    expect(strategy).toBeInstanceOf(Strategy);
    if (!(strategy instanceof Strategy)) return;
    expect(await stores(strategy, requestOf(`${APP}/`, 'navigate'), networkAnswer({ status: 200 }))).toBe(true);
  });

  it('stores an opaque cross-origin image, as before', async () => {
    const strategy = ruleFor({ url: 'https://images.example.org/avatar' })?.handler;

    expect(strategy instanceof Strategy && strategy.cacheName).toBe('cross-origin');
    if (!(strategy instanceof Strategy)) return;
    const image = networkAnswer({ status: 0, type: 'opaque' });
    expect(await stores(strategy, requestOf('https://images.example.org/avatar', 'no-cors'), image)).toBe(true);
  });
});
