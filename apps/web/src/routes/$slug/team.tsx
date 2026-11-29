import { QuietActivity } from "@/components/ui/QuietActivity";
import { TeamInvitations, type InvitationChange } from "@/components/admin/TeamInvitations";
import { Link, createFileRoute, useBlocker } from "@tanstack/react-router";
import { RouteError } from "@/components/ui/RouteRecovery";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { ReadFailureNotice } from "@/components/layout/ReadFailureNotice";
import { ConfirmedWriteNotice } from "@/components/layout/ConfirmedWriteNotice";
import { useOperatorRead } from "@/hooks/useOperatorRead";
import { useConfirmedWrite } from "@/hooks/useConfirmedWrite";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  Users,
  Shield,
  Trash2,
  KeyRound,
  Flag,
  Crown,
  ExternalLink,
  MoreHorizontal,
} from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { tmEyebrow, tmSecondary } from "@/components/dashboard/tm-a";
import { getCrewMembers } from "@/lib/data";
import {
  getOrgMembers,
  getOrgInvitations,
  updateMemberRole,
  removeMember,
  cancelInvitation,
} from "@/lib/session";
import { ROLE_META, ASSIGNABLE_ROLES } from "@/lib/permissions";
import { hasEffectivePermission, hasPermission } from "@/lib/app-permissions";
import { getAccessManagementSnapshot } from "@/lib/access-grants";
import { MemberTable } from "@/components/admin/MemberTable";
import { AccessManagementTab } from "@/components/admin/AccessManagementTab";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  closeContentReport,
  getContentReports,
  type ContentReportItem,
} from "@/lib/content-moderation";

async function loadTeam(
  orgId: string,
  canManageMembers: boolean,
  canViewCrew: boolean,
  signal: AbortSignal,
  access?: Awaited<ReturnType<typeof getAccessManagementSnapshot>>,
) {
  const [
    orgMembers,
    invitations,
    crewMembers,
    contentReports,
    accessManagement,
  ] = await Promise.all([
    canManageMembers
      ? getOrgMembers({ data: { orgId }, signal })
      : Promise.resolve([]),
    canManageMembers
      ? getOrgInvitations({ data: { orgId }, signal })
      : Promise.resolve([]),
    canViewCrew
      ? getCrewMembers({ data: { orgId }, signal })
      : Promise.resolve([]),
    canManageMembers
      ? getContentReports({ data: { orgId }, signal })
      : Promise.resolve([]),
    access
      ? Promise.resolve(access)
      : getAccessManagementSnapshot({ data: { orgId }, signal }),
  ]);
  return {
    orgMembers,
    invitations,
    crewMembers,
    contentReports,
    accessManagement,
    orgId,
    canManageMembers,
    canViewCrew,
  };
}

const TABS = ["crew", "access", "moderation", "members"] as const;
function parseTab(value: unknown): Tab | undefined {
  return TABS.find((tab) => tab === value);
}

export const Route = createFileRoute("/$slug/team")({
  // Invite and ownership links open Workspace members directly.
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } => ({ tab: parseTab(search.tab) }),
  pendingComponent: () => <PageSkeleton />,
  errorComponent: RouteError,
  loader: async ({ context, abortController }) => {
    const { withPermission } = await import("@/lib/route-permissions");
    const access = await getAccessManagementSnapshot({
      data: { orgId: context.orgId },
      signal: abortController.signal,
    });
    if (!access.authority.canManage)
      await withPermission(
        context.role,
        ["settings:members", "checkin:access"],
        context.slug,
        context.orgId,
      );
    return loadTeam(
      context.orgId,
      hasPermission(context.role, "settings:members"),
      hasEffectivePermission(
        context.role,
        context.grantedPermissions,
        "checkin:access",
      ),
      abortController.signal,
      access,
    );
  },
  component: TeamPage,
});

