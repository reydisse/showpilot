import { describe, expect, it } from "vitest";
import {
  BUILTIN_LOOKS,
  EMPTY_LOOKS_DOC,
  defaultLook,
  deleteLook,
  describeLook,
  duplicateLook,
  lookShowsOwners,
  lookChatKinds,
  looksFor,
  normalizeLook,
  readDisplayLooks,
  resolveLook,
  serializeDisplayLooks,
  upsertLook,
  type DisplayLooksDoc,
} from "../display-looks";

const foh = duplicateLook(BUILTIN_LOOKS.operator, "look-foh", "FOH operator · with timecode");
foh.blocks.timecode = true;
const stageTc = duplicateLook(BUILTIN_LOOKS.stage, "look-stagetc", "Stage · timecode");
stageTc.blocks.timecode = true;
const doc: DisplayLooksDoc = { looks: [foh, stageTc], defaults: { operator: "look-foh", stage: "stage" } };

describe("built-in looks", () => {
  it("operator equals today's screen; stage adds the show title and owners and never shows operator-only blocks", () => {
    expect(Object.entries(BUILTIN_LOOKS.operator.blocks).filter(([, on]) => !on).map(([id]) => id)).toEqual(["timecode", "item-owner", "show-end", "preshow-title"]);
    expect(Object.entries(BUILTIN_LOOKS.stage.blocks).filter(([, on]) => on).map(([id]) => id)).toEqual(["clock", "item-title", "item-owner", "progress", "next", "preshow-title"]);
    expect(describeLook(BUILTIN_LOOKS.stage)).toBe("Show title · clock · timer · owners · Next · stage and priority messages");
    expect(describeLook(foh)).toBe("Operator, plus timecode");
    expect(describeLook(normalizeLook({ ...foh, blocks: { ...foh.blocks, "chat-cues": false, elapsed: false } }))).toBe("Operator, plus timecode, without cues and elapsed");
  });

  it("every stage screen names owners and shows the show title (Rey, Dec 5); operator screens do not change", () => {
    expect(BUILTIN_LOOKS.stage).toMatchObject({ nextOwner: true, blocks: { "item-owner": true, "preshow-title": true } });
    expect(lookShowsOwners(BUILTIN_LOOKS.stage)).toBe(true);
    expect(BUILTIN_LOOKS.operator).toMatchObject({ nextOwner: false, blocks: { "item-owner": false, "preshow-title": false } });
    expect(lookShowsOwners(BUILTIN_LOOKS.operator)).toBe(false);
  });

  it("reads looks saved before the new options existed as their built-in does", () => {
    const { nextOwner: _stage, ...oldStage } = duplicateLook(BUILTIN_LOOKS.stage, "look-old-stage", "Old stage");
    const { nextOwner: _operator, ...oldOperator } = duplicateLook(BUILTIN_LOOKS.operator, "look-old-op", "Old operator");
    const doc = readDisplayLooks(JSON.stringify({
      looks: [
        { ...oldStage, blocks: { clock: true, "item-title": true, progress: true, next: true } },
        { ...oldOperator, blocks: { clock: true, "item-title": true, next: true } },
      ],
      defaults: { operator: "operator", stage: "stage" },
    }));
    expect(doc.looks[0]).toMatchObject({ nextOwner: true, blocks: { "item-owner": true, "preshow-title": true, next: true } });
    expect(doc.looks[1]).toMatchObject({ nextOwner: false, blocks: { "item-owner": false, "preshow-title": false } });
  });

  it("lets a look turn owners and the show title off or on, and says so", () => {
    const quiet = normalizeLook({ ...duplicateLook(BUILTIN_LOOKS.stage, "look-quiet", "Quiet"), nextOwner: false, blocks: { ...BUILTIN_LOOKS.stage.blocks, "item-owner": false, "preshow-title": false } });
    expect(lookShowsOwners(quiet)).toBe(false);
    expect(describeLook(quiet)).toBe("Stage, without owner, show title before the show and owner on Next");
    const host = normalizeLook({ ...duplicateLook(BUILTIN_LOOKS.operator, "look-host", "Host"), nextOwner: true, blocks: { ...BUILTIN_LOOKS.operator.blocks, "item-owner": true } });
    expect(describeLook(host)).toBe("Operator, plus owner and owner on Next");
    // Next turned off: its owner option no longer names anyone.
    expect(lookShowsOwners(normalizeLook({ ...host, blocks: { ...host.blocks, "item-owner": false, next: false } }))).toBe(false);
    const roundTrip = readDisplayLooks(serializeDisplayLooks({ looks: [quiet, host], defaults: { operator: "operator", stage: "stage" } }));
    expect(roundTrip.looks).toEqual([quiet, host]);
  });

  it("keep today's Next, clock and timer: one item, seconds, the org's format, standard size, no show end", () => {
    for (const look of [BUILTIN_LOOKS.operator, BUILTIN_LOOKS.stage]) {
      expect(look).toMatchObject({ nextCount: 1, clockSeconds: true, clockFormat: "org", timerSize: "standard" });
      expect(look.blocks["show-end"]).toBe(false);
    }
  });

  it("reads looks saved before the Next, clock and timer options existed as today's screens", () => {
    const { nextCount: _a, clockSeconds: _b, clockFormat: _c, timerSize: _d, ...old } = duplicateLook(BUILTIN_LOOKS.operator, "look-older", "Older");
    const doc = readDisplayLooks(JSON.stringify({ looks: [old], defaults: { operator: "operator", stage: "stage" } }));
    expect(doc.looks[0]).toMatchObject({ nextCount: 1, clockSeconds: true, clockFormat: "org", timerSize: "standard", blocks: { "show-end": false } });
  });

  it("lets a look list up to three items, set the clock and use a large timer, and says so", () => {
    const far = normalizeLook({
      ...duplicateLook(BUILTIN_LOOKS.stage, "look-far", "Back wall"),
      nextCount: 3, clockSeconds: false, clockFormat: "24hr", timerSize: "large",
      blocks: { ...BUILTIN_LOOKS.stage.blocks, "show-end": true },
    });
    expect(describeLook(far)).toBe("Stage, plus show end, 3 items on Next, clock without seconds, 24-hour clock and large timer");
    expect(readDisplayLooks(serializeDisplayLooks({ looks: [far], defaults: { operator: "operator", stage: "stage" } })).looks[0]).toEqual(far);
    expect(() => serializeDisplayLooks({ looks: [{ ...far, nextCount: 4 as 3 }], defaults: { operator: "operator", stage: "stage" } })).toThrow();
  });

  it("cannot be changed: duplicate to change", () => {
    expect(() => upsertLook(EMPTY_LOOKS_DOC, { ...BUILTIN_LOOKS.operator, name: "Mine" })).toThrow("Duplicate");
    expect(duplicateLook(BUILTIN_LOOKS.operator, "look-copy").builtIn).toBeUndefined();
  });
});

