import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUILTIN_LOOKS, duplicateLook } from "@/lib/display-looks";

const api = vi.hoisted(() => ({
  desktop: vi.fn(), outputs: vi.fn(), statuses: vi.fn(), start: vi.fn(), stop: vi.fn(), identify: vi.fn(), settings: vi.fn(),
}));
vi.mock("@/lib/desktop-runtime", () => ({ isDesktopRuntime: api.desktop }));
vi.mock("@/lib/display-looks-read", () => ({ getDisplayLooksBySlug: api.settings }));
vi.mock("@/lib/confidence-output", async (original) => ({
  ...(await original<typeof import("@/lib/confidence-output")>()),
  getConfidenceOutputs: api.outputs, identifyConfidenceMonitor: api.identify,
}));
vi.mock("@/lib/screen-outputs", async (original) => ({
  ...(await original<typeof import("@/lib/screen-outputs")>()),
  getScreenOutputStatuses: api.statuses, startScreenOutput: api.start, stopScreenOutput: api.stop,
}));
vi.mock("@/components/settings/LookPreview", () => ({ LookPreview: ({ look }: { look: { name: string } }) => <span>preview {look.name}</span> }));
import { ScreensSection, screenStatusView } from "./ScreensSection";

const mode = { id: 7, name: "1080p59.94", width: 1920, height: 1080, frameDuration: 1001, timeScale: 60000 };
const inventory = {
  monitors: [{ id: "Display 2:1920:0", name: "Display 2", width: 1920, height: 1080 }],
  decklink: { devices: [{ id: "1:0", name: "DeckLink Duo 2 · SDI 1", modes: [mode] }], error: null },
  active: null, outputs: [], multiOutput: true,
};
const foh = duplicateLook(BUILTIN_LOOKS.operator, "look-foh", "FOH operator");

beforeEach(() => {
  localStorage.clear();
  api.desktop.mockReturnValue(true);
  api.outputs.mockResolvedValue(inventory);
  api.statuses.mockResolvedValue({});
  api.start.mockResolvedValue(undefined);
  api.stop.mockResolvedValue(undefined);
  api.settings.mockResolvedValue({ looks: [foh], defaults: { operator: "operator", stage: "stage" } });
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("status words (handoff: Screens status mapping)", () => {
  it("maps the desktop's own states and messages to a badge and row message", () => {
    expect(screenStatusView(undefined)).toMatchObject({ badge: "Off" });
    expect(screenStatusView({ state: "stopped", message: "Output disabled" }).message).toBeUndefined();
    expect(screenStatusView({ state: "starting", message: "Preparing video output…" })).toMatchObject({ badge: "Starting…", message: "Preparing video output…" });
    expect(screenStatusView({ state: "running", message: "Output enabled" })).toMatchObject({ badge: "On", tone: "ok" });
    expect(screenStatusView({ state: "stopped", message: "The assigned display was disconnected." }))
      .toMatchObject({ badge: "Disconnected", tone: "danger", message: "The assigned display was disconnected. Reconnect it, then turn the output on again." });
    expect(screenStatusView({ state: "stopped", message: "The output window was closed." })).toMatchObject({ badge: "Window closed" });
    expect(screenStatusView({ state: "error", message: "DeckLink playback stopped. Check the channel." })).toMatchObject({ badge: "Stopped", tone: "danger", retry: true });
    expect(screenStatusView({ state: "error", message: "DeckLink confidence output requires macOS 14 or later." })).toMatchObject({ retry: false });
    expect(screenStatusView({ state: "running", message: "Output enabled", droppedFrames: 12 }).dropped)
      .toBe("12 late or dropped frames. Check output performance before using this format live.");
  });
});

describe("Settings › Screens", () => {
  it("explains that screens are set up in ShowPilot Desktop when opened in a browser", async () => {
    api.desktop.mockReturnValue(false);
    render(<ScreensSection slug="venue" canEdit />);
    expect(await screen.findByText("Screens are set up in ShowPilot Desktop")).toBeTruthy();
    expect(api.outputs).not.toHaveBeenCalled();
  });

  it("asks for a Desktop update when the engine runs one output at a time", async () => {
    api.outputs.mockResolvedValue({ ...inventory, multiOutput: undefined, outputs: undefined });
    render(<ScreensSection slug="venue" canEdit />);
    expect(await screen.findByText("Update ShowPilot Desktop to run several screens")).toBeTruthy();
  });

  it("lists every display and DeckLink channel and starts one with its look", async () => {
    render(<ScreensSection slug="venue" canEdit />);
    expect(await screen.findByText("Display 2")).toBeTruthy();
    expect(screen.getByText("DeckLink Duo 2 · SDI 1")).toBeTruthy();
    expect(screen.getByText("DeckLink · 1080p59.94 · 1920 × 1080")).toBeTruthy();
    // Any output can show any look: the operator look goes to the DeckLink channel.
    const looks = await screen.findAllByLabelText(/Look for/);
    await waitFor(() => expect([...(looks[1] as unknown as HTMLSelectElement).options].map((option) => option.value)).toContain("look-foh"));
    fireEvent.change(looks[1], { target: { value: "look-foh" } });
    fireEvent.click(screen.getByRole("switch", { name: "DeckLink Duo 2 · SDI 1 output" }));
    await act(async () => {});
    expect(api.start).toHaveBeenCalledWith("venue", { kind: "decklink", id: "1:0", mode: 7 }, "look-foh");
    expect(JSON.parse(localStorage.getItem("showpilot:screens:venue") ?? "{}")).toEqual({ "decklink:1:0": { look: "look-foh" } });
  });

  it("restarts only that output when its look changes while it is on", async () => {
    api.statuses.mockResolvedValue({ "monitor:Display 2:1920:0": { state: "running", message: "Display output enabled" } });
    render(<ScreensSection slug="venue" canEdit />);
    const looks = await screen.findAllByLabelText(/Look for/);
    await waitFor(() => expect(screen.getAllByText("On").length).toBeGreaterThan(0));
    fireEvent.change(looks[0], { target: { value: "look-foh" } });
    await act(async () => {});
    expect(api.start).toHaveBeenCalledWith("venue", { kind: "monitor", id: "Display 2:1920:0" }, "look-foh");
    expect(api.stop).not.toHaveBeenCalled();
  });

  it("shows values as text for roles without Device access", async () => {
    render(<ScreensSection slug="venue" canEdit={false} />);
    expect(await screen.findByText(/View only. Changing screens needs Device access/)).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
  });
});
