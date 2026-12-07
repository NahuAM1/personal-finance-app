'use client';

import { useCallback, useSyncExternalStore } from 'react';
import {
  INITIAL_INSTALL_STATE,
  getInstallMode,
  installPromptStore,
  type InstallMode,
} from '@/lib/pwa/install-prompt';

const STANDALONE_QUERY = '(display-mode: standalone)';

function subscribeStandalone(onChange: () => void): () => void {
  const media = window.matchMedia(STANDALONE_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

/** Installed PWAs run standalone; iOS reports it through `navigator.standalone`. */
function isStandalone(): boolean {
  const iosStandalone = 'standalone' in navigator && navigator.standalone === true;
  return window.matchMedia(STANDALONE_QUERY).matches || iosStandalone;
}

function subscribeStore(onChange: () => void): () => void {
  return installPromptStore?.subscribe(onChange) ?? (() => {});
}

/** How "Instalar app" should behave on this browser. Always 'unavailable' during SSR. */
export function usePwaInstall(): { mode: InstallMode; install: () => Promise<boolean> } {
  const state = useSyncExternalStore(
    subscribeStore,
    () => installPromptStore?.getSnapshot() ?? INITIAL_INSTALL_STATE,
    () => INITIAL_INSTALL_STATE
  );
  const standalone = useSyncExternalStore(subscribeStandalone, isStandalone, () => false);
  const isServer = useSyncExternalStore(
    subscribeStore,
    () => false,
    () => true
  );

  const install = useCallback(() => installPromptStore?.install() ?? Promise.resolve(false), []);

  const mode = isServer
    ? 'unavailable'
    : getInstallMode({
        standalone: standalone || state.installed,
        hasPrompt: state.prompt !== null,
        userAgent: navigator.userAgent,
        maxTouchPoints: navigator.maxTouchPoints,
      });

  return { mode, install };
}
