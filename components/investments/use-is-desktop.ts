'use client';

import { useEffect, useState } from 'react';

// Tailwind `lg`, where the app shows the side navigation.
const DESKTOP_QUERY = '(min-width: 1024px)';

/** True from the lg breakpoint, where Inversiones shows the market card next to the holdings. */
export function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    const query = window.matchMedia(DESKTOP_QUERY);
    const update = () => setIsDesktop(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  return isDesktop;
}
