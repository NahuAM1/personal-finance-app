import type { Result } from "@/lib/result";
import type { OnboardingStoreFailure } from "./onboarding-store";

// What middleware.ts does with a request for the onboarding (S4), decided without a network, as
// AUREN's src/modules/auth/route-access.ts decides it: whoever signed in goes through the
// onboarding before the app, once. It is a gate for pages and not a lock: a failed read lets the
// person through, since the AI routes ask for a key anyway and the client has its own backstop.

/** Who asks for a page, as far as the onboarding goes. Unavailable: the status could not be read. */
export type OnboardingVisitor =
  | { status: "signed_out" }
  | { status: "pending" }
  | { status: "completed" }
  | { status: "unavailable" };

export type GateDecision = { type: "continue" } | { type: "redirect"; to: string };

export const ONBOARDING_PAGE = "/onboarding";
/** Where who completed it goes from the onboarding. */
export const APP_HOME = "/";

/**
 * Sections that are never pages of the app: the API answers with a status, Next serves its own
 * files, `/auth` signs people in and out, and `/~offline` is what the service worker shows
 * without a network. The files of the PWA (its worker, manifest and icons) are files.
 */
const NOT_PAGES = ["/api", "/_next", "/auth", "/~offline"];

function isInside(pathname: string, section: string): boolean {
  return pathname === section || pathname.startsWith(`${section}/`);
}

/** A file, such as /sw.js, /manifest.webmanifest or /favicon.ico: its last segment has a dot. */
function isFile(pathname: string): boolean {
  const last = pathname.slice(pathname.lastIndexOf("/") + 1);
  return last.includes(".");
}

/** Whether the request is a navigation to a page of the app: only those wait for the onboarding. */
export function isGatedNavigation(method: string, pathname: string): boolean {
  if (method !== "GET") return false;
  // The development overlay of Next asks for /__nextjs_* paths.
  if (pathname.startsWith("/__next")) return false;
  if (NOT_PAGES.some((section) => isInside(pathname, section))) return false;
  return !isFile(pathname);
}

/** The visitor that a read of the status, made with a session, describes. */
export function onboardingVisitor(read: Result<string | null, OnboardingStoreFailure>): OnboardingVisitor {
  if (!read.ok) return { status: "unavailable" };
  return read.value === null ? { status: "pending" } : { status: "completed" };
}

/** Where a request goes: on, to the onboarding while it is pending, or to the app once completed. */
export function onboardingGate(method: string, pathname: string, visitor: OnboardingVisitor): GateDecision {
  if (!isGatedNavigation(method, pathname)) return { type: "continue" };
  const onOnboarding = isInside(pathname, ONBOARDING_PAGE);
  if (visitor.status === "pending" && !onOnboarding) return { type: "redirect", to: ONBOARDING_PAGE };
  if (visitor.status === "completed" && onOnboarding) return { type: "redirect", to: APP_HOME };
  // Signed out, the page shows the login form; unavailable, the person goes on.
  return { type: "continue" };
}
