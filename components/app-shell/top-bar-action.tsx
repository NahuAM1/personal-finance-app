'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const SLOT_ID = 'top-bar-action';

/** Where the active screen's header action renders, next to the notifications bell. */
export function TopBarActionSlot() {
  return <div id={SLOT_ID} className='flex items-center gap-1 empty:hidden' />;
}

/**
 * Renders a screen's primary action in the top bar, as in the Stitch headers
 * ("+" in Movimientos, "+ Nueva compra en cuotas" in Cuotas). The screen keeps owning its state.
 */
export function TopBarAction({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setTarget(document.getElementById(SLOT_ID));
  }, []);

  return target ? createPortal(children, target) : null;
}
