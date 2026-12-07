import type { User } from '@supabase/supabase-js';
import { clearPersonalDataCaches } from './data-cache';

/**
 * Offline session mode.
 *
 * Supabase access tokens last about an hour. Offline, renewing an expired one retries for about
 * 25 seconds and then reports no session, which would show the login instead of the last data.
 * The app keeps the last signed-in user on the device and opens with it when the session cannot be
 * checked. While in that mode, data reads are answered from the offline copy only.
 */

export const OFFLINE_USER_KEY = 'pw-offline-user';

/** Wait for the live session check this long before opening with the saved user. */
export const SESSION_CHECK_TIMEOUT_MS = 3000;

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** localStorage, or null on the server or when the browser blocks it. */
export function getDeviceStorage(): KeyValueStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function isUser(value: Partial<User> | null): value is User {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.id === 'string' &&
    typeof value.aud === 'string' &&
    typeof value.created_at === 'string' &&
    typeof value.app_metadata === 'object' &&
    typeof value.user_metadata === 'object'
  );
}

export function readOfflineUser(storage: KeyValueStorage | null): User | null {
  try {
    const raw = storage?.getItem(OFFLINE_USER_KEY);
    if (!raw) return null;
    const parsed: Partial<User> | null = JSON.parse(raw);
    return isUser(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveOfflineUser(storage: KeyValueStorage | null, user: User): void {
  try {
    storage?.setItem(OFFLINE_USER_KEY, JSON.stringify(user));
  } catch {
    // Storage full or blocked: offline mode is simply unavailable.
  }
}

export function clearOfflineUser(storage: KeyValueStorage | null): void {
  try {
    storage?.removeItem(OFFLINE_USER_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** Deletes everything the device keeps for offline use: the saved user and the data caches. */
export async function clearOfflineCopy(): Promise<void> {
  clearOfflineUser(getDeviceStorage());
  await clearPersonalDataCaches();
}

export type SessionCheckOutcome =
  | { kind: 'signed-in'; user: User }
  | { kind: 'offline'; user: User }
  | { kind: 'signed-out' }
  | { kind: 'unknown' };

/**
 * - A live session wins.
 * - A failed check (no network) opens offline with the saved user, or the login when there is none,
 *   without deleting anything.
 * - A successful check without session means the session ended, here or on another device.
 */
export function resolveSessionCheck({
  sessionUser,
  failed,
  savedUser,
}: {
  sessionUser: User | null;
  failed: boolean;
  savedUser: User | null;
}): SessionCheckOutcome {
  if (sessionUser) return { kind: 'signed-in', user: sessionUser };
  if (failed) return savedUser ? { kind: 'offline', user: savedUser } : { kind: 'unknown' };
  return { kind: 'signed-out' };
}

/**
 * Data loaded in offline mode came from the device copy. Leaving that mode with a live session
 * bumps this version, so screens that load by id (a trip, the settings) read again from the server.
 */
export function nextDataVersion(version: number, wasOffline: boolean, outcome: SessionCheckOutcome): number {
  return wasOffline && outcome.kind === 'signed-in' ? version + 1 : version;
}

/** A different account signed in on this device: the previous one's offline copy must go. */
export function belongsToAnotherUser(savedUser: User | null, user: User): boolean {
  return savedUser !== null && savedUser.id !== user.id;
}

const DATA_ACCESS: ReadonlySet<PropertyKey> = new Set(['from', 'rpc', 'schema']);

/**
 * Wraps the Supabase client so table reads and rpc calls can be switched to a second client that
 * answers from the offline copy. Auth, storage and everything else always use the main client.
 */
export function routeDataAccess<T extends object>(primary: T, offline: object) {
  let offlineReads = false;

  const client = new Proxy(primary, {
    get(target, prop, receiver) {
      if (offlineReads && DATA_ACCESS.has(prop)) {
        const value = Reflect.get(offline, prop, offline);
        return typeof value === 'function' ? value.bind(offline) : value;
      }
      return Reflect.get(target, prop, receiver);
    },
  });

  return {
    client,
    setOfflineReads(enabled: boolean) {
      offlineReads = enabled;
    },
  };
}
