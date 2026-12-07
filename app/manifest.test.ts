import { describe, expect, it } from 'vitest';
import manifest from './manifest';
import { THEME_COLORS } from '@/lib/theme';

describe('web app manifest', () => {
  const m = manifest();

  it('installs as a standalone app that opens on Inicio', () => {
    expect(m.name).toBe('Personal Wallet');
    expect(m.short_name).toBeTruthy();
    expect(m.display).toBe('standalone');
    expect(m.start_url).toBe('/');
    expect(m.scope).toBe('/');
    expect(m.lang).toBe('es-AR');
  });

  it('uses the light surface color for the splash screen and title bar', () => {
    expect(m.background_color).toBe(THEME_COLORS.light);
    expect(m.theme_color).toBe(THEME_COLORS.light);
  });

  it('offers 192 and 512 PNG icons plus a maskable one for Android', () => {
    const icons = m.icons ?? [];
    const any = icons.filter((icon) => icon.purpose === 'any').map((icon) => icon.sizes);
    expect(any).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(icons.some((icon) => icon.purpose === 'maskable' && icon.sizes === '512x512')).toBe(true);
    expect(icons.every((icon) => icon.type === 'image/png')).toBe(true);
  });
});
