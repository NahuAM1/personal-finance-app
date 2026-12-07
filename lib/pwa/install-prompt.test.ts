import { describe, expect, it, vi } from 'vitest';
import { createInstallPromptStore, getInstallMode } from './install-prompt';

const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36';
const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1';
const IPADOS_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15';

describe('getInstallMode', () => {
  const base = { standalone: false, hasPrompt: false, userAgent: ANDROID_CHROME, maxTouchPoints: 5 };

  it('hides the entry once the app runs installed', () => {
    expect(getInstallMode({ ...base, standalone: true, hasPrompt: true })).toBe('installed');
  });

  it('uses the browser install prompt when the browser offers one', () => {
    expect(getInstallMode({ ...base, hasPrompt: true })).toBe('prompt');
  });

  it('shows the Safari steps on iPhone and on iPad, which reports a Mac user agent', () => {
    expect(getInstallMode({ ...base, userAgent: IPHONE_SAFARI })).toBe('ios');
    expect(getInstallMode({ ...base, userAgent: IPADOS_SAFARI, maxTouchPoints: 5 })).toBe('ios');
  });

  it('shows nothing when the browser cannot install', () => {
    expect(getInstallMode(base)).toBe('unavailable');
    expect(getInstallMode({ ...base, userAgent: IPADOS_SAFARI, maxTouchPoints: 0 })).toBe('unavailable');
  });
});

function fakePromptEvent(outcome: 'accepted' | 'dismissed') {
  return Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn().mockResolvedValue(undefined),
    userChoice: Promise.resolve({ outcome, platform: 'web' }),
  });
}

describe('createInstallPromptStore', () => {
  it('keeps the browser prompt for the app own entry instead of the default banner', () => {
    const target = new EventTarget();
    const store = createInstallPromptStore(target);
    const listener = vi.fn();
    store.subscribe(listener);
    const event = fakePromptEvent('accepted');

    target.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(store.getSnapshot().prompt).toBe(event);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('shows the prompt once and reports whether the user accepted', async () => {
    const target = new EventTarget();
    const store = createInstallPromptStore(target);
    const event = fakePromptEvent('accepted');
    target.dispatchEvent(event);

    await expect(store.install()).resolves.toBe(true);
    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().prompt).toBeNull();
    await expect(store.install()).resolves.toBe(false);
  });

  it('reports a dismissed prompt', async () => {
    const target = new EventTarget();
    const store = createInstallPromptStore(target);
    target.dispatchEvent(fakePromptEvent('dismissed'));
    await expect(store.install()).resolves.toBe(false);
  });

  it('marks the app installed and drops the prompt after installation', () => {
    const target = new EventTarget();
    const store = createInstallPromptStore(target);
    target.dispatchEvent(fakePromptEvent('accepted'));

    target.dispatchEvent(new Event('appinstalled'));

    expect(store.getSnapshot()).toEqual({ prompt: null, installed: true });
  });

  it('ignores events that are not real install prompts', () => {
    const target = new EventTarget();
    const store = createInstallPromptStore(target);
    target.dispatchEvent(new Event('beforeinstallprompt'));
    expect(store.getSnapshot().prompt).toBeNull();
  });

  it('reports a failed prompt as not installed instead of throwing', async () => {
    const target = new EventTarget();
    const store = createInstallPromptStore(target);
    const event = fakePromptEvent('accepted');
    event.prompt.mockRejectedValue(new Error('already shown'));
    target.dispatchEvent(event);

    await expect(store.install()).resolves.toBe(false);
  });
});