describe("choosing the look a screen draws", () => {
  it("uses the link's look when it is for this mode, otherwise the org default for the mode", () => {
    expect(resolveLook(doc, "operator", null).id).toBe("look-foh");
    expect(resolveLook(doc, "operator", "operator").id).toBe("operator");
    expect(resolveLook(doc, "stage", "look-stagetc").id).toBe("look-stagetc");
    // A stage screen can never draw an operator look, even if a link names one.
    expect(resolveLook(doc, "stage", "look-foh").id).toBe("stage");
    expect(resolveLook(doc, "operator", "look-gone").id).toBe("look-foh");
  });

  it("falls back to the built-ins when the stored setting is unreadable or names a look of the wrong mode", () => {
    expect(readDisplayLooks("not json")).toEqual(EMPTY_LOOKS_DOC);
    expect(readDisplayLooks(JSON.stringify({ looks: [], defaults: { operator: "look-x", stage: "stage" } }))).toEqual(EMPTY_LOOKS_DOC);
    expect(defaultLook(EMPTY_LOOKS_DOC, "stage").id).toBe("stage");
  });

  it("delivers chat only for operator looks with the blocks on", () => {
    expect(lookChatKinds(BUILTIN_LOOKS.operator)).toEqual(["alert", "cue"]);
    expect(lookChatKinds(BUILTIN_LOOKS.stage)).toEqual([]);
    const noCues = normalizeLook({ ...foh, blocks: { ...foh.blocks, "chat-cues": false } });
    expect(lookChatKinds(noCues)).toEqual(["alert"]);
  });
});

describe("saving looks", () => {
  it("forces operator-only blocks off on a stage look", () => {
    const forced = normalizeLook({ ...stageTc, blocks: { ...stageTc.blocks, "chat-alerts": true, "late-by": true, elapsed: true, "status-badge": true } });
    expect([forced.blocks["chat-alerts"], forced.blocks["late-by"], forced.blocks.elapsed, forced.blocks["status-badge"]]).toEqual([false, false, false, false]);
  });

  it("round-trips through the stored setting and lists built-ins first", () => {
    const stored = readDisplayLooks(serializeDisplayLooks(doc));
    expect(stored).toEqual(doc);
    expect(looksFor(stored, "operator").map((look) => look.id)).toEqual(["operator", "look-foh"]);
    expect(looksFor(stored, "stage").map((look) => look.id)).toEqual(["stage", "look-stagetc"]);
  });

  it("moves the default back to the built-in when the default look is deleted", () => {
    const next = deleteLook(doc, "look-foh");
    expect(next.looks.map((look) => look.id)).toEqual(["look-stagetc"]);
    expect(next.defaults).toEqual({ operator: "operator", stage: "stage" });
  });

  it("refuses a default of the wrong audience and duplicate ids", () => {
    expect(() => serializeDisplayLooks({ ...doc, defaults: { operator: "look-stagetc", stage: "stage" } })).toThrow();
    expect(() => serializeDisplayLooks({ ...doc, looks: [foh, foh] })).toThrow();
  });

  it("keeps every reorderable block once in the header and footer orders", () => {
    const look = normalizeLook({ ...foh, headerOrder: ["clock", "clock"], footerOrder: ["elapsed"] });
    expect(look.headerOrder).toEqual(["clock", "status-badge", "timecode"]);
    expect(look.footerOrder).toEqual(["elapsed", "next"]);
  });
});
