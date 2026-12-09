import { describe, expect, it } from "vitest";
import { err, ok } from "@/lib/result";
import { isGatedNavigation, onboardingGate, onboardingVisitor } from "./onboarding-gate";
import type { OnboardingVisitor } from "./onboarding-gate";

// What middleware.ts does with a request, decided without a network: the onboarding comes
// before the app for whoever signed in, and nothing else is held back.

const PENDING: OnboardingVisitor = { status: "pending" };
const COMPLETED: OnboardingVisitor = { status: "completed" };
const SIGNED_OUT: OnboardingVisitor = { status: "signed_out" };
const UNAVAILABLE: OnboardingVisitor = { status: "unavailable" };

const TO_ONBOARDING = { type: "redirect", to: "/onboarding" };
const TO_HOME = { type: "redirect", to: "/" };
const CONTINUE = { type: "continue" };

describe("onboardingGate", () => {
  it.each(["/", "/smartpocket", "/smartpocket/chat", "/onboardingx"])(
    "sends who signed in and is pending from %s to the onboarding",
    (pathname) => {
      expect(onboardingGate("GET", pathname, PENDING)).toEqual(TO_ONBOARDING);
    },
  );

  it.each(["/onboarding", "/onboarding/ai"])("lets who is pending see %s", (pathname) => {
    expect(onboardingGate("GET", pathname, PENDING)).toEqual(CONTINUE);
  });

  it.each(["/onboarding", "/onboarding/ai"])("sends who completed it from %s to the app", (pathname) => {
    expect(onboardingGate("GET", pathname, COMPLETED)).toEqual(TO_HOME);
  });

  it.each(["/", "/smartpocket/chat"])("lets who completed it see %s", (pathname) => {
    expect(onboardingGate("GET", pathname, COMPLETED)).toEqual(CONTINUE);
  });

  it.each(["/", "/smartpocket/chat", "/onboarding"])(
    "never moves who has not signed in from %s: the page shows the login form",
    (pathname) => {
      expect(onboardingGate("GET", pathname, SIGNED_OUT)).toEqual(CONTINUE);
    },
  );

  it.each(["/", "/smartpocket/chat", "/onboarding"])(
    "lets the request to %s through when the status could not be read",
    (pathname) => {
      expect(onboardingGate("GET", pathname, UNAVAILABLE)).toEqual(CONTINUE);
    },
  );

  it.each(["POST", "HEAD", "PUT", "DELETE"])("never holds back a %s, which is not a navigation", (method) => {
    expect(onboardingGate(method, "/", PENDING)).toEqual(CONTINUE);
    expect(onboardingGate(method, "/onboarding", COMPLETED)).toEqual(CONTINUE);
  });

  it.each([
    "/api/onboarding",
    "/api/onboarding/complete",
    "/api/ai-key",
    "/_next/static/chunks/main.js",
    "/_next/data/build/index.json",
    "/__nextjs_original-stack-frame",
    "/auth/callback",
    "/auth",
    "/~offline",
    "/sw.js",
    "/swe-worker-5c72df51bb894d1a.js",
    "/manifest.webmanifest",
    "/favicon.ico",
    "/icons/icon-192.png",
    "/images/logo.svg",
    "/robots.txt",
  ])("never holds back %s, which is not a page of the app", (pathname) => {
    expect(isGatedNavigation("GET", pathname)).toBe(false);
    expect(onboardingGate("GET", pathname, PENDING)).toEqual(CONTINUE);
  });

  it.each(["/", "/onboarding", "/smartpocket/transactions", "/apis", "/authors"])(
    "holds back GET %s, a page",
    (pathname) => {
      expect(isGatedNavigation("GET", pathname)).toBe(true);
    },
  );
});

describe("onboardingVisitor", () => {
  it("is pending without a date of completion", () => {
    expect(onboardingVisitor(ok(null))).toEqual(PENDING);
  });

  it("has completed it with a date", () => {
    expect(onboardingVisitor(ok("2026-12-09T12:00:00+00:00"))).toEqual(COMPLETED);
  });

  it("is unavailable when the status could not be read", () => {
    expect(onboardingVisitor(err({ code: "unexpected" }))).toEqual(UNAVAILABLE);
  });
});
