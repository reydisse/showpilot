import { describe, expect, it } from "vitest";
import {
  activeDisplayChatEvents,
  applyDisplayChatFrame,
  displayChatFrame,
  parseDisplayChatFrame,
  tickDisplayChatRows,
  visibleDisplayChatRows,
  type DisplayChatKind,
  type DisplayChatRow,
} from "../display-chat-events";
import { operatorDisplayBlocks, operatorDisplayChatKinds } from "../operator-display-blocks";

const both = new Set<DisplayChatKind>(["alert", "cue"]);
const message = (over: Record<string, unknown> = {}) => ({
  id: "m1", orgId: "org-1", senderId: "u1", senderName: "Jordan Lee", text: "Standby: lyrics on screen for verse 2",
  type: "cue", timestamp: 1_000, roomId: "production", attachments: [{ id: "f" }], reactions: [], ...over,
});
const row = (id: string, kind: DisplayChatKind, timestamp: number, remainingMs = 30_000): DisplayChatRow =>
  ({ id, kind, text: id, senderName: "", timestamp, remainingMs });

describe("what a display may receive", () => {
  it("sends only cues and alerts, stripped to id, kind, text, sender and time", () => {
    const frame = displayChatFrame(JSON.stringify({ type: "message", message: message() }), both, 5_000);
    expect(frame).toEqual({ type: "display-event", event: { id: "m1", kind: "cue", text: "Standby: lyrics on screen for verse 2", senderName: "Jordan Lee", timestamp: 1_000 } });
    expect(JSON.stringify(frame)).not.toContain("senderId");
    expect(JSON.stringify(frame)).not.toContain("attachments");
  });

  it("caps display text at 200 characters and folds whitespace", () => {
    const frame = displayChatFrame(JSON.stringify({ type: "message", message: message({ text: `Line one\n\nline two ${"x".repeat(400)}` }) }), both, 0);
    const text = frame?.type === "display-event" ? frame.event.text : "";
    expect(text.startsWith("Line one line two")).toBe(true);
    expect(text.length).toBe(200);
  });

  it("drops ordinary messages, other rooms, typing, receipts, gateway status and kinds admins turned off", () => {
    expect(displayChatFrame(JSON.stringify({ type: "message", message: message({ type: "text" }) }), both, 0)).toBeNull();
    expect(displayChatFrame(JSON.stringify({ type: "message", message: message({ type: "system" }) }), both, 0)).toBeNull();
    expect(displayChatFrame(JSON.stringify({ type: "message", message: message({ roomId: "planning" }) }), both, 0)).toBeNull();
    expect(displayChatFrame(JSON.stringify({ type: "typing", userId: "u1", typing: true }), both, 0)).toBeNull();
    expect(displayChatFrame(JSON.stringify({ type: "read-receipt", userId: "u1", readAt: 1 }), both, 0)).toBeNull();
    expect(displayChatFrame(JSON.stringify({ type: "gateway-status", status: "error", error: "token" }), both, 0)).toBeNull();
    expect(displayChatFrame(JSON.stringify({ type: "message", message: message() }), new Set<DisplayChatKind>(["alert"]), 0)).toBeNull();
    expect(displayChatFrame("not json", both, 0)).toBeNull();
  });

  it("updates a row on edit and retracts it on delete or when it stops being a cue", () => {
    expect(displayChatFrame(JSON.stringify({ type: "message-edited", message: message({ text: "Standby: verse 3" }) }), both, 0))
      .toMatchObject({ type: "display-event", event: { id: "m1", text: "Standby: verse 3" } });
    expect(displayChatFrame(JSON.stringify({ type: "message-deleted", message: message({ deletedAt: 9 }) }), both, 0)).toEqual({ type: "display-retract", id: "m1" });
    expect(displayChatFrame(JSON.stringify({ type: "message-edited", message: message({ type: "text" }) }), both, 0)).toEqual({ type: "display-retract", id: "m1" });
  });

  it("replays only events still within their hold time when a display connects", () => {
    const history = [
      message({ id: "old-cue", timestamp: 0 }),
      message({ id: "new-cue", timestamp: 40_000 }),
      message({ id: "alert", type: "alert", timestamp: 10_000 }),
      message({ id: "chat", type: "text", timestamp: 60_000 }),
    ];
    expect(activeDisplayChatEvents(history, both, 65_000).map((event) => event.id)).toEqual(["new-cue", "alert"]);
  });

  it("round-trips the frames a screen parses", () => {
    const event = { id: "a", kind: "alert", text: "Fire exit blocked", senderName: "Sam", timestamp: 5 };
    expect(parseDisplayChatFrame(JSON.stringify({ type: "display-event", event }))).toEqual({ type: "display-event", event });
    expect(parseDisplayChatFrame(JSON.stringify({ type: "display-hydrate", serverTime: 9, events: [event, { bad: true }] })))
      .toEqual({ type: "display-hydrate", serverTime: 9, events: [event] });
    expect(parseDisplayChatFrame(JSON.stringify({ type: "message", message: message() }))).toBeNull();
  });
});

