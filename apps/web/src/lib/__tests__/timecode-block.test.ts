import { describe, expect, it } from "vitest";
import { timecodeBlockView } from "../timecode-block";
import type { TimecodePresentationSample } from "../timecode-presentation";

const sample = (status: NonNullable<TimecodePresentationSample["signal"]>["status"], over: Partial<TimecodePresentationSample> = {}): TimecodePresentationSample =>
  ({ display: "01:02:14:08", running: true, serverTime: 0, sourceKind: "mtc", signal: { status, lastFeedAt: 0 }, ...over });
const ok = { connected: true, stale: false };

describe("timecode block states (canvas: Timecode block · states)", () => {
  it("locks to an external source with a green dot", () => {
    expect(timecodeBlockView(sample("live"), ok)).toMatchObject({ line: "MTC · Locked", lineTone: "ok", digitsTone: "ink", stageHeld: false });
    expect(timecodeBlockView(sample("live", { sourceKind: "ltc-bridge" }), ok)?.line).toBe("LTC · Locked");
    expect(timecodeBlockView(sample("live", { sourceKind: "network" }), ok)?.line).toBe("Network · Locked");
  });

  it("shows the internal generator with a neutral dot", () => {
    expect(timecodeBlockView(sample("live", { sourceKind: "internal-freerun" }), ok)).toMatchObject({ line: "Internal · Free-run", lineTone: "neutral", digitsTone: "ink" });
    expect(timecodeBlockView(sample("live", { sourceKind: "internal-rundown" }), ok)?.line).toBe("Internal · Rundown");
  });

  it("holds the position when paused or stopped, in ink-2", () => {
    expect(timecodeBlockView(sample("paused"), ok)).toMatchObject({ line: "MTC · Paused · held", digitsTone: "ink2", stageHeld: false });
    expect(timecodeBlockView(sample("midi-stopped"), ok)?.line).toBe("MTC · Stopped · held");
  });

  it("shows dashes while waiting for the first frame", () => {
    expect(timecodeBlockView(sample("waiting"), ok)).toMatchObject({ line: "MTC · Waiting for timecode", dashes: true, digitsTone: "ink3" });
    expect(timecodeBlockView(sample("midi-waiting"), ok)?.dashes).toBe(true);
  });

  it("warns and tells stage it is held when the signal is lost, stalls or the format changes", () => {
    for (const status of ["timecode-lost", "timecode-stalled"] as const) {
      expect(timecodeBlockView(sample(status), ok)).toMatchObject({ line: "MTC · Signal lost · held", lineTone: "warn", digitsTone: "ink3", stageHeld: true });
    }
    expect(timecodeBlockView(sample("live"), { connected: true, stale: true })?.stageHeld).toBe(true);
    expect(timecodeBlockView(sample("format-mismatch"), ok)).toMatchObject({ line: "Format mismatch · held", lineTone: "warn", stageHeld: true });
  });

  it("says unconfirmed while the display reconnects", () => {
    expect(timecodeBlockView(sample("live"), { connected: false, stale: false })).toMatchObject({ line: "Timecode unconfirmed", digitsTone: "ink3", stageHeld: false });
  });

  it("draws nothing when there is no timecode or the clock is idle", () => {
    expect(timecodeBlockView(null, ok)).toBeNull();
    expect(timecodeBlockView(sample("idle"), ok)).toBeNull();
  });
});
