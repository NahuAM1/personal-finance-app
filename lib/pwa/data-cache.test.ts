import { describe, expect, it, vi } from 'vitest';
import {
  OFFLINE_READ_MESSAGE,
  OFFLINE_WRITE_MESSAGE,
  PERSONAL_DATA_CACHES,
  SUPABASE_DATA_CACHE,
  clearPersonalDataCaches,
  describeWriteError,
  isSupabaseAuthRequest,
  isSupabaseRestRead,
  readFromOfflineCache,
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

describe('readFromOfflineCache', () => {
  const URL_LOANS = `${SUPABASE}/rest/v1/loans?select=*&user_id=eq.u1`;

  function fakeCaches(entries: Record<string, string>) {
    return {
      open: vi.fn(async (name: string) => ({
        match: async (url: string) =>
          name === SUPABASE_DATA_CACHE && url in entries ? new Response(entries[url], { status: 200 }) : undefined,
      })),
    };
  }

  it('answers a read with the last saved response', async () => {
    const res = await readFromOfflineCache(URL_LOANS, { method: 'GET' }, fakeCaches({ [URL_LOANS]: '[{"id":1}]' }));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual([{ id: 1 }]);
  });

  it('accepts a Request as input', async () => {
    const res = await readFromOfflineCache(new Request(URL_LOANS), undefined, fakeCaches({ [URL_LOANS]: '[]' }));
    expect(res.status).toBe(200);
  });

  it('fails with 503 and a Spanish message when the data was never loaded', async () => {
    const res = await readFromOfflineCache(URL_LOANS, undefined, fakeCaches({}));
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toMatchObject({ message: 'Sin conexión: este dato no está guardado en el dispositivo.' });
  });

  it('never sends writes anywhere, so nothing is saved by mistake while offline', async () => {
    const res = await readFromOfflineCache(URL_LOANS, { method: 'POST', body: '{}' }, fakeCaches({ [URL_LOANS]: '[]' }));
    expect(res.status).toBe(503);
  });
});

describe('describeWriteError', () => {
  it('asks for a connection when offline mode refused the save', async () => {
    const refused = await readFromOfflineCache(`${SUPABASE}/rest/v1/transactions`, { method: 'POST' }, undefined);
    expect(describeWriteError(await refused.json(), 'No se pudo agregar la transacción')).toBe(OFFLINE_WRITE_MESSAGE);
    expect(describeWriteError(new Error(OFFLINE_READ_MESSAGE), 'No se pudo pagar la cuota')).toBe(OFFLINE_WRITE_MESSAGE);
  });

  it('keeps the message of any other Error and the fallback for anything else', () => {
    expect(describeWriteError(new Error('Elegí una categoría.'), 'No se pudo actualizar el movimiento')).toBe('Elegí una categoría.');
    expect(describeWriteError({ message: 'duplicate key', code: '23505' }, 'No se pudo registrar el pago')).toBe('No se pudo registrar el pago');
  });
});
