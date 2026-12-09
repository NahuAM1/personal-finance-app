"use client";

import { useEffect, useRef, useState } from "react";
import type { JSX, ReactNode } from "react";

/** The onboarding has its title above, and the settings have the one of the window too. */
export type HeadingLevel = 2 | 3;

interface StageHeadingProps {
  level: HeadingLevel;
  /** It replaced something that had the focus. */
  takesFocus: boolean;
  children: ReactNode;
}

/** Takes the focus when its stage replaces another one, so it is read out. */
export function StageHeading({ level, takesFocus, children }: StageHeadingProps): JSX.Element {
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Once: what happens in the stage later is not about its title.
  const [takesFocusFirst] = useState(takesFocus);
  const Heading = level === 2 ? "h2" : "h3";

  useEffect(() => {
    if (takesFocusFirst) headingRef.current?.focus();
  }, [takesFocusFirst]);

  return (
    <Heading ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
      {children}
    </Heading>
  );
}
