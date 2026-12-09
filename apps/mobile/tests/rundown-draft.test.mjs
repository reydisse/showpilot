import assert from "node:assert/strict";
import test from "node:test";
import { draftChanged, itemDraftFields, reorderWithLocks } from "../src/lib/rundown-item-draft.ts";

const item = { id: "a", title: "Welcome", type: "announcement", duration: 300000, assignee: "Deacon", cue: "", notes: "", hardStop: false };

test("an untouched draft has no changes", () => {
  assert.equal(draftChanged({ base: { item }, fields: itemDraftFields(item) }), false);
  assert.equal(draftChanged({ base: { item: null }, fields: itemDraftFields(null) }), false);
});

test("any edited field counts as a change", () => {
  assert.equal(draftChanged({ base: { item }, fields: { ...itemDraftFields(item), duration: "7:00" } }), true);
  assert.equal(draftChanged({ base: { item }, fields: { ...itemDraftFields(item), hardStop: true } }), true);
  assert.equal(draftChanged({ base: { item: null }, fields: { ...itemDraftFields(null), title: "Offering reminder" } }), true);
});

test("reorder moves an item and returns the new order", () => {
  assert.deepEqual(reorderWithLocks(["a", "b", "c", "d"], "d", 1, new Set()), ["a", "d", "b", "c"]);
  assert.deepEqual(reorderWithLocks(["a", "b", "c", "d"], "a", 3, new Set()), ["b", "c", "d", "a"]);
});

test("nothing lands above the live or finished cues", () => {
  const locked = new Set(["a", "b"]);
  assert.deepEqual(reorderWithLocks(["a", "b", "c", "d"], "d", 0, locked), ["a", "b", "d", "c"]);
  assert.equal(reorderWithLocks(["a", "b", "c", "d"], "c", 0, locked), null);
});

test("locked rows cannot move and a no-op returns null", () => {
  assert.equal(reorderWithLocks(["a", "b", "c"], "a", 2, new Set(["a"])), null);
  assert.equal(reorderWithLocks(["a", "b", "c"], "b", 1, new Set()), null);
  assert.equal(reorderWithLocks(["a", "b"], "z", 0, new Set()), null);
});
