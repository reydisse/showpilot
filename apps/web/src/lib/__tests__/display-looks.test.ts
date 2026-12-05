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
  it("equal today's screens: operator shows everything but timecode; stage never shows operator-only blocks", () => {
    expect(Object.entries(BUILTIN_LOOKS.operator.blocks).filter(([, on]) => !on).map(([id]) => id)).toEqual(["timecode", "item-owner", "hard-stop", "preshow-title"]);
    expect(Object.entries(BUILTIN_LOOKS.stage.blocks).filter(([, on]) => on).map(([id]) => id)).toEqual(["clock", "item-title", "progress", "next"]);
    expect(describeLook(BUILTIN_LOOKS.stage)).toBe("Clock · timer · Next · stage and priority messages");
    expect(describeLook(foh)).toBe("Operator, plus timecode");
    expect(describeLook(normalizeLook({ ...foh, blocks: { ...foh.blocks, "chat-cues": false, elapsed: false } }))).toBe("Operator, plus timecode, without cues and elapsed");
  });

  it("start with the options added later turned off, so no screen changes until an admin opts in", () => {
    for (const look of [BUILTIN_LOOKS.operator, BUILTIN_LOOKS.stage]) {
      expect(look.blocks["item-owner"]).toBe(false);
      expect(look.blocks["hard-stop"]).toBe(false);
      expect(look.blocks["preshow-title"]).toBe(false);
      expect(look.nextOwner).toBe(false);
      expect(lookShowsOwners(look)).toBe(false);
    }
  });

  it("reads looks saved before the new options existed as off", () => {
    const { nextOwner: _nextOwner, ...old } = duplicateLook(BUILTIN_LOOKS.stage, "look-old", "Old stage");
    const doc = readDisplayLooks(JSON.stringify({ looks: [{ ...old, blocks: { clock: true, "item-title": true, progress: true, next: true } }], defaults: { operator: "operator", stage: "stage" } }));
    expect(doc.looks[0]).toMatchObject({ nextOwner: false, blocks: { "item-owner": false, "hard-stop": false, "preshow-title": false, next: true } });
  });

  it("lets a stage look name owners, show the hard stop and the show title, and says so", () => {
    const look = normalizeLook({ ...duplicateLook(BUILTIN_LOOKS.stage, "look-host", "Host"), nextOwner: true, blocks: { ...BUILTIN_LOOKS.stage.blocks, "item-owner": true, "hard-stop": true, "preshow-title": true } });
    expect(look.blocks).toMatchObject({ "item-owner": true, "hard-stop": true, "preshow-title": true });
    expect(lookShowsOwners(look)).toBe(true);
    expect(describeLook(look)).toBe("Stage, plus owner, hard stop, show title before the show and owner on Next");
    // Next turned off: its owner option no longer names anyone.
    expect(lookShowsOwners(normalizeLook({ ...look, blocks: { ...look.blocks, "item-owner": false, next: false } }))).toBe(false);
    const roundTrip = readDisplayLooks(serializeDisplayLooks({ looks: [look], defaults: { operator: "operator", stage: "stage" } }));
    expect(roundTrip.looks[0]).toEqual(look);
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