describe("rows on screen", () => {
  it("shows two rows at most, alerts above cues, newest first inside each", () => {
    const rows = [row("c1", "cue", 1), row("a1", "alert", 2), row("c2", "cue", 3), row("a2", "alert", 4)];
    const { visible, waiting } = visibleDisplayChatRows(rows);
    expect(visible.map((r) => r.id)).toEqual(["a2", "a1"]);
    expect(waiting).toBe(2);
  });

  it("clears a cue after 30 s and an alert after 60 s, counting only rows on screen", () => {
    let rows = applyDisplayChatFrame([], { type: "display-event", event: { id: "c", kind: "cue", text: "Cue", senderName: "", timestamp: 0 } });
    rows = applyDisplayChatFrame(rows, { type: "display-event", event: { id: "a", kind: "alert", text: "Alert", senderName: "", timestamp: 1 } });
    rows = applyDisplayChatFrame(rows, { type: "display-event", event: { id: "a2", kind: "alert", text: "Alert 2", senderName: "", timestamp: 2 } });
    // Two alerts are on screen; the cue waits and keeps its full 30 s.
    rows = tickDisplayChatRows(rows, 30_000, true);
    expect(rows.find((r) => r.id === "c")?.remainingMs).toBe(30_000);
    rows = tickDisplayChatRows(rows, 30_000, true);
    expect(rows.map((r) => r.id)).toEqual(["c"]);
    rows = tickDisplayChatRows(rows, 30_000, true);
    expect(rows).toEqual([]);
  });

  it("pauses every clear timer while reconnecting", () => {
    const rows = [row("c", "cue", 0, 12_000)];
    expect(tickDisplayChatRows(rows, 60_000, false)).toEqual(rows);
  });

  it("on reconnect keeps rows the relay still has, at their paused time, and drops the rest", () => {
    const rows = [row("kept", "cue", 0, 12_000), row("gone", "cue", 0, 12_000)];
    const next = applyDisplayChatFrame(rows, { type: "display-hydrate", serverTime: 25_000, events: [
      { id: "kept", kind: "cue", text: "kept", senderName: "", timestamp: 0 },
      { id: "new", kind: "alert", text: "new", senderName: "", timestamp: 20_000 },
    ] });
    expect(next.map((r) => [r.id, r.remainingMs])).toEqual([["kept", 12_000], ["new", 55_000]]);
  });
});

describe("Production Defaults › Operator screen", () => {
  it("turns chat cues and alerts on by default and lets admins turn each off", () => {
    expect(operatorDisplayChatKinds(operatorDisplayBlocks({}))).toEqual(["alert", "cue"]);
    expect(operatorDisplayChatKinds(operatorDisplayBlocks({ "operator-display-chat-cues": "false" }))).toEqual(["alert"]);
    expect(operatorDisplayChatKinds(operatorDisplayBlocks({ "operator-display-chat-alerts": "false", "operator-display-chat-cues": "false" }))).toEqual([]);
  });
});
