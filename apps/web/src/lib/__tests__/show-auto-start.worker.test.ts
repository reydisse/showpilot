import { env } from "cloudflare:workers";
import { abortAllDurableObjects, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, expect, it } from "vitest";
import { rundownRelayKey } from "../rundown-relay-key";
import { rundownInternalRequest } from "../rundown-internal-request.server";
import { armDueAutoStarts } from "../show-auto-start.server";

afterEach(() => abortAllDurableObjects());
const item = (id: string, type = "segment") => ({ id, title: id, type, duration: 60000, notes: "", assignee: "", cue: "", status: "upcoming", sortOrder: 0, hardStop: false });

async function fixture({ settingOn = true, startInMs = 60_000 } = {}) {
  const orgId = crypto.randomUUID();
  const showId = crypto.randomUUID();
  const serviceDate = new Date().toISOString().slice(0, 10);
  const start = new Date(Date.now() + startInMs).toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO organization (id,name,slug,createdAt) VALUES (?,'Auto start',?,CURRENT_TIMESTAMP)").bind(orgId, orgId),
    env.DB.prepare("INSERT INTO rundown (id,orgId,serviceDate,name,scheduledStartTime) VALUES (?,?,?,'Auto show',?)").bind(showId, orgId, serviceDate, start),
    env.DB.prepare("INSERT INTO app_setting (id,orgId,key,value) VALUES (?,?,'auto-start-show',?)").bind(crypto.randomUUID(), orgId, settingOn ? "true" : "false"),
  ]);
  const stub = env.RUNDOWN_RELAY.getByName(rundownRelayKey(orgId, serviceDate, serviceDate, showId));
  const query = new URLSearchParams({ orgId, showId, serviceDate, access: "control" });
  const request = (path: string, action?: string, payload?: unknown) => rundownInternalRequest(`https://rundown.test${path}?${query}`, env.BETTER_AUTH_SECRET,
    action ? { method: "POST", body: JSON.stringify({ action, payload }) } : undefined);
  expect((await stub.fetch(request("/activate", "seed", { items: [item("band", "header"), item("welcome"), item("song")] }))).status).toBe(200);
  const state = async () => (await stub.fetch(request("/state"))).json<{ timer: { currentItemId: string | null; playback: string } }>();
  const command = (action: string, payload?: unknown) => stub.fetch(request("/command", action, payload));
  /** Move the armed start (and the show's start) into the past, as if the clock reached it. */
  const reachStart = async (startAt = Date.now() - 1_000) => {
    await env.DB.prepare("UPDATE rundown SET scheduledStartTime=? WHERE id=?").bind(new Date(startAt).toISOString(), showId).run();
    await runInDurableObject(stub, async (_instance, ctx) => {
      const record = await ctx.storage.get<{ startAt: number }>("show-auto-start");
      if (record) await ctx.storage.put("show-auto-start", { ...record, startAt });
    });
  };
  const armed = () => runInDurableObject(stub, async (_instance, ctx) => ({ record: await ctx.storage.get("show-auto-start"), alarm: await ctx.storage.getAlarm() }));
  return { orgId, showId, stub, state, command, reachStart, armed, start };
}

it("arms the relay for an upcoming start and starts the first playable item at that time", async () => {
  const f = await fixture();
  const result = await armDueAutoStarts(env);
  expect(result.armed).toBeGreaterThanOrEqual(1);
  const { record, alarm } = await f.armed();
  expect(record).toMatchObject({ orgId: f.orgId, showId: f.showId, startAt: Date.parse(f.start) });
  expect(alarm).not.toBeNull();
  expect(alarm!).toBeLessThanOrEqual(Date.parse(f.start));
  await f.reachStart();
  expect(await runDurableObjectAlarm(f.stub)).toBe(true);
  expect((await f.state()).timer).toMatchObject({ currentItemId: "welcome", playback: "play" });
  expect((await f.armed()).record).toBeUndefined();
});

it("does nothing when the setting was turned off before the start time", async () => {
  const f = await fixture();
  await armDueAutoStarts(env);
  await env.DB.prepare("UPDATE app_setting SET value='false' WHERE orgId=? AND key='auto-start-show'").bind(f.orgId).run();
  await f.reachStart();
  await runDurableObjectAlarm(f.stub);
  expect((await f.state()).timer.currentItemId).toBeNull();
  expect((await f.armed()).record).toBeUndefined();
});

it("never restarts a show an operator already started", async () => {
  const f = await fixture();
  await armDueAutoStarts(env);
  expect((await f.command("timer-start", { itemId: "song" })).status).toBe(200);
  await f.reachStart();
  await runDurableObjectAlarm(f.stub);
  expect((await f.state()).timer.currentItemId).toBe("song");
});

it("is never retroactive: a start that has passed is not armed, and a late alarm does not start", async () => {
  const past = await fixture({ startInMs: -60_000 });
  await armDueAutoStarts(env);
  expect((await past.armed()).record).toBeUndefined();

  const late = await fixture();
  await armDueAutoStarts(env);
  await late.reachStart(Date.now() - 10 * 60_000);
  await runDurableObjectAlarm(late.stub);
  expect((await late.state()).timer.currentItemId).toBeNull();
});

it("does not arm orgs with the setting off", async () => {
  const f = await fixture({ settingOn: false });
  await armDueAutoStarts(env);
  expect((await f.armed()).record).toBeUndefined();
});
