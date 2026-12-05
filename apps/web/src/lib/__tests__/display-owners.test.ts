import { beforeEach, describe, expect, it, vi } from "vitest";
import { BUILTIN_LOOKS, duplicateLook, normalizeLook, serializeDisplayLooks } from "../display-looks";

const mocks = vi.hoisted(() => ({ access: vi.fn(), settings: vi.fn(), rundown: vi.fn(), org: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  let validate = (data: unknown) => data;
  const builder = { inputValidator: (validator: typeof validate) => { validate = validator; return builder; }, handler: (handler: (input: { data: unknown }) => unknown) => async (input: { data: unknown }) => handler({ data: validate(input.data) }) }; return builder;
} }));
vi.mock("@tanstack/react-start/server", () => ({ getRequest: () => new Request("https://app.example/_serverFn/fixture") }));
vi.mock("cloudflare:workers", () => ({ env: { KIOSK_SECRET: "fixture", DB: { prepare: () => ({ bind: () => ({ first: mocks.org }) }) } } }));
vi.mock("../display-access.server", () => ({ requireDisplayAccess: mocks.access }));
vi.mock("../settings-read.server", () => ({ readRoutedSettingRows: mocks.settings }));
vi.mock("../rundown", () => ({ getRundownStateForOrg: mocks.rundown }));
import { displayOwners, getDisplayItemOwnersBySlug } from "../display-owners";

// The built-in Stage look names owners (Rey, Dec 5); "Quiet" is a stage look that does not.
const quietStage = normalizeLook({ ...duplicateLook(BUILTIN_LOOKS.stage, "look-quiet", "Quiet"), nextOwner: false, blocks: { ...BUILTIN_LOOKS.stage.blocks, "item-owner": false } });
const operatorOwners = normalizeLook({ ...duplicateLook(BUILTIN_LOOKS.operator, "look-op-owners", "Op owners"), blocks: { ...BUILTIN_LOOKS.operator.blocks, "item-owner": true } });
const looks = (defaults = { operator: "operator", stage: "stage" }) =>
  [{ value: serializeDisplayLooks({ looks: [quietStage, operatorOwners], defaults }) }];
const request = (mode: "operator" | "stage", look: string | null) =>
  getDisplayItemOwnersBySlug({ data: { orgSlug: "venue", serviceDate: "2026-12-06", mode, look } });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.org.mockResolvedValue({ id: "org-1" });
  mocks.access.mockResolvedValue({ kind: "member" });
  mocks.settings.mockResolvedValue(looks());
  mocks.rundown.mockResolvedValue({
    items: [
      { id: "a", title: "Welcome", assignee: "  Pastor Mike ", notes: "Private operator note", cue: "Private cue" },
      { id: "b", title: "Band", assignee: "" },
    ],
    timer: {},
  });
});

describe("display item owners", () => {
  it("returns names only, and only for items that have an owner", async () => {
    const owners = await request("stage", null);
    expect(owners).toEqual({ a: "Pastor Mike" });
    expect(JSON.stringify(owners)).not.toContain("Private");
  });

  it("returns nothing, and never reads the rundown, when the look does not show owners", async () => {
    expect(await request("stage", quietStage.id)).toEqual({});
    expect(await request("operator", null)).toEqual({});
    expect(mocks.rundown).not.toHaveBeenCalled();
  });

  it("follows the org default when the link has no look", async () => {
    mocks.settings.mockResolvedValue(looks({ operator: operatorOwners.id, stage: quietStage.id }));
    expect(await request("stage", null)).toEqual({});
    expect(await request("operator", null)).toEqual({ a: "Pastor Mike" });
  });

  it("treats a kiosk token as a stage screen: an operator look cannot change what it gets", async () => {
    mocks.access.mockResolvedValue({ kind: "kiosk" });
    mocks.settings.mockResolvedValue(looks({ operator: "operator", stage: quietStage.id }));
    expect(await request("operator", operatorOwners.id)).toEqual({});
    expect(mocks.rundown).not.toHaveBeenCalled();
    mocks.settings.mockResolvedValue(looks());
    expect(await request("operator", null)).toEqual({ a: "Pastor Mike" });
  });

  it("needs a display pass before reading anything", async () => {
    mocks.access.mockRejectedValue(new Error("A valid display pass is required."));
    await expect(request("stage", null)).rejects.toThrow("display pass");
    expect(mocks.settings).not.toHaveBeenCalled();
    expect(mocks.rundown).not.toHaveBeenCalled();
  });

  it("caps long names", () => {
    expect(displayOwners([{ id: "x", assignee: "n".repeat(200) }]).x).toHaveLength(80);
    expect(displayOwners([{ id: "y", assignee: null }])).toEqual({});
  });
});
