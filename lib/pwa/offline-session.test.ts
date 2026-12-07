import { describe, expect, it } from 'vitest';
import type { User } from '@supabase/supabase-js';
import {
  OFFLINE_USER_KEY,
  clearOfflineUser,
  readOfflineUser,
  resolveSessionCheck,
  routeDataAccess,
  saveOfflineUser,
} from './offline-session';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

const USER: User = {
  id: 'user-1',
  aud: 'authenticated',
  created_at: '2026-01-01T00:00:00Z',
  app_metadata: { role: 'premium' },
  user_metadata: { full_name: 'Ana' },
};

describe('offline user snapshot', () => {
  it('saves and reads back the signed-in user', () => {
    const storage = memoryStorage();
    saveOfflineUser(storage, USER);
    expect(readOfflineUser(storage)).toEqual(USER);
  });

  it('is gone after sign out', () => {
    const storage = memoryStorage();
    saveOfflineUser(storage, USER);
    clearOfflineUser(storage);
    expect(readOfflineUser(storage)).toBeNull();
  });

  it('ignores a corrupt or foreign value', () => {
    const storage = memoryStorage();
    storage.setItem(OFFLINE_USER_KEY, '{not json');
    expect(readOfflineUser(storage)).toBeNull();
    storage.setItem(OFFLINE_USER_KEY, JSON.stringify({ name: 'x' }));
    expect(readOfflineUser(storage)).toBeNull();
  });
});

describe('resolveSessionCheck', () => {
  it('uses the live session when there is one', () => {
    const other = { ...USER, id: 'user-2' };
    expect(resolveSessionCheck({ sessionUser: other, failed: false, savedUser: USER })).toEqual({
      kind: 'signed-in',
      user: other,
    });
  });

  it('opens offline with the saved user when the check fails, as with an expired token and no network', () => {
    expect(resolveSessionCheck({ sessionUser: null, failed: true, savedUser: USER })).toEqual({
      kind: 'offline',
      user: USER,
    });
  });

  it('shows the login without deleting anything when the check fails and no user was saved', () => {
    expect(resolveSessionCheck({ sessionUser: null, failed: true, savedUser: null })).toEqual({ kind: 'unknown' });
  });

  it('treats a successful check without session as signed out, so the offline copy is deleted', () => {
    expect(resolveSessionCheck({ sessionUser: null, failed: false, savedUser: USER })).toEqual({ kind: 'signed-out' });
  });
});

describe('routeDataAccess', () => {
  function fakeClient(name: string) {
    return {
      auth: { name },
      from(table: string) {
        return `${name}:${table}`;
      },
      rpc(fn: string) {
        return `${name}:rpc:${fn}`;
      },
    };
  }

  it('reads through the main client while online', () => {
    const { client } = routeDataAccess(fakeClient('live'), fakeClient('cache'));
    expect(client.from('loans')).toBe('live:loans');
  });

  it('answers table reads and rpc from the cache client in offline mode, but keeps auth on the main client', () => {
    const router = routeDataAccess(fakeClient('live'), fakeClient('cache'));
    router.setOfflineReads(true);
    expect(router.client.from('loans')).toBe('cache:loans');
    expect(router.client.rpc('totals')).toBe('cache:rpc:totals');
    expect(router.client.auth.name).toBe('live');
    router.setOfflineReads(false);
    expect(router.client.from('loans')).toBe('live:loans');
  });
});
