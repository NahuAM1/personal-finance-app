import { describe, expect, it } from "vitest";
import { addMonths, instantOf, localDateOf, localDateTimeOf, monthOf } from "./local-time";
import { conversationStart } from "@/lib/agent/turn/context";

// The app lives in the calendar of Argentina, never in the one of UTC.

describe("the day of Argentina", () => {
  it("is still the 31st at 23:30, when it is already the 1st in UTC", () => {
    expect(localDateOf(new Date("2027-01-01T02:30:00Z"))).toBe("2026-12-31");
  });

  it("is the 1st at 00:30", () => {
    expect(localDateOf(new Date("2027-01-01T03:30:00Z"))).toBe("2027-01-01");
  });
});

describe("a day some months later", () => {
  it("keeps the day of the month", () => {
    expect(addMonths("2026-03-01", 1)).toBe("2026-04-01");
    expect(addMonths("2026-11-15", 3)).toBe("2027-02-15");
    expect(addMonths("2026-06-15", 0)).toBe("2026-06-15");
  });

  it("is the last day of a shorter month", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-08-31", 1)).toBe("2026-09-30");
  });

  it("goes back with negative months", () => {
    expect(addMonths("2026-03-31", -1)).toBe("2026-02-28");
    expect(addMonths("2026-01-15", -2)).toBe("2025-11-15");
  });
});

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
