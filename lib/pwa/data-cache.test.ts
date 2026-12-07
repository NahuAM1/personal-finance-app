import { describe, expect, it, vi } from 'vitest';
import {
  PERSONAL_DATA_CACHES,
  SUPABASE_DATA_CACHE,
  clearPersonalDataCaches,
  isSupabaseAuthRequest,
  isSupabaseRestRead,
  shouldClearCachesOnStart,
} from './data-cache';

const APP = 'https://wallet.example.com';
const SUPABASE = 'https://abc123.supabase.co';

describe('isSupabaseRestRead', () => {
  it('accepts GET reads of the Supabase REST API', () => {
    const url = new URL(`${SUPABASE}/rest/v1/transactions?select=*&offset=0&limit=1000`);
    expect(isSupabaseRestRead('GET', url, APP)).toBe(true);
  });

  it('rejects writes, so offline edits are never answered from the cache', () => {
    const url = new URL(`${SUPABASE}/rest/v1/transactions`);
    for (const method of ['POST', 'PATCH', 'DELETE']) {
      expect(isSupabaseRestRead(method, url, APP)).toBe(false);
    }
  });

  it('rejects auth endpoints and same-origin paths', () => {
    expect(isSupabaseRestRead('GET', new URL(`${SUPABASE}/auth/v1/user`), APP)).toBe(false);
    expect(isSupabaseRestRead('GET', new URL(`${APP}/rest/v1/transactions`), APP)).toBe(false);
  });
});

describe('isSupabaseAuthRequest', () => {
  it('matches Supabase auth calls only', () => {
    expect(isSupabaseAuthRequest(new URL(`${SUPABASE}/auth/v1/user`), APP)).toBe(true);
    expect(isSupabaseAuthRequest(new URL(`${SUPABASE}/rest/v1/loans`), APP)).toBe(false);
    expect(isSupabaseAuthRequest(new URL(`${APP}/auth/v1/user`), APP)).toBe(false);
  });
});

describe('clearPersonalDataCaches', () => {
  it('deletes every cache that can hold the signed-in user data', async () => {
    const storage = { delete: vi.fn().mockResolvedValue(true) };
    await clearPersonalDataCaches(storage);
    expect(PERSONAL_DATA_CACHES).toContain(SUPABASE_DATA_CACHE);
    expect(storage.delete.mock.calls.map(([name]) => name).sort()).toEqual([...PERSONAL_DATA_CACHES].sort());
  });

  it('does nothing when the browser has no Cache Storage', async () => {
    await expect(clearPersonalDataCaches(undefined)).resolves.toBeUndefined();
  });

  it('never throws when a delete fails, so sign out always completes', async () => {
    const storage = { delete: vi.fn().mockRejectedValue(new Error('quota')) };
    await expect(clearPersonalDataCaches(storage)).resolves.toBeUndefined();
  });
});

describe('shouldClearCachesOnStart', () => {
  it('clears when the app starts signed out, such as after a sign out on another device', () => {
    expect(shouldClearCachesOnStart({ hasSession: false, failed: false })).toBe(true);
  });

  it('keeps the offline copy while signed in', () => {
    expect(shouldClearCachesOnStart({ hasSession: true, failed: false })).toBe(false);
  });

  it('keeps the offline copy when the session could not be checked, as happens offline', () => {
    expect(shouldClearCachesOnStart({ hasSession: false, failed: true })).toBe(false);
  });
});
