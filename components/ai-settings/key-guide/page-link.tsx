"use client";

import type { JSX, ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { GUIDE_TEXTS } from "../texts";

interface PageLinkProps {
  href: string;
  children: ReactNode;
}

/** A page of somebody else, which never takes the place of this one. */
export function PageLink({ href, children }: PageLinkProps): JSX.Element {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center gap-2 self-start rounded-sm text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
      <ExternalLink aria-hidden strokeWidth={1.75} className="h-4 w-4 shrink-0" />
      <span className="sr-only">{GUIDE_TEXTS.guide.newTab}</span>
    </a>
  );
}
