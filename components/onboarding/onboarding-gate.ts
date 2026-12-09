import type { Result } from "@/lib/result";
import type { OnboardingFailure, OnboardingStatus } from "./onboarding-client";
import { ONBOARDING_PATH } from "./steps";

// The backstop of AuthGuard for the pages that the PWA serves from its cache, which never pass
// the middleware. Whatever cannot be known lets the person through: the AI routes check the
// key anyway.

function isOnboarding(pathname: string | null): boolean {
  return pathname === ONBOARDING_PATH || (pathname?.startsWith(`${ONBOARDING_PATH}/`) ?? false);
}

/** Whether a page reads the onboarding before showing anything: never on it, nor offline. */
export function needsOnboardingRead(pathname: string | null, online: boolean): boolean {
  return online && !isOnboarding(pathname);
}

export type GateOutcome = "render" | "redirect";

/** Only an onboarding known to be pending sends the person to it. */
export function gateAfterRead(read: Result<OnboardingStatus, OnboardingFailure>): GateOutcome {
  return read.ok && !read.value.completed ? "redirect" : "render";
}
