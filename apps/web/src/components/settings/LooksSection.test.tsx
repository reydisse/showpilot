import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUILTIN_LOOKS, duplicateLook, readDisplayLooks, serializeDisplayLooks } from "@/lib/display-looks";

vi.mock("@/components/settings/LookPreview", () => ({ LookPreview: ({ look }: { look: { name: string } }) => <span>preview {look.name}</span> }));
import { LooksSection } from "./LooksSection";

afterEach(cleanup);

const host = duplicateLook(BUILTIN_LOOKS.stage, "look-host", "Host");
const raw = serializeDisplayLooks({ looks: [host], defaults: { operator: "operator", stage: "stage" } });

describe("Looks editor · Next, clock and timer options", () => {
  it("applies Next items, clock seconds and format, show end and a large timer to the look", async () => {
    const save = vi.fn(async (next: Parameters<typeof serializeDisplayLooks>[0]) => ({ ok: true as const, value: serializeDisplayLooks(next) }));
    render(<LooksSection raw={raw} canEdit userName="Rey" save={save} />);
    fireEvent.click(screen.getByRole("button", { name: /^preview Host/ }));

    fireEvent.click(screen.getByRole("radio", { name: "3" }));
    fireEvent.click(screen.getByLabelText("Show seconds"));
    fireEvent.click(screen.getByRole("radio", { name: "24-hour" }));
    fireEvent.click(screen.getByRole("switch", { name: "Show end" }));
    fireEvent.click(screen.getByRole("radio", { name: "Large" }));
    expect(screen.getByText(/Next shows 3 items\. Clock seconds turned off\. Clock format: 24-hour\. Timer size: Large/)).toBeTruthy();

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Apply to screens" })); });
    const saved = readDisplayLooks(serializeDisplayLooks(save.mock.calls[0][0])).looks[0];
    expect(saved).toMatchObject({ id: "look-host", nextCount: 3, clockSeconds: false, clockFormat: "24hr", timerSize: "large", blocks: { "show-end": true } });
  });

  it("hides Next and clock options while those blocks are off", () => {
    const quiet = { ...host, blocks: { ...host.blocks, next: false, clock: false } };
    render(<LooksSection raw={serializeDisplayLooks({ looks: [quiet], defaults: { operator: "operator", stage: "stage" } })} canEdit userName="Rey" save={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^preview Host/ }));
    expect(screen.queryByRole("radiogroup", { name: "Items on Next" })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Clock format" })).toBeNull();
    expect(screen.getByRole("radiogroup", { name: "Timer size" })).toBeTruthy();
  });
});
