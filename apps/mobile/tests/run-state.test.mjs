import { test } from "node:test";
import assert from "node:assert/strict";
import { ATTENTION_MS, clock, driftLabel, plannedStarts, runView } from "../src/lib/run-state.ts";

const item = (id, extra = {}) => ({
  id, title: id, type: "segment", duration: 300_000, notes: "", assignee: "", cue: "", status: "upcoming",
  sortOrder: 0, revision: 0, hardStop: false, ...extra,
});
const timer = (extra = {}) => ({ playback: "play", currentItemId: null, elapsed: 0, startedAt: null, pausedAt: null, mode: "count-down", ...extra });
const items = [
  item("Pre-service", { type: "header" }),
  item("Welcome"),
  item("Sermon section", { type: "header" }),
  item("Sermon", { duration: 1_500_000, scheduledStart: "2026-12-06T15:30:00.000Z", actualStart: "2026-12-06T15:32:10.000Z" }),
  item("Closing"),
];

test("finds the current cue, its section, the next cue and the position", () => {
  const view = runView(items, timer({ currentItemId: "Sermon" }), 60_000);
  assert.equal(view.current?.id, "Sermon");
  assert.equal(view.section, "Sermon section");
  assert.equal(view.next?.id, "Closing");
  assert.equal(view.position, 2);
  assert.equal(view.total, 3);
  assert.equal(view.phase, "playing");
});

test("standby points Next at the first unfinished cue", () => {
  const view = runView(items, timer({ playback: "stop" }), 0);
  assert.equal(view.phase, "standby");
  assert.equal(view.current, null);
  assert.equal(view.next?.id, "Welcome");
  // After Stop the relay can keep the last cue id; Start show still begins at the first unfinished cue.
  const stopped = runView([items[0], { ...items[1], status: "complete" }, ...items.slice(2)], timer({ playback: "stop", currentItemId: "Sermon" }), 0);
  assert.equal(stopped.current, null);
  assert.equal(stopped.next?.id, "Sermon");
});

test("turns amber at 1:30 left and red past zero", () => {
  const current = timer({ currentItemId: "Welcome" });
  assert.equal(runView(items, current, 300_000 - ATTENTION_MS - 1).tone, "normal");
  assert.equal(runView(items, current, 300_000 - ATTENTION_MS).tone, "attention");
  assert.equal(runView(items, current, 300_001).tone, "overtime");
  assert.equal(runView(items, timer({ currentItemId: "Welcome", mode: "clock" }), 400_000).tone, "normal");
});

test("planned starts come from the show start and the durations before each cue", () => {
  const plain = items.map(({ scheduledStart, actualStart, ...rest }) => rest);
  const starts = plannedStarts(plain, "2026-12-06T15:00:00.000Z");
  assert.equal(starts.get("Welcome"), Date.parse("2026-12-06T15:00:00.000Z"));
  assert.equal(starts.get("Sermon"), Date.parse("2026-12-06T15:05:00.000Z"));
  assert.equal(starts.get("Closing"), Date.parse("2026-12-06T15:30:00.000Z"));
  assert.equal(plannedStarts(plain, null).size, 0);
  // A server-sent scheduledStart wins and moves the cursor.
  assert.equal(plannedStarts(items, "2026-12-06T15:00:00.000Z").get("Closing"), Date.parse("2026-12-06T15:55:00.000Z"));
});

test("schedule drift compares the projected end with the planned end", () => {
  const plain = items.map(({ scheduledStart, actualStart, ...rest }) => rest);
  const showStart = "2026-12-06T15:00:00.000Z";
  // Sermon planned 15:05. One minute in at 15:08:10 means it started 2:10 late.
  const view = runView(plain, timer({ currentItemId: "Sermon" }), 60_000, { showStart, now: Date.parse("2026-12-06T15:08:10.000Z") });
  assert.equal(view.driftMs, 130_000);
  assert.equal(driftLabel(view.driftMs), "+2:10 late");
  assert.equal(runView(plain, timer({ currentItemId: "Sermon" }), 60_000).driftMs, null);
  // Welcome is planned 15:00–15:05. At 15:08, 7 minutes in (2 over), it ends 3 minutes late.
  const over = runView(plain, timer({ currentItemId: "Welcome" }), 420_000, { showStart, now: Date.parse("2026-12-06T15:08:00.000Z") });
  assert.equal(over.tone, "overtime");
  assert.equal(driftLabel(over.driftMs), "+3:00 late");
  assert.equal(driftLabel(-45_000), "0:45 early");
  assert.equal(driftLabel(10_000), "On time");
  assert.equal(driftLabel(null), "—");
});

test("clock formats minutes, hours and overtime", () => {
  assert.equal(clock(760_000), "12:40");
  assert.equal(clock(3_725_000), "1:02:05");
  assert.equal(clock(-75_000), "−1:15");
});
