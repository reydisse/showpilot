import { describe, expect, it } from "vitest";
import { AUTO_START_ARM_AHEAD_MS, autoStartDecision, shouldArm } from "../show-auto-start";

const startAt = Date.parse("2026-11-29T15:30:00.000Z");
const record = { orgId: "org", showId: "show", serviceDate: "2026-11-29", startAt };
const items = [
  { id: "band", type: "header", status: "upcoming" },
  { id: "welcome", type: "announcement", status: "upcoming" },
  { id: "song", type: "song", status: "upcoming" },
];
const base = { record, now: startAt + 500, settingOn: true, currentStart: new Date(startAt).toISOString(), relayShowId: "show", currentItemId: null, items };

describe("show auto-start", () => {
  it("starts the first playable item at the scheduled start", () => {
    expect(autoStartDecision(base)).toEqual({ kind: "start", itemId: "welcome" });
  });

  it("waits until the start time", () => {
    expect(autoStartDecision({ ...base, now: startAt - 1 })).toEqual({ kind: "wait" });
  });

  it("does nothing when the setting was turned off", () => {
    expect(autoStartDecision({ ...base, settingOn: false })).toEqual({ kind: "drop", reason: "setting-off" });
  });

  it("never starts a show that is already live or has run", () => {
    expect(autoStartDecision({ ...base, currentItemId: "welcome" })).toEqual({ kind: "drop", reason: "already-started" });
    expect(autoStartDecision({ ...base, items: items.map((item) => item.id === "welcome" ? { ...item, status: "complete" } : item) }))
      .toEqual({ kind: "drop", reason: "already-started" });
  });

  it("re-arms a later start and never starts retroactively", () => {
    const later = startAt + 10 * 60_000;
    expect(autoStartDecision({ ...base, currentStart: new Date(later).toISOString() })).toEqual({ kind: "rearm", startAt: later });
    expect(autoStartDecision({ ...base, currentStart: new Date(startAt - 60_000).toISOString() })).toEqual({ kind: "drop", reason: "start-changed" });
    expect(autoStartDecision({ ...base, currentStart: null })).toEqual({ kind: "drop", reason: "start-changed" });
    expect(autoStartDecision({ ...base, now: startAt + 5 * 60_000 })).toEqual({ kind: "drop", reason: "too-late" });
  });

  it("ignores another show's room and an empty rundown", () => {
    expect(autoStartDecision({ ...base, relayShowId: "other" })).toEqual({ kind: "drop", reason: "other-show" });
    expect(autoStartDecision({ ...base, items: [items[0]] })).toEqual({ kind: "drop", reason: "no-items" });
  });

  it("arms only future starts inside the arm-ahead window", () => {
    const now = startAt - 60_000;
    expect(shouldArm(new Date(startAt).toISOString(), now)).toBe(startAt);
    expect(shouldArm(new Date(startAt).toISOString(), startAt)).toBeNull();
    expect(shouldArm(new Date(startAt).toISOString(), startAt - AUTO_START_ARM_AHEAD_MS - 1)).toBeNull();
    expect(shouldArm(null, now)).toBeNull();
  });
});
