import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { displayLinkUrl, useDisplayLinkMenu } from "./DisplayLinkMenuItems";

import { BUILTIN_LOOKS, EMPTY_LOOKS_DOC, duplicateLook } from "@/lib/display-looks";

const api = vi.hoisted(() => ({ create: vi.fn(), settings: vi.fn() }));
vi.mock("@/lib/display-access", () => ({ createDisplayLink: api.create }));
vi.mock("@/lib/settings", () => ({ getDisplaySettingsBySlug: api.settings }));

function Harness() {
  const links = useDisplayLinkMenu("venue");
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger>Rundown actions</DropdownMenuTrigger>
        <DropdownMenuContent>{links.items}</DropdownMenuContent>
      </DropdownMenu>
      {links.toast}
    </>
  );
}
const writeText = vi.fn();
beforeEach(() => {
  api.create.mockResolvedValue({ path: "/timer/venue?displayPass=pass-token", expiresAt: Date.parse("2026-11-29T22:42:00Z") });
  writeText.mockResolvedValue(undefined);
  api.settings.mockResolvedValue({ looks: EMPTY_LOOKS_DOC });
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

async function choose(name: RegExp) {
  render(<Harness />);
  fireEvent.pointerDown(screen.getByText("Rundown actions"), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(screen.getByRole("menuitem", { name }));
  await act(async () => {});
  await waitFor(() => expect(screen.queryByRole("status") ?? screen.queryByRole("alert") ?? screen.queryByRole("dialog")).toBeTruthy());
}

it("adds view=stage only to the stage link", () => {
  expect(displayLinkUrl("/timer/venue?displayPass=x", "operator", "https://app.test")).toBe("https://app.test/timer/venue?displayPass=x");
  expect(displayLinkUrl("/timer/venue?displayPass=x", "stage", "https://app.test")).toBe("https://app.test/timer/venue?displayPass=x&view=stage");
  expect(displayLinkUrl("/timer/venue?displayPass=x", "stage", "https://app.test", "look-tc")).toBe("https://app.test/timer/venue?displayPass=x&view=stage&look=look-tc");
});

it("copies the stage link and confirms who it is for and when it expires", async () => {
  await choose(/Copy stage link/);
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining("&view=stage"));
  expect(screen.getByRole("status").textContent).toContain("Stage link copied");
  // Only the built-in look: no picker, and the toast names the default.
  expect(screen.getByRole("status").textContent).toContain("Stage (default) · works until");
  expect(writeText).toHaveBeenCalledWith(expect.not.stringContaining("look="));
});

it("names a link that could not be created and retries it", async () => {
  api.create.mockRejectedValueOnce(new Error("offline"));
  await choose(/Copy operator link/);
  expect(screen.getByRole("alert").textContent).toContain("Couldn't create the operator link");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await act(async () => {});
  await waitFor(() => expect(screen.queryByRole("status")).toBeTruthy());
  expect(screen.getByRole("status").textContent).toContain("Operator link copied");
});

it("shows the created link selected when the browser blocks the copy", async () => {
  writeText.mockRejectedValueOnce(new Error("denied"));
  await choose(/Copy stage link/);
  expect(screen.getByRole("alert").textContent).toContain("Couldn't copy automatically");
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Stage link" }).value).toContain("&view=stage");
});

it("opens the look picker with the default preselected when the org has more than one look for the mode", async () => {
  const foh = duplicateLook(BUILTIN_LOOKS.operator, "look-foh", "FOH booth");
  api.settings.mockResolvedValue({ looks: { looks: [foh], defaults: { operator: "operator", stage: "stage" } } });
  await choose(/Copy operator link/);
  const dialog = screen.getByRole("dialog");
  expect(dialog.textContent).toContain("Copy operator link");
  const select = screen.getByRole("combobox", { name: "Look" }) as unknown as HTMLSelectElement;
  expect(select.value).toBe("operator");
  // Only operator looks are offered.
  expect([...select.options].map((option) => option.value)).toEqual(["operator", "look-foh"]);
  fireEvent.change(select, { target: { value: "look-foh" } });
  fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
  await waitFor(() => expect(screen.queryByRole("status")).toBeTruthy());
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining("look=look-foh"));
  expect(screen.getByRole("status").textContent).toContain("FOH booth · works until");
});