type TeamInitial = Awaited<ReturnType<typeof loadTeam>>;
type OrgMember = TeamInitial["orgMembers"][number];
type PendingInvitation = TeamInitial["invitations"][number];
type Tab = (typeof TABS)[number];
type TeamChange<T> = {
  label: string;
  write: (requestId: string, signal: AbortSignal) => Promise<T>;
  apply?: (result: T) => void;
};
const TAB_INTRO: Record<Tab, string> = {
  members: "People who can sign in to this workspace. Invitations and roles control their access.",
  access: "Extra permissions for workspace members, limited by date or ongoing.",
  crew: "Production profiles for assignments, badges and check-in. A crew profile does not grant workspace sign-in access.",
  moderation: "Reports about chat messages and other member content. Show reports and handoff notes are in Reports & Notes.",
};

function TeamPage() {
  const initial = Route.useLoaderData();
  const { slug } = Route.useParams();
  const { tab } = Route.useSearch();
  return <TeamWorkspace key={initial.orgId} initial={initial} slug={slug} initialTab={tab} />;
}

export function TeamWorkspace({ initial, slug, initialTab }: { initial: TeamInitial; slug?: string; initialTab?: Tab }) {
  // Router invalidation by the Access/Crew editors provides a new initial
  // snapshot. Reset that read, but keep an unfinished Team command across tabs.
  const readTeam = useCallback(
    (signal: AbortSignal) =>
      loadTeam(
        initial.orgId,
        initial.canManageMembers,
        initial.canViewCrew,
        signal,
      ),
    [initial],
  );
  const read = useOperatorRead({
    key: initial.orgId,
    initialValue: initial,
    read: readTeam,
    errorMessage:
      "Could not refresh the team. Previously confirmed details are shown. Retry before making another change.",
  });
  const {
    orgMembers,
    invitations,
    crewMembers,
    orgId,
    canManageMembers,
    canViewCrew,
    accessManagement,
    contentReports,
  } = read.value;
  const writes = useConfirmedWrite(orgId);
  const locked = writes.state.status !== "idle";
  const [invitationDirty, setInvitationDirty] = useState(false);
  const [crewDirty, setCrewDirty] = useState(false);
  const [accessDirty, setAccessDirty] = useState(false);
  const disabled = locked || read.refreshing || !!read.error;
  const [reviewing, setReviewing] = useState(false);
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const blocker = useBlocker({
    shouldBlockFn: () => locked || invitationDirty || crewDirty || accessDirty,
    enableBeforeUnload: locked || invitationDirty || crewDirty || accessDirty,
    withResolver: true,
  });
  useEffect(() => {
    if (!locked && !invitationDirty && !crewDirty && !accessDirty && blocker.status === "blocked") blocker.proceed();
  }, [locked, invitationDirty, crewDirty, accessDirty, blocker]);
  const startChange = <T,>(change: TeamChange<T>) =>
    writes.start({
      ...change,
      apply: result => { change.apply?.(result); read.invalidate(); },
      finish: async (_result, signal) => {
        const refreshed = await read.refresh();
        signal.throwIfAborted();
        if (!refreshed)
          throw new Error(
            "The change was saved, but the team could not be refreshed. Retry refresh without repeating the change.",
          );
      },
    });
  const reviewStored = async () => {
    if (reviewing || writes.state.status !== "failed") return;
    if (
      !(await confirm({
        title: "Review stored team?",
        description:
          "The previous request may already have saved. Refresh the team before making another change. A request still in progress may finish later.",
        confirmLabel: "Review team",
        variant: "warning",
      }))
    )
      return;
    setReviewing(true);
    if (await read.refresh()) writes.discard();
    setReviewing(false);
  };
  // Crew roster opens first; the on-duty TM's job here is access grants.
  const [activeTab, setActiveTab] = useState<Tab>(() =>
    initialTab ?? (accessManagement.authority.kind === "on-duty-tm"
      ? "access"
      : canViewCrew
        ? "crew"
        : canManageMembers
          ? "members"
          : "access"),
  );
  const tabs: {
    id: Tab;
    label: string;
    count: number;
    icon: React.ReactNode;
  }[] = [];
  if (canViewCrew)
    tabs.push({ id: "crew", label: "Crew roster", count: crewMembers.length, icon: <Users className="h-3.5 w-3.5" /> });
  if (accessManagement.authority.canManage)
    tabs.push({ id: "access", label: "Access grants", count: accessManagement.grants.length, icon: <KeyRound className="h-3.5 w-3.5" /> });
  if (canManageMembers)
    tabs.push({ id: "moderation", label: "Content reports", count: contentReports.length, icon: <Flag className="h-3.5 w-3.5" /> });
  // Duplicates Settings › Team & Roles; kept until that page owns role changes.
  if (canManageMembers)
    tabs.push({ id: "members", label: "Workspace members", count: orgMembers.length, icon: <Shield className="h-3.5 w-3.5" /> });
  const visibleTab =
    tabs.find((tab) => tab.id === activeTab)?.id ?? tabs[0]?.id;
  const tabPrefix = useId();
  const tabList = useRef<HTMLDivElement>(null);
  const changeRole = async (member: OrgMember, role: string) => {
    if (disabled || member.role === role) return;
    const label = ROLE_META[role as keyof typeof ROLE_META]?.label ?? role;
    if (!(await confirm({
      title: "Change role?",
      description: `Change ${member.user.name}'s role to ${label}? This changes what they can access and control in this organization.`,
      confirmLabel: "Change role",
      cancelLabel: "Keep current role",
    }))) return;
    void startChange({
      label: `Change role for ${member.user.name}`,
      write: (requestId, signal) =>
        updateMemberRole({
          data: {
            orgId,
            memberId: member.id,
            role,
            expectedRevision: member.managementRevision,
            requestId,
          },
          signal,
        }),
    });
  };
  const remove = async (member: OrgMember) => {
    if (
      disabled ||
      !(await confirm({
        title: "Remove member?",
        description: `Remove ${member.user.name} (${member.user.email}) from this organization? They will lose access to its data.`,
        confirmLabel: "Remove member",
      }))
    )
      return;
    await startChange({
      label: `Remove ${member.user.name}`,
      write: (requestId, signal) =>
        removeMember({
          data: {
            orgId,
            memberIdOrEmail: member.id,
            expectedRevision: member.managementRevision,
            requestId,
          },
          signal,
        }),
    });
  };
  const cancel = async (invitation: PendingInvitation) => {
    if (
      disabled ||
      !(await confirm({
        title: "Cancel invitation?",
        description: `Cancel the invitation for ${invitation.email}? They will no longer be able to join with this invitation.`,
        confirmLabel: "Cancel invitation",
        cancelLabel: "Keep invitation",
      }))
    )
      return;
    await startChange({
      label: `Cancel invitation for ${invitation.email}`,
      write: (requestId, signal) =>
        cancelInvitation({
          data: { invitationId: invitation.id, requestId },
          signal,
        }),
    });
  };
  const closeReport = async (
    report: ContentReportItem,
    status: "resolved" | "dismissed",
  ) => {
    const label = status === "resolved" ? "Resolve report" : "Dismiss report";
    if (
      disabled ||
      !(await confirm({
        title: `${label}?`,
        description: `${label} from ${report.reporterName} about ${report.targetAuthorName ?? "reported content"}? This records your decision and closes the report.`,
        confirmLabel: label,
        variant: "warning",
      }))
    )
      return;
    await startChange({
      label,
      write: (requestId, signal) =>
        closeContentReport({
          data: { orgId, reportId: report.id, status, requestId },
          signal,
        }),
    });
  };
  return (
    <div className="schedule-a min-h-0 w-full bg-board-bg">
    <div className="mx-auto flex w-full max-w-[880px] flex-col gap-4 px-4 pb-12 pt-6 md:px-8 min-[1800px]:max-w-[1200px]">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-[20rem]">
          <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-board-text">Team</h1>
          <p className="mt-1.5 max-w-[600px] text-[13px] leading-[1.55] text-[var(--sa-ink-2)]">Manage workspace access and crew profiles. Assignments and attendance are in Schedule and Crew Check-in.</p>
        </div>
        {canManageMembers && slug ? (
          <Link to="/$slug/settings" params={{ slug }} search={{ section: "team" }} className="inline-flex min-h-8 items-center gap-1.5 text-[13px] font-medium text-[var(--sa-ink-2)] hover:text-board-text max-lg:min-h-11">
            <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />Roles &amp; invitations in Settings
          </Link>
        ) : null}
      </header>
      {ConfirmDialogEl}
      <ConfirmedWriteNotice
        collectionLabel="team"
        state={writes.state}
        retry={() => void writes.retry()}
        review={() => void reviewStored()}
        reviewing={reviewing}
      />
      <ReadFailureNotice
        error={read.error}
        refreshing={read.refreshing}
        retry={read.retry}
        label="Retry team"
      />
      {read.refreshing && (
        <QuietActivity />
      )}
      <div
        ref={tabList}
        role="tablist"
        aria-label="Team sections"
        className="flex gap-1 overflow-x-auto border-b border-[var(--sa-border)] hide-scrollbar"
        onKeyDown={(event) => {
          if (
            !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) ||
            tabs.length === 0
          )
            return;
          event.preventDefault();
          const current = tabs.findIndex((tab) => tab.id === visibleTab);
          const index =
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? tabs.length - 1
                : (current +
                    (event.key === "ArrowRight" ? 1 : -1) +
                    tabs.length) %
                  tabs.length;
          const next = tabs[index];
          if (!next) return;
          setActiveTab(next.id);
          tabList.current
            ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
            [index]?.focus();
        }}
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${tabPrefix}-${tab.id}`}
            aria-controls={`${tabPrefix}-${tab.id}-panel`}
            aria-selected={visibleTab === tab.id}
            tabIndex={visibleTab === tab.id ? 0 : -1}
            onClick={() => setActiveTab(tab.id)}
            className={`-mb-px flex h-10 shrink-0 items-center gap-2 border-b-2 px-3 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-fire-500 max-lg:h-11 ${visibleTab === tab.id ? "border-board-text font-semibold text-board-text" : "border-transparent font-medium text-[var(--sa-ink-2)] hover:text-board-text"}`}
          >
            {tab.icon}
            {tab.label}
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-[var(--sa-surface-2)] px-1.5 text-xs font-medium tabular-nums text-[var(--sa-ink-2)]">
              {tab.count}
            </span>
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <section
          key={tab.id}
          role="tabpanel"
          id={`${tabPrefix}-${tab.id}-panel`}
          aria-labelledby={`${tabPrefix}-${tab.id}`}
          hidden={visibleTab !== tab.id}
          tabIndex={0}
          className="rounded-lg pt-1 outline-none focus-visible:ring-2 focus-visible:ring-fire-500"
        >
          {tab.id === "members" || tab.id === "moderation" ? <p className="mb-4 text-[13px] leading-[1.55] text-[var(--sa-ink-2)]">{TAB_INTRO[tab.id]}</p> : null}
          {tab.id === "members" ? (
            <MembersTab
              members={orgMembers}
              invitations={invitations}
              orgId={orgId}
              disabled={disabled}
              refresh={read.invalidate}
              invitationChange={change => void startChange(change)}
              invitationDirty={setInvitationDirty}
              changeRole={changeRole}
              remove={(member) => void remove(member)}
              cancel={(invitation) => void cancel(invitation)}
            />
          ) : tab.id === "moderation" ? (
            <ModerationTab
              reports={contentReports}
              disabled={disabled}
              close={(report, status) => void closeReport(report, status)}
            />
          ) : tab.id === "access" ? (
            <AccessManagementTab
              orgId={orgId}
              currentUserId={accessManagement.currentUserId}
              authority={accessManagement.authority}
              members={accessManagement.members}
              grants={accessManagement.grants}
              notices={accessManagement.notices}
              disabled={disabled}
              change={change => void startChange(change)}
              onDirtyChange={setAccessDirty}
              intro={TAB_INTRO.access}
            />
          ) : tab.id === "crew" ? (
            <MemberTable
              members={crewMembers}
              orgId={orgId}
              canManage={canManageMembers}
              disabled={disabled}
              change={change => void startChange(change)}
              onDirtyChange={setCrewDirty}
              intro={TAB_INTRO.crew}
            />
          ) : null}
        </section>
      ))}
      <Dialog
        open={blocker.status === "blocked"}
        onOpenChange={(open) => {
          if (!open && blocker.status === "blocked") blocker.reset();
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="schedule-a rounded-[14px] border-[var(--sa-border-strong)] bg-[var(--sa-surface)] text-board-text"
        >
          <DialogTitle>Leave Team?</DialogTitle>
          <DialogDescription>
            Leaving discards your unsaved drafts and retry controls. An unconfirmed change may still complete. Review the team when you return.
          </DialogDescription>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              className={tmSecondary}
              onClick={() => blocker.status === "blocked" && blocker.reset()}
            >
              Stay
            </button>
            <button
              className={tmSecondary}
              onClick={() => blocker.status === "blocked" && blocker.proceed()}
            >
              Leave Team
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
    </div>
  );
}

function ModerationTab({
  reports,
  disabled,
  close,
}: {
  reports: ContentReportItem[];
  disabled: boolean;
  close: (report: ContentReportItem, status: "resolved" | "dismissed") => void;
}) {
  if (!reports.length)
    return (
      <div className="rounded-xl border border-dashed border-[var(--sa-border-strong)] px-4 py-12 text-center">
        <Flag aria-hidden="true" className="mx-auto h-5 w-5 text-[var(--sa-ink-3)]" />
        <p className="mt-3 text-[13px] font-semibold text-board-text">No open content reports</p>
        <p className="mt-1 text-xs text-[var(--sa-ink-2)]">New reports from chat and incident discussions appear here.</p>
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      {reports.map((report) => (
        <article key={report.id} className="rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold capitalize text-board-text">
                {report.reason} · {report.targetType.replace("-", " ")}
              </p>
              <p className="mt-0.5 text-xs text-[var(--sa-ink-2)]">
                Reported by {report.reporterName}
                {report.targetAuthorName ? ` · content by ${report.targetAuthorName}` : ""}{" "}
                · <TeamDate value={report.createdAt} includeTime />
              </p>
            </div>
            <span className="rounded-md border border-[var(--sa-warn)]/35 bg-[var(--sa-warn)]/10 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--sa-warn)]">
              {report.status === "reviewing" ? "Reviewing" : "Open"}
            </span>
          </div>
          {report.details && (
            <p className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-[var(--sa-surface-2)] px-3 py-2 text-[13px] leading-5 text-[var(--sa-ink-2)]">{report.details}</p>
          )}
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <button disabled={disabled} onClick={() => close(report, "dismissed")} className="inline-flex h-8 items-center rounded-lg px-3 text-[13px] font-medium text-[var(--sa-ink-2)] hover:bg-[var(--sa-surface-2)] hover:text-board-text disabled:opacity-40 max-lg:h-11">
              Dismiss
            </button>
            <button disabled={disabled} onClick={() => close(report, "resolved")} className={tmSecondary}>
              Mark resolved
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}

function MembersTab({ members, invitations, orgId, disabled, refresh, invitationChange, invitationDirty, changeRole, remove, cancel }: {
  members: OrgMember[]; invitations: PendingInvitation[]; orgId: string; disabled: boolean;
  refresh: () => void; invitationChange: (change: InvitationChange) => void; invitationDirty: (dirty: boolean) => void;
  changeRole: (member: OrgMember, role: string) => void; remove: (member: OrgMember) => void; cancel: (invitation: PendingInvitation) => void;
}) {
  return (<div className="flex flex-col gap-6">
    <TeamInvitations orgId={orgId} invitations={invitations} disabled={disabled} refresh={refresh} change={invitationChange} onDirtyChange={invitationDirty} cancel={cancel} />
      <section aria-label="Members" className="flex flex-col gap-2">
        <h2 className={tmEyebrow}>
          {members.length} Member{members.length === 1 ? "" : "s"}
        </h2>
        <div className="overflow-hidden rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)]">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_240px_32px]">
            <span className={tmEyebrow}>Person</span>
            <span className={`${tmEyebrow} max-sm:hidden`}>Role</span>
          </div>
          <ul>
            {members.map((member) => (
              <OrgMemberRow
                key={member.id}
                member={member}
                disabled={disabled}
                onRoleChange={(role) => changeRole(member, role)}
                onRemove={() => remove(member)}
              />
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

function OrgMemberRow({
  member,
  disabled,
  onRoleChange,
  onRemove,
}: {
  member: OrgMember;
  disabled: boolean;
  onRoleChange: (role: string) => void;
  onRemove: () => void;
}) {
  const owner = member.role
    .split(",")
    .map((role) => role.trim())
    .includes("owner");
  const roleLabel =
    Object.entries(ROLE_META).find(([role]) => role === member.role)?.[1]
      .label ?? member.role;
  const initials = member.user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";
  return (
    <li className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-t border-[var(--sa-border)] px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_240px_32px]">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--sa-surface-3)] text-[11px] font-semibold text-[var(--sa-ink-2)]">
          {member.user.image ? <img src={member.user.image} alt="" className="h-full w-full object-cover" /> : initials}
        </span>
        <div className="min-w-0">
          <p className="break-words text-[13px] font-semibold text-board-text">{member.user.name}</p>
          <p className="break-words text-xs text-[var(--sa-ink-2)]">{member.user.email}</p>
        </div>
      </div>
      {owner ? (
        <span className="col-start-1 inline-flex items-center gap-1.5 text-[13px] text-[var(--sa-ink-2)] sm:col-start-2"><Crown aria-hidden="true" className="h-3.5 w-3.5" />{roleLabel}</span>
      ) : (
        <>
          <select
            aria-label={`Role for ${member.user.name}`}
            value={member.role}
            disabled={disabled}
            onChange={(event) => onRoleChange(event.target.value)}
            className="col-start-1 h-9 w-full min-w-0 rounded-lg border border-[var(--sa-border-strong)] bg-board-bg px-2.5 text-[13px] text-board-text outline-none focus-visible:ring-2 focus-visible:ring-fire-500 disabled:opacity-40 max-lg:h-11 sm:col-start-2"
          >
            {!ASSIGNABLE_ROLES.some((role) => role === member.role) && (
              <option value={member.role}>{roleLabel}</option>
            )}
            {ASSIGNABLE_ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_META[role].label}
              </option>
            ))}
          </select>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" disabled={disabled} aria-label={`Actions for ${member.user.name}`} className="col-start-2 row-start-1 flex h-8 w-8 items-center justify-center rounded-lg text-[var(--sa-ink-3)] hover:bg-[var(--sa-surface-2)] hover:text-board-text disabled:opacity-40 max-lg:h-11 max-lg:w-11 sm:col-start-3">
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="schedule-a w-[220px]">
              <DropdownMenuItem variant="destructive" aria-label={`Remove ${member.user.name}`} onSelect={onRemove}><Trash2 className="h-3.5 w-3.5" />Remove member</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
    </li>
  );
}

// Server and browser locales can differ. Hydrate the same ISO value first,
// then present the date in the operator's locale and time zone.
function TeamDate({
  value,
  includeTime = false,
}: {
  value: string | Date;
  includeTime?: boolean;
}) {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const date = new Date(value);
  return (
    <time dateTime={date.toISOString()}>
      {hydrated
        ? includeTime
          ? date.toLocaleString()
          : date.toLocaleDateString()
        : includeTime
          ? date.toISOString()
          : date.toISOString().slice(0, 10)}
    </time>
  );
}
