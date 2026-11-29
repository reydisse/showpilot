import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { displayLinkUrl, useDisplayLinkMenu } from "./DisplayLinkMenuItems";

const api = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@/lib/display-access", () => ({ createDisplayLink: api.create }));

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
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

async function choose(name: RegExp) {
  render(<Harness />);
  fireEvent.pointerDown(screen.getByText("Rundown actions"), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(screen.getByRole("menuitem", { name }));
  await act(async () => {});
}

it("adds view=stage only to the stage link", () => {
  expect(displayLinkUrl("/timer/venue?displayPass=x", "operator", "https://app.test")).toBe("https://app.test/timer/venue?displayPass=x");
  expect(displayLinkUrl("/timer/venue?displayPass=x", "stage", "https://app.test")).toBe("https://app.test/timer/venue?displayPass=x&view=stage");
});

it("copies the stage link and confirms who it is for and when it expires", async () => {
  await choose(/Copy stage link/);
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining("&view=stage"));
  expect(screen.getByRole("status").textContent).toContain("Stage link copied");
  expect(screen.getByRole("status").textContent).toContain("For stage and confidence screens · works until");
});

it("names a link that could not be created and retries it", async () => {
  api.create.mockRejectedValueOnce(new Error("offline"));
  await choose(/Copy operator link/);
  expect(screen.getByRole("alert").textContent).toContain("Couldn't create the operator link");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await act(async () => {});
  expect(screen.getByRole("status").textContent).toContain("Operator link copied");
});

it("shows the created link selected when the browser blocks the copy", async () => {
  writeText.mockRejectedValueOnce(new Error("denied"));
  await choose(/Copy stage link/);
  expect(screen.getByRole("alert").textContent).toContain("Couldn't copy automatically");
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Stage link" }).value).toContain("&view=stage");
});
