import { describe, expect, it } from "vitest";
import { countdownStep, finalMinuteFraction, formatCountdown, formatLate, formatServiceDate, idlePhase, serverClockOffset } from "../display-countdown";

const start = "2026-11-29T15:30:00.000Z";
const startMs = Date.parse(start);
const upcoming = [{ type: "header", status: "upcoming" }, { type: "segment", status: "upcoming" }, { type: "song", status: "upcoming" }];
const base = { items: upcoming, scheduledStartTime: start, audience: "operator" as const, autoStart: false };

describe("idle display phases", () => {
  it("has no show without playable items", () => {
    expect(idlePhase({ ...base, items: [], now: startMs })).toEqual({ kind: "no-show" });
    expect(idlePhase({ ...base, items: [{ type: "header", status: "upcoming" }], now: startMs })).toEqual({ kind: "no-show" });
  });

  it("is complete when every non-header item is complete, and between items otherwise", () => {
    const done = upcoming.map((item) => ({ ...item, status: item.type === "header" ? "upcoming" : "complete" }));
    expect(idlePhase({ ...base, items: done, now: startMs + 999_999 })).toEqual({ kind: "complete" });
    const half = [{ type: "segment", status: "complete" }, { type: "song", status: "upcoming" }];
    expect(idlePhase({ ...base, items: half, now: startMs + 999_999 })).toEqual({ kind: "between" });
  });

  it("waits when the show has no start time", () => {
    expect(idlePhase({ ...base, scheduledStartTime: null, now: startMs })).toEqual({ kind: "waiting" });
  });

  it.each([
    [25 * 3_600_000, "far"],
    [2 * 3_600_000, "day"],
    [41 * 60_000, "hour"],
    [42_000, "minute"],
    [7_000, "final"],
  ] as const)("counts down %i ms as %s", (remaining, step) => {
    expect(idlePhase({ ...base, now: startMs - remaining })).toEqual({ kind: "countdown", remainingMs: remaining, step });
  });

  it("stands by through the grace period, then shows Late by to operators only", () => {
    expect(idlePhase({ ...base, now: startMs })).toEqual({ kind: "standing-by" });
    expect(idlePhase({ ...base, now: startMs + 9_000 })).toEqual({ kind: "standing-by" });
    expect(idlePhase({ ...base, now: startMs + 252_000 })).toEqual({ kind: "late", lateMs: 252_000 });
    expect(idlePhase({ ...base, audience: "stage", now: startMs + 252_000 })).toEqual({ kind: "standing-by" });
  });

  it("never shows Late by or Standing by when the show starts automatically", () => {
    expect(idlePhase({ ...base, autoStart: true, now: startMs + 30_000 })).toEqual({ kind: "starting" });
    // If the server never started it, the display falls back to the normal rules.
    expect(idlePhase({ ...base, autoStart: true, now: startMs + 252_000 })).toEqual({ kind: "late", lateMs: 252_000 });
  });
});

describe("countdown formatting", () => {
  it("uses days and hours far out, H:MM:SS within a day and MM:SS within an hour", () => {
    expect(formatCountdown((6 * 24 + 23) * 3_600_000 + 5_000, "far")).toBe("6d 23h");
    expect(formatCountdown(2 * 3_600_000 + 14 * 60_000 + 18_000, "day")).toBe("2:14:18");
    expect(formatCountdown(41 * 60_000 + 57_000, "hour")).toBe("41:57");
    expect(formatCountdown(42_000, "minute")).toBe("00:42");
    expect(formatCountdown(6_100, "final")).toBe("00:07");
    expect(formatCountdown(0, "final")).toBe("00:00");
  });

  it("formats lateness and the draining bar", () => {
    expect(formatLate(252_000)).toBe("04:12");
    expect(formatLate(3_725_000)).toBe("1:02:05");
    expect(finalMinuteFraction(30_000)).toBe(0.5);
    expect(finalMinuteFraction(90_000)).toBe(1);
  });

  it("picks steps at the documented boundaries", () => {
    expect(countdownStep(24 * 3_600_000)).toBe("day");
    expect(countdownStep(3_600_000)).toBe("hour");
    expect(countdownStep(60_000)).toBe("minute");
    expect(countdownStep(10_000)).toBe("final");
  });
});

describe("clock and dates", () => {
  it("offsets the device clock by the server time and ignores absurd offsets", () => {
    expect(serverClockOffset(1_000, 3_500)).toBe(2_500);
    expect(serverClockOffset(undefined, 3_500)).toBe(0);
    expect(serverClockOffset(0, 3 * 24 * 3_600_000)).toBe(0);
  });

  it("formats a service date without shifting the day", () => {
    expect(formatServiceDate("2026-11-29")).toBe("Sunday, Nov 29");
    expect(formatServiceDate("bad")).toBe("");
  });
});

describe("display mode selection", () => {
  it("never raises a kiosk token or the clean output to operator", async () => {
    const { displayMode } = await import("../display-countdown");
    for (const view of [null, "timer", "stage", "minimal", "bogus"]) {
      expect(displayMode({ audience: "stage", view, clean: false })).toBe("stage");
      expect(displayMode({ audience: "operator", view, clean: true })).toBe("stage");
    }
  });

  it("opens a member pass in operator mode unless view=stage or the retired view=minimal lowers it", async () => {
    const { displayMode } = await import("../display-countdown");
    expect(displayMode({ audience: "operator", view: null, clean: false })).toBe("operator");
    expect(displayMode({ audience: "operator", view: "timer", clean: false })).toBe("operator");
    expect(displayMode({ audience: "operator", view: "bogus", clean: false })).toBe("operator");
    expect(displayMode({ audience: "operator", view: "stage", clean: false })).toBe("stage");
    expect(displayMode({ audience: "operator", view: "minimal", clean: false })).toBe("stage");
  });
});

describe("display mode with a look", () => {
  it("follows the look's audience for a member pass, including Desktop outputs", async () => {
    const { displayMode } = await import("../display-countdown");
    expect(displayMode({ audience: "operator", view: null, clean: true, lookAudience: "operator" })).toBe("operator");
    expect(displayMode({ audience: "operator", view: null, clean: true, lookAudience: null })).toBe("stage");
    expect(displayMode({ audience: "operator", view: null, clean: false, lookAudience: "stage" })).toBe("stage");
  });
  it("never raises a kiosk token, and view=stage still lowers", async () => {
    const { displayMode } = await import("../display-countdown");
    expect(displayMode({ audience: "stage", view: null, clean: false, lookAudience: "operator" })).toBe("stage");
    expect(displayMode({ audience: "operator", view: "stage", clean: false, lookAudience: "operator" })).toBe("stage");
  });
});
