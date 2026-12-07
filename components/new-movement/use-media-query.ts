'use client';

import { useCallback, useSyncExternalStore } from 'react';

/** Tailwind `sm` breakpoint: from here on the sheet is a centered dialog and the amount is typed. */
export const SM_QUERY = '(min-width: 640px)';

/** Live result of a CSS media query. False during SSR. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    },
    [query]
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false
  );
}
