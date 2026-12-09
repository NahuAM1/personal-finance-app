"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { readOnboarding } from "./onboarding-client";
import { gateAfterRead, needsOnboardingRead } from "./onboarding-gate";
import { ONBOARDING_PATH } from "./steps";

// The client backstop of the middleware's gate, for the pages that the PWA serves from its
// cache. A failed or slow read, or being offline, lets the person through; once a page shows the
// app to a person, it never hides it again.

/** A read that takes longer than this lets the person through. */
const READ_TIMEOUT_MS = 8_000;

/** Whoever completed it, as read in this tab: completing it is never undone. */
const completedUsers = new Set<string>();

/** Whether the page may show the app to this user: false while their onboarding is read. */
export function useOnboardingBackstop(userId: string | null): boolean {
  const pathname = usePathname();
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;
  const online = useOnlineStatus();
  // The user this page already let through.
  const [passed, setPassed] = useState<string | null>(null);
  // The user this page already sent to the onboarding: once, never in a loop.
  const redirected = useRef<string | null>(null);

  const checks = userId !== null && !completedUsers.has(userId) && needsOnboardingRead(pathname, online);

  useEffect(() => {
    if (userId === null || passed === userId) return;
    if (!checks) {
      setPassed(userId);
      return;
    }
    let current = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), READ_TIMEOUT_MS);

    void readOnboarding(fetch, controller.signal).then((read) => {
      window.clearTimeout(timer);
      if (!current) return;
      if (gateAfterRead(read) === "render") {
        if (read.ok) completedUsers.add(userId);
        setPassed(userId);
        return;
      }
      if (redirected.current === userId) return;
      redirected.current = userId;
      routerRef.current.replace(ONBOARDING_PATH);
    });

    return () => {
      current = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [checks, userId, passed]);

  return !checks || passed === userId;
}
