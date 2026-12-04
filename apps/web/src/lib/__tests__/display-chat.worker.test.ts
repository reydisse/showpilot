import { seedRelayMember } from "@/test/relay-fixtures";
import { env } from "cloudflare:workers";
import { abortAllDurableObjects } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";

// Operator screens receive chat cues and alerts through a read-only display
// connection. Stage (kiosk) screens and other chat traffic never reach it.

afterEach(async () => { await abortAllDurableObjects(); });

function frames(socket: WebSocket) {
  const received: Record<string, unknown>[] = [];
  const waiters: Array<{ match: (frame: Record<string, unknown>) => boolean; resolve: (frame: Record<string, unknown>) => void }> = [];
  socket.addEventListener("message", (event) => {
    const frame = JSON.parse(typeof event.data === "string" ? event.data : "{}") as Record<string, unknown>;
    received.push(frame);
    for (const waiter of [...waiters]) if (waiter.match(frame)) { waiters.splice(waiters.indexOf(waiter), 1); waiter.resolve(frame); }
  });
  const next = (match: (frame: Record<string, unknown>) => boolean) => new Promise<Record<string, unknown>>((resolve, reject) => {
    const found = received.find(match);
    if (found) { resolve(found); return; }
    waiters.push({ match, resolve });
    setTimeout(() => reject(new Error("Timed out waiting for a frame")), 3_000);
  });
  return { received, next };
}

async function openMember(orgId: string) {
  const authority = await seedRelayMember(orgId, "user-1");
  const url = new URL("https://chat.test/ws");
  url.search = new URLSearchParams({ orgId, room: "production", userId: "user-1", name: "Jordan Lee", role: "Producer", access: "write", authUserId: authority.userId, authSessionId: authority.sessionId }).toString();
  const response = await env.CHAT_RELAY.getByName(`${orgId}:production`).fetch(new Request(url, { headers: { Upgrade: "websocket" } }));
  if (!response.webSocket) throw new Error("Member chat did not upgrade");
  const socket = response.webSocket;
  const seen = frames(socket);
  socket.accept();
  await seen.next((frame) => frame.type === "hydrate");
  return { socket, seen };
}

async function openRelayDisplay(orgId: string, params: Record<string, string>, secret = env.BETTER_AUTH_SECRET) {
  const url = new URL("https://chat.test/internal/display-ws");
  url.search = new URLSearchParams({ orgId, room: "production", ...params }).toString();
  return env.CHAT_RELAY.getByName(`${orgId}:production`).fetch(new Request(url, { headers: { Upgrade: "websocket", "x-showpilot-internal-secret": secret } }));
}

describe("chat relay display connection", () => {
  it("delivers only cues and alerts, stripped, and ignores anything the display sends", async () => {
    const orgId = `display-chat-${crypto.randomUUID()}`;
    const member = await openMember(orgId);
    const response = await openRelayDisplay(orgId, { displayExpiresAt: String(Date.now() + 60_000), kinds: "alert,cue" });
    expect(response.status).toBe(101);
    const display = response.webSocket!;
    const seen = frames(display);
    display.accept();
    expect(await seen.next((frame) => frame.type === "display-hydrate")).toMatchObject({ events: [] });

    display.send(JSON.stringify({ type: "message", text: "From a display", messageType: "alert" }));
    member.socket.send(JSON.stringify({ type: "typing", typing: true }));
    member.socket.send(JSON.stringify({ type: "message", text: "Ordinary chat", clientMessageId: "m-text" }));
    member.socket.send(JSON.stringify({ type: "message", messageType: "alert", text: "Fire exit on stage right is blocked.", clientMessageId: "m-alert" }));
    member.socket.send(JSON.stringify({ type: "message", messageType: "cue", text: "Standby: lyrics for verse 2", clientMessageId: "m-cue" }));

    const cue = await seen.next((frame) => frame.type === "display-event" && (frame.event as { kind: string }).kind === "cue");
    expect(cue.event).toEqual({ id: expect.any(String), kind: "cue", text: "Standby: lyrics for verse 2", senderName: "Jordan Lee", timestamp: expect.any(Number) });
    const events = seen.received.filter((frame) => frame.type === "display-event").map((frame) => (frame.event as { text: string }).text);
    expect(events).toEqual(["Fire exit on stage right is blocked.", "Standby: lyrics for verse 2"]);
    expect(seen.received.every((frame) => String(frame.type).startsWith("display-"))).toBe(true);
    // The display's own frame was ignored: the member never saw it, and the display is still open.
    expect(member.seen.received.some((frame) => (frame.message as { text?: string } | undefined)?.text === "From a display")).toBe(false);
    expect(display.readyState).toBe(WebSocket.OPEN);

    // A display that connects later is caught up on what is still showing.
    const late = await openRelayDisplay(orgId, { displayExpiresAt: String(Date.now() + 60_000), kinds: "alert" });
    const lateSeen = frames(late.webSocket!);
    late.webSocket!.accept();
    const hydrate = await lateSeen.next((frame) => frame.type === "display-hydrate");
    expect((hydrate.events as Array<{ kind: string }>).map((event) => event.kind)).toEqual(["alert"]);
  });

  it("refuses connections without the gateway secret, with an expired pass or with nothing to show", async () => {
    const orgId = `display-chat-refuse-${crypto.randomUUID()}`;
    expect((await openRelayDisplay(orgId, { displayExpiresAt: String(Date.now() + 60_000), kinds: "alert" }, "wrong-secret")).status).toBe(401);
    expect((await openRelayDisplay(orgId, { displayExpiresAt: String(Date.now() - 1), kinds: "alert" })).status).toBe(401);
    expect((await openRelayDisplay(orgId, { displayExpiresAt: String(Date.now() + 60_000), kinds: "text,system" })).status).toBe(403);
  });
});
