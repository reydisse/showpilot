import assert from "node:assert/strict";
import test from "node:test";
import { timelineRowOpen, timelineTag, timelineTimecode } from "../src/lib/timecode-row.ts";

const cue = (extra = {}) => ({ id: "c1", enabled: true, ...extra });

test("failure and timing problems outrank the cue's own state", () => {
  assert.deepEqual(timelineTag(cue({ executionStatus: "failed", enabled: false }), null, true), { label: "Failed", tone: "danger" });
  assert.deepEqual(timelineTag(cue({ fired: true }), "missed", false), { label: "Missed", tone: "warn" });
  assert.deepEqual(timelineTag(cue(), "overdue", true), { label: "Overdue", tone: "warn" });
});

test("cue states read in plain words", () => {
  assert.equal(timelineTag(cue({ executionStatus: "dispatching" }), null, false).label, "Sending");
  assert.equal(timelineTag(cue({ enabled: false }), null, false).label, "Disabled");
  assert.equal(timelineTag(cue({ skipped: true }), null, false).label, "Skipped");
  assert.deepEqual(timelineTag(cue({ executionStatus: "acknowledged", fired: true }), null, false), { label: "Acknowledged", tone: "ok" });
  assert.equal(timelineTag(cue({ fired: true }), null, false).label, "Fired");
});

test("only the next scheduled cue is marked next", () => {
  assert.deepEqual(timelineTag(cue(), null, true), { label: "Scheduled · next", tone: "strong" });
  assert.deepEqual(timelineTag(cue(), null, false), { label: "Scheduled", tone: "neutral" });
});

test("next, failed, disabled and selected rows show their actions", () => {
  assert.equal(timelineRowOpen(cue(), true, false), true);
  assert.equal(timelineRowOpen(cue({ executionStatus: "failed" }), false, false), true);
  assert.equal(timelineRowOpen(cue({ enabled: false }), false, false), true);
  assert.equal(timelineRowOpen(cue(), false, true), true);
  assert.equal(timelineRowOpen(cue(), false, false), false);
});

test("timecode uses ; for drop-frame", () => {
  const time = { hours: 10, minutes: 5, seconds: 0, frames: 8 };
  assert.equal(timelineTimecode(time, "df"), "10:05:00;08");
  assert.equal(timelineTimecode(time, "ndf"), "10:05:00:08");
});
