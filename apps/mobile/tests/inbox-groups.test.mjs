import assert from "node:assert/strict";
import test from "node:test";
import { groupInbox, inboxKind, inboxTime, inboxTone } from "../src/lib/inbox-groups.ts";

const now = new Date(2026, 11, 9, 10, 30);
const at = (day, hour) => new Date(2026, 11, day, hour, 0).toISOString();
const note = (id, createdAt, extra = {}) => ({ id, type: "assignment", severity: "info", createdAt, readAt: null, ...extra });

test("splits Today from Earlier and keeps server order", () => {
  const groups = groupInbox([note("a", at(9, 9)), note("b", at(9, 0)), note("c", at(8, 23)), note("d", at(1, 12))], now);
  assert.deepEqual(groups.map((group) => [group.key, group.items.map((item) => item.id)]), [
    ["today", ["a", "b"]],
    ["earlier", ["c", "d"]],
  ]);
});

test("drops an empty group", () => {
  assert.deepEqual(groupInbox([note("c", at(8, 9))], now).map((group) => group.key), ["earlier"]);
  assert.deepEqual(groupInbox([], now), []);
});

test("tone follows severity, and resolved incidents read ok", () => {
  assert.equal(inboxTone({ type: "incident-created", severity: "critical" }), "danger");
  assert.equal(inboxTone({ type: "incident-created", severity: "high" }), "danger");
  assert.equal(inboxTone({ type: "assignment", severity: "warning" }), "warn");
  assert.equal(inboxTone({ type: "incident-resolved", severity: "high" }), "ok");
  assert.equal(inboxTone({ type: "text", severity: "info" }), "neutral");
});

test("kind picks the icon family", () => {
  assert.equal(inboxKind("assignment"), "assignment");
  assert.equal(inboxKind("duty-reminder"), "duty");
  assert.equal(inboxKind("incident-assigned"), "incident");
  assert.equal(inboxKind("chat-reaction"), "mention");
  assert.equal(inboxKind("post-show-notes"), "notes");
  assert.equal(inboxKind("connect-device"), "device");
  assert.equal(inboxKind("text"), "info");
});

test("time reads Yesterday, then a weekday, then a date", () => {
  assert.equal(inboxTime(at(8, 12), now), "Yesterday");
  assert.notEqual(inboxTime(at(5, 12), now), "Yesterday");
  assert.match(inboxTime(at(9, 9), now), /9/);
  assert.equal(inboxTime("not a date", now), "");
});
