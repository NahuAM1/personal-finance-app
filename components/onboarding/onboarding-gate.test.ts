import { describe, expect, it } from "vitest";
import { err, ok } from "@/lib/result";
import { gateAfterRead, needsOnboardingRead } from "./onboarding-gate";

// The backstop of AuthGuard: pages served from the PWA cache never pass the middleware.

describe("whether a page reads the onboarding", () => {
  it("reads it on the pages of the app, while online", () => {
    for (const page of ["/", "/smartpocket", "/onboarding-tips", "/auth/reset-password"]) {
      expect(needsOnboardingRead(page, true)).toBe(true);
    }
  });

  it("never reads it on the onboarding itself", () => {
    for (const page of ["/onboarding", "/onboarding/"]) {
      expect(needsOnboardingRead(page, true)).toBe(false);
      expect(needsOnboardingRead(page, false)).toBe(false);
    }
  });

  it("lets the person through offline without reading it", () => {
    expect(needsOnboardingRead("/", false)).toBe(false);
  });
});

describe("what the app does with what was read", () => {
  it("sends a person with the onboarding pending to it", () => {
    expect(gateAfterRead(ok({ completed: false, aiIncluded: false }))).toBe("redirect");
    expect(gateAfterRead(ok({ completed: false, aiIncluded: true }))).toBe("redirect");
  });

  it("renders the app for whoever completed it", () => {
    expect(gateAfterRead(ok({ completed: true, aiIncluded: false }))).toBe("render");
  });

  it.each(["unauthorized", "unavailable", "connection", "unexpected"] as const)(
    "lets the person through when the read failed (%s)",
    (code) => {
      expect(gateAfterRead(err({ code }))).toBe("render");
    },
  );
});
