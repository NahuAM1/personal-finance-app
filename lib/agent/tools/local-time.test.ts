import { describe, expect, it } from "vitest";
import { instantOf, localDateTimeOf, monthOf } from "./local-time";
import { conversationStart } from "@/lib/agent/turn/context";

// The agent lives in the calendar of Argentina, never in the one of UTC.

describe("the time of Argentina", () => {
  it("is still the 31st at 23:30, when it is already the 1st in UTC", () => {
    const lateNight = new Date("2027-01-01T02:30:00Z");

    expect(localDateTimeOf(lateNight)).toEqual({ date: "2026-12-31", time: "23:30", weekday: "Thursday" });
    expect(monthOf(localDateTimeOf(lateNight).date)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });

  it("knows the instant of a local time", () => {
    expect(instantOf("2026-12-31", "00:00").toISOString()).toBe("2026-12-31T03:00:00.000Z");
  });

  it("starts a conversation at local midnight, or six hours ago if that is earlier", () => {
    expect(conversationStart(new Date("2026-12-07T15:00:00Z")).toISOString()).toBe("2026-12-07T03:00:00.000Z");
    expect(conversationStart(new Date("2026-12-07T04:00:00Z")).toISOString()).toBe("2026-12-06T22:00:00.000Z");
  });
});
