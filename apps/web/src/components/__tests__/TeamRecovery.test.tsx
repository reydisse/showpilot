import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TeamWorkspace } from "@/routes/$slug/team";

// Workspace members (roles, removal, invitations) moved to Settings › Team & Roles;
// see SettingsTeamInvitations.test.tsx.
const api = vi.hoisted(() => ({
  reports: vi.fn(),
  access: vi.fn(),
  crew: vi.fn(),
  close: vi.fn(),
}));
vi.mock("@/lib/content-moderation", () => ({
  getContentReports: api.reports,
  closeContentReport: api.close,
}));
vi.mock("@/lib/access-grants", () => ({
  getAccessManagementSnapshot: api.access,
}));
vi.mock("@/lib/data", () => ({ getCrewMembers: api.crew }));
vi.mock("@/components/admin/AccessManagementTab", () => ({
  AccessManagementTab: () => <p>Access editor</p>,
}));
vi.mock("@/components/admin/MemberTable", () => ({
  MemberTable: () => <p>Crew editor</p>,
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  useBlocker: () => ({ status: "idle" }),
}));

const report = {
  id: "report-id",
  reporterName: "Casey Crew",
  targetType: "chat-message" as const,
  targetId: "message-id",
  targetAuthorName: "Alex",
  reason: "other",
  details: "Please review this message.",
  status: "open" as const,
  createdAt: new Date().toISOString(),
};
const initial = {
  orgId: "org-id",
  canManageMembers: true,
  canViewCrew: true,
  contentReports: [report],
  crewMembers: [],
  accessManagement: {
    notices: [],
    currentUserId: "actor",
    authority: {
      canManage: false,
      kind: "none" as const,
      today: "2026-11-07",
      weekStart: "2026-11-02",
      weekEndExclusive: "2026-11-09",
    },
    members: [],
    grants: [],
  },
} satisfies React.ComponentProps<typeof TeamWorkspace>["initial"];
beforeEach(() => {
  api.reports.mockResolvedValue(initial.contentReports);
  api.access.mockResolvedValue(initial.accessManagement);
  api.crew.mockResolvedValue([]);
  api.close.mockResolvedValue({ ok: true });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.useRealTimers();
});
async function open() {
  render(<TeamWorkspace initial={initial} />);
  await act(async () => {});
}

it("no longer offers a Workspace members tab", async () => {
  await open();
  expect(screen.queryByRole("tab", { name: /Workspace members/ })).toBeNull();
  expect(screen.getByRole("tab", { name: /Crew roster/ }).getAttribute("aria-selected")).toBe("true");
});

it("confirms moderation and retains its decision for Retry", async () => {
  api.close.mockRejectedValueOnce(new Error("Decision not confirmed"));
  await open();
  fireEvent.click(screen.getByRole("tab", { name: /Content reports/ }));
  fireEvent.click(screen.getByRole("button", { name: "Mark resolved" }));
  expect(api.close).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog").textContent).toContain("Casey Crew");
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Resolve report",
    }),
  );
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Retry change" }));
  await act(async () => {});
  expect(api.close.mock.calls[0][0].data).toMatchObject({
    reportId: "report-id",
    status: "resolved",
    requestId: expect.any(String),
  });
  expect(api.close.mock.calls[1][0].data).toEqual(
    api.close.mock.calls[0][0].data,
  );
});

it("bounds a hanging write and retains a failed team read without showing an empty team", async () => {
  vi.useFakeTimers();
  await open();
  fireEvent.click(screen.getByRole("tab", { name: /Content reports/ }));
  api.close.mockImplementationOnce(() => new Promise(() => {}));
  fireEvent.click(screen.getByRole("button", { name: "Mark resolved" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Resolve report" }));
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(screen.getByRole("button", { name: "Retry change" })).toBeTruthy();
  expect(screen.getByText("Please review this message.")).toBeTruthy();
  api.reports.mockImplementationOnce(() => new Promise(() => {}));
  fireEvent.click(screen.getByRole("button", { name: "Retry change" }));
  await act(() => vi.advanceTimersByTimeAsync(8_000));
  expect(screen.getByRole("button", { name: "Retry team" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Retry refresh" })).toBeTruthy();
  expect(screen.getByText("Please review this message.")).toBeTruthy();
  expect(screen.queryByText(/Refreshing team/)).toBeNull();
});

it("supports arrow, Home and End navigation with one focusable selected tab", async () => {
  await open();
  const crew = screen.getByRole("tab", { name: /Crew roster/ }),
    reports = screen.getByRole("tab", { name: /Content reports/ });
  crew.focus();
  fireEvent.keyDown(crew, { key: "ArrowRight" });
  expect(document.activeElement).toBe(reports);
  expect(reports.getAttribute("aria-selected")).toBe("true");
  expect(crew.tabIndex).toBe(-1);
  expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(reports.id);
  fireEvent.keyDown(reports, { key: "Home" });
  expect(document.activeElement).toBe(crew);
  fireEvent.keyDown(crew, { key: "End" });
  expect(document.activeElement).toBe(reports);
  fireEvent.keyDown(reports, { key: "ArrowRight" });
  expect(document.activeElement).toBe(crew);
});
