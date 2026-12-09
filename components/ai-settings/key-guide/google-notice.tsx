"use client";

import type { JSX } from "react";
import { GOOGLE_TERMS_PAGE } from "@/lib/ai/key-guide/guided-providers";
import { GUIDE_TEXTS } from "../texts";
import { PageLink } from "./page-link";

/** What the terms of Google say of the key that costs nothing. This app has financial data. */
export function GoogleNotice(): JSX.Element {
  const t = GUIDE_TEXTS.googleNotice;

  return (
    <div role="note" className="flex flex-col gap-2 rounded-md border bg-muted p-4 text-sm">
      <p className="font-medium">{t.title}</p>
      <p>{t.text}</p>
      <p>{t.paid}</p>
      <PageLink href={GOOGLE_TERMS_PAGE}>{t.link}</PageLink>
    </div>
  );
}
