import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SettingsTeamInvitations } from "@/components/admin/SettingsTeamInvitations";
import type { TeamInvitation } from "@/lib/team-invitation-contract";

// Moved from the Team page when Workspace members moved to Settings › Team & Roles.
const api = vi.hoisted(() => ({
  invitations: vi.fn(),
  cancel: vi.fn(),
  invite: vi.fn(),
  retryEmail: vi.fn(),
}));
vi.mock("@/lib/session", () => ({
  getOrgInvitations: api.invitations,
  cancelInvitation: api.cancel,
  inviteMember: api.invite,
  retryTeamInvitationDelivery: api.retryEmail,
}));

const invitation: TeamInvitation = {
  id: "invitation-id",
  organizationId: "org-id",
  inviterId: "actor",
  email: "invited@example.test",
  role: "member",
  status: "pending",
  delivery: { id: null, state: "unknown", retryable: false, updatedAt: null },
  createdAt: new Date(),
  expiresAt: new Date(Date.now() + 3600_000),
} as TeamInvitation;

beforeEach(() => {
  api.invitations.mockResolvedValue([invitation]);
  api.cancel.mockResolvedValue({});
  api.invite.mockResolvedValue(invitation);
  api.retryEmail.mockResolvedValue(invitation);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Invite people</button>
      <SettingsTeamInvitations orgId="org-id" onDirtyChange={() => {}} drawerOpen={open} onDrawerOpenChange={setOpen} />
    </>
  );
}
async function open() {
  render(<Harness />);
  await act(async () => {});
}
function menuAction(name: string) {
  fireEvent.pointerDown(screen.getByRole("button", { name: `Actions for invitation to ${invitation.email}` }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

it("requires invitation cancellation confirmation and recovers a failed cancellation", async () => {
  api.cancel.mockRejectedValueOnce(new Error("Cancellation not confirmed"));
  await open();
  menuAction(`Cancel invitation for ${invitation.email}`);
  expect(api.cancel).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Keep invitation" }));
  expect(api.cancel).not.toHaveBeenCalled();
  menuAction(`Cancel invitation for ${invitation.email}`);
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel invitation" }));
  await act(async () => {});
  expect(screen.getByRole("alert", { name: "Team change" }).textContent).toContain("This change needs attention.");
  fireEvent.click(screen.getByRole("button", { name: "Retry change" }));
  await act(async () => {});
  expect(api.cancel.mock.calls[1][0].data).toEqual(api.cancel.mock.calls[0][0].data);
});

it("retains an invitation draft across closing the drawer and retries the exact creation", async () => {
  api.invite.mockRejectedValueOnce(new Error("Creation reply lost"));
  await open();
  fireEvent.click(screen.getByRole("button", { name: "Invite people" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Member email" }), { target: { value: "new@example.test" } });
  fireEvent.click(screen.getByRole("button", { name: "Close invitation form" }));
  fireEvent.click(screen.getByRole("button", { name: "Invite people" }));
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Member email" }).value).toBe("new@example.test");
  fireEvent.click(screen.getByRole("button", { name: "Create invitation" }));
  await act(async () => {});
  const original = api.invite.mock.calls[0][0].data;
  expect(original).toMatchObject({ email: "new@example.test", requestId: expect.any(String) });
  // Retry is inside the open drawer, not hidden behind it.
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Retry change" }));
  await act(async () => {});
  expect(api.invite.mock.calls[1][0].data).toEqual(original);
  fireEvent.click(screen.getByRole("button", { name: "Close invitation form" }));
  expect(screen.queryByRole("alert", { name: "Team change" })).toBeNull();
});

it("keeps failed email separate from invitation creation and retries its exact delivery", async () => {
  const failed = { ...invitation, delivery: { id: "00000000-0000-4000-8000-000000000001", state: "failed", retryable: true, updatedAt: Date.now() } } as TeamInvitation;
  api.invitations.mockResolvedValue([failed]);
  await open();
  const row = screen.getByRole("article", { name: `Invitation for ${invitation.email}` });
  expect(row.textContent).toContain("invitation email could not be sent");
  menuAction("Retry email");
  await act(async () => {});
  expect(api.retryEmail.mock.calls[0][0].data).toEqual({ orgId: "org-id", invitationId: invitation.id, deliveryId: failed.delivery.id });
  expect(api.invite).not.toHaveBeenCalled();
});

it("requires confirmation before sending another email", async () => {
  await open();
  menuAction("Send again");
  await act(async () => {});
  expect(api.invite).not.toHaveBeenCalled();
  const dialog = screen.getByRole("dialog");
  expect(dialog.textContent).toContain("may already have received");
  fireEvent.click(within(dialog).getByRole("button", { name: "Send again" }));
  await act(async () => {});
  expect(api.invite.mock.calls[0][0].data).toMatchObject({ orgId: "org-id", email: invitation.email, resend: { invitationId: invitation.id, previousDeliveryId: null }, requestId: expect.any(String) });
});

it("does not report copied until the clipboard confirms and offers retry on failure", async () => {
  const copy = vi.fn().mockRejectedValueOnce(new Error("Denied")).mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: copy } });
  await open();
  const control = screen.getByRole("button", { name: `Copy invitation link for ${invitation.email}` });
  fireEvent.click(control);
  await act(async () => {});
  expect(control.textContent).toBe("Retry copy");
  expect(screen.getByRole("alert").textContent).toContain("Could not copy");
  fireEvent.click(control);
  await act(async () => {});
  expect(control.textContent).toBe("Copied");
  expect(copy.mock.calls[0][0]).toContain(`/invite/${invitation.id}`);
});
