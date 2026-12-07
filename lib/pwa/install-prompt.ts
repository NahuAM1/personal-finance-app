/**
 * "Instalar app" support.
 *
 * Chrome, Edge and Samsung Internet fire `beforeinstallprompt` once, early in the page life, when
 * the app can be installed. The store keeps that event so the app can show its own install entry
 * later. Safari has no such event: on iOS the user installs from the Share menu.
 */

/** Chromium install prompt event. It is not part of the DOM typings yet. */
export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type InstallMode = 'installed' | 'prompt' | 'ios' | 'unavailable';

export interface InstallEnvironment {
  standalone: boolean;
  hasPrompt: boolean;
  userAgent: string;
  maxTouchPoints: number;
}

export interface InstallPromptState {
  prompt: BeforeInstallPromptEvent | null;
  installed: boolean;
}

export const INITIAL_INSTALL_STATE: InstallPromptState = { prompt: null, installed: false };

/** iPadOS Safari reports a Mac user agent, so touch support tells it apart from a real Mac. */
function isIos(userAgent: string, maxTouchPoints: number): boolean {
  return /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

export function getInstallMode({ standalone, hasPrompt, userAgent, maxTouchPoints }: InstallEnvironment): InstallMode {
  if (standalone) return 'installed';
  if (hasPrompt) return 'prompt';
  if (isIos(userAgent, maxTouchPoints)) return 'ios';
  return 'unavailable';
}

function isBeforeInstallPromptEvent(event: Event): event is BeforeInstallPromptEvent {
  return 'prompt' in event && typeof event.prompt === 'function' && 'userChoice' in event;
}

export function createInstallPromptStore(target: EventTarget) {
  let state = INITIAL_INSTALL_STATE;
  const listeners = new Set<() => void>();

  const setState = (next: InstallPromptState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };

  target.addEventListener('beforeinstallprompt', (event) => {
    if (!isBeforeInstallPromptEvent(event)) return;
    // Skip the browser's own mini banner: the app offers installation from "Más".
    event.preventDefault();
    setState({ ...state, prompt: event });
  });

  target.addEventListener('appinstalled', () => {
    setState({ prompt: null, installed: true });
  });

  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Shows the browser install dialog. Resolves true when the user accepts. */
    async install(): Promise<boolean> {
      const event = state.prompt;
      if (!event) return false;
      // A prompt event can be shown only once.
      setState({ ...state, prompt: null });
      try {
        await event.prompt();
        const { outcome } = await event.userChoice;
        return outcome === 'accepted';
      } catch {
        return false;
      }
    },
  };
}

/**
 * Listens from the moment this module loads, because the event may fire before "Más" is opened.
 * Null on the server.
 */
export const installPromptStore = typeof window === 'undefined' ? null : createInstallPromptStore(window);
