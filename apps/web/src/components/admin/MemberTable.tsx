import { workspaceCopy } from "@showpilot/shared";
import { useTerms as useWorkspaceTerms } from "@/components/workspace/WorkspaceProvider";
import { useState, useMemo, useRef } from "react";
import { KeyRound, MoreHorizontal, Pencil, Trash2, UserPlus, Users, Search, X } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { tmEyebrow, tmPrimary, tmSecondary } from "@/components/dashboard/tm-a";
import { issueCheckInSecret, deleteCrewMember } from "@/lib/data";
import { MemberForm, type CrewChange } from "./MemberForm";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  crewProfileResultSchema,
  type CrewRosterMember as Member,
} from "@/lib/crew-roster-contract";
import {
  DEPARTMENTS,
  getDepartment,
  type RoleDepartment,
  type DepartmentConfig,
} from "@/types";
import type React from "react";

type ViewFilter = "all" | RoleDepartment;

const DEPARTMENT_ORDER: RoleDepartment[] = [
  "leadership",
  "production",
  "camera",
  "audio",
  "visuals",
  "lighting",
  "streaming",
  "technical",
  "other",
];

const DEPT_DOT: Record<RoleDepartment, string> = {
  leadership: "bg-fire-400",
  production: "bg-orange-400",
  camera: "bg-purple-400",
  audio: "bg-blue-400",
  visuals: "bg-pink-400",
  lighting: "bg-yellow-400",
  streaming: "bg-green-400",
  technical: "bg-cyan-400",
  other: "bg-[var(--sa-ink-3)]",
};

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";
}

function MemberRow({
  member,
  orgId,
  onEdit,
  onDelete,
  deleting,
  canManage,
}: {
  member: Member;
  orgId: string;
  onEdit: (m: Member) => void;
  onDelete: (m: Member) => void;
  deleting: boolean;
  canManage: boolean;
}) {
  const [issued, setIssued] = useState<string | null>(null);
  const [issueError, setIssueError] = useState("");
  const [issuing, setIssuing] = useState(false);
  const dept = getDepartment(member.role);
  const config = DEPARTMENTS[dept];
  const issue = async () => {
    if (issuing) return;
    setIssuing(true); setIssued(null); setIssueError("");
    try { const result = await issueCheckInSecret({ data: { orgId, id: member.id } }); setIssued(result.secret); }
    catch { setIssueError("Unable to issue check-in secret."); }
    finally { setIssuing(false); }
  };

  return (
    <li className="border-t border-[var(--sa-border)]">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_auto]">
        <div className="flex min-w-0 items-center gap-3">
          <span className="relative h-8 w-8 shrink-0">
            <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[var(--sa-surface-3)] text-[11px] font-semibold text-[var(--sa-ink-2)]">
              {member.photoUrl ? <img src={member.photoUrl} alt={member.name} className="h-full w-full object-cover" /> : initials(member.name)}
            </span>
            <span aria-hidden="true" className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--sa-surface)] ${member.isOnline ? "bg-[var(--sa-ok)]" : "bg-[var(--sa-ink-3)]"}`} />
            <span className="sr-only">{member.isOnline ? "Online" : "Offline"}</span>
          </span>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <p className="break-words text-[13px] font-semibold text-board-text">{member.name}</p>
            {member.memberId && (
              <span className="rounded border border-[var(--sa-border-strong)] px-1.5 font-mono text-[11px] tracking-wider text-[var(--sa-ink-2)]">{member.memberId}</span>
            )}
          </div>
        </div>
        <span className={`col-start-1 row-start-2 justify-self-start rounded-md border px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] sm:col-start-2 sm:row-start-1 ${config.color}`}>
          {member.role}
        </span>
        {canManage ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" disabled={deleting} aria-label={`Actions for ${member.name}`} className="col-start-2 row-span-2 row-start-1 flex h-8 w-8 items-center justify-center rounded-lg text-[var(--sa-ink-3)] hover:bg-[var(--sa-surface-2)] hover:text-board-text disabled:opacity-40 max-lg:h-11 max-lg:w-11 sm:col-start-3 sm:row-span-1">
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="schedule-a w-[260px]">
              <DropdownMenuItem aria-label={`Edit ${member.name}`} onSelect={() => onEdit(member)}><Pencil className="h-3.5 w-3.5" />Edit crew member</DropdownMenuItem>
              <DropdownMenuItem disabled={issuing} onSelect={() => void issue()}><KeyRound className="h-3.5 w-3.5" />Issue check-in secret</DropdownMenuItem>
              <DropdownMenuLabel className="text-xs font-normal leading-[1.45] text-[var(--sa-ink-3)]">Issuing a new secret replaces the previous one.</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" aria-label={`Remove ${member.name}`} onSelect={() => onDelete(member)}><Trash2 className="h-3.5 w-3.5" />Remove crew member</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {issued && (
        <div role="dialog" aria-label="Check-in secret" className="mx-4 mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-[var(--sa-warn)]/30 bg-[var(--sa-warn)]/[0.06] px-3.5 py-3">
          <KeyRound aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--sa-warn)]" />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-board-text">This secret will not be shown again.</p>
            <code className="mt-1 block break-all font-mono text-[13px] text-board-text">{issued}</code>
          </div>
          <button type="button" onClick={() => void navigator.clipboard.writeText(issued)} className={tmSecondary}>Copy</button>
          <button type="button" onClick={() => setIssued(null)} className={tmSecondary}>Close</button>
        </div>
      )}
      {issueError && <p role="alert" className="mx-4 mb-3 text-[13px] text-[var(--sa-danger)]">{issueError}</p>}
    </li>
  );
}

function EmptyState({
  onAdd,
  canManage,
}: {
  onAdd: () => void;
  canManage: boolean;
}) {
  const workspaceTerms = useWorkspaceTerms();
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-[var(--sa-border-strong)] px-6 py-14 text-center">
      <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[var(--sa-surface-2)] text-[var(--sa-ink-2)]"><Users className="h-4 w-4" /></span>
      <h2 className="text-[15px] font-semibold text-board-text">Build your production team</h2>
      <p className="max-w-[420px] text-[13px] leading-[1.6] text-[var(--sa-ink-2)]">
        Add the people who run your show — sound techs, camera ops, stage managers, and everyone in between.
      </p>
      {canManage ? (
        <button onClick={onAdd} className={`${tmPrimary} mt-1`}>
          <UserPlus className="h-3.5 w-3.5" />
          Add your first crew member
        </button>
      ) : null}
      <ol className="mt-4 grid w-full max-w-lg grid-cols-1 gap-2 text-left sm:grid-cols-3">
        {[
          { step: "1", title: "Add members", desc: "Name, role, and a photo" },
          { step: "2", title: "They check in", desc: "Scan a badge or tap in" },
          { step: "3", title: "Go live", desc: workspaceCopy("See who's serving in real time", workspaceTerms) },
        ].map((item) => (
          <li key={item.step} className="flex items-start gap-2.5 rounded-lg border border-[var(--sa-border)] bg-[var(--sa-surface)] p-3">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--sa-surface-3)] text-[11px] font-semibold tabular-nums text-[var(--sa-ink-2)]">{item.step}</span>
            <div>
              <p className="text-[13px] font-medium text-board-text">{item.title}</p>
              <p className="text-xs text-[var(--sa-ink-2)]">{item.desc}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

interface MemberTableProps {
  members: Member[];
  orgId: string;
  canManage: boolean;
  disabled: boolean;
  change: (change: CrewChange) => void;
  onDirtyChange: (dirty: boolean) => void;
  /** One-line description shown beside the roster counts. */
  intro?: React.ReactNode;
}

export function MemberTable({
  members,
  orgId,
  canManage,
  disabled,
  change,
  onDirtyChange,
  intro,
}: MemberTableProps) {
  const returnFocus = useRef<HTMLElement | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const openForm = () => {
    returnFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setShowForm(true);
  };
  const restoreFocus = () => {
    const target = returnFocus.current;
    if (target?.isConnected && !target.matches(":disabled")) target.focus();
    else root.current?.focus();
  };
  const [showForm, setShowForm] = useState(false);
  const [editor, setEditor] = useState<{ member: Member | null } | null>(null);
  const [dirty, setDirty] = useState(false);
  const saved = () => {
    setEditor(null);
    setShowForm(false);
    setDirty(false);
    onDirtyChange(false);
  };
  const discard = async () => {
    if (disabled) return false;
    if (
      dirty &&
      !(await confirm({
        title: "Discard crew draft?",
        description: "Your unsaved crew profile changes will be lost.",
        confirmLabel: "Discard draft",
        cancelLabel: "Keep draft",
      }))
    )
      return false;
    saved();
    return true;
  };
  const [activeFilter, setActiveFilter] = useState<ViewFilter>("all");
  const [search, setSearch] = useState("");
  const { confirm, ConfirmDialogEl } = useConfirmDialog();

  const grouped = useMemo(() => {
    const groups: Record<RoleDepartment, Member[]> = {
      leadership: [],
      production: [],
      camera: [],
      audio: [],
      visuals: [],
      lighting: [],
      streaming: [],
      technical: [],
      other: [],
    };
    members.forEach((m) => {
      const dept = getDepartment(m.role);
      groups[dept].push(m);
    });
    return groups;
  }, [members]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: members.length };
    DEPARTMENT_ORDER.forEach((dept) => {
      c[dept] = grouped[dept].length;
    });
    return c;
  }, [members, grouped]);

  const filteredMembers = useMemo(() => {
    let list = activeFilter === "all" ? members : grouped[activeFilter] || [];
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.role.toLowerCase().includes(q) ||
          m.memberId?.toLowerCase().includes(q),
      );
    }
    return list;
  }, [activeFilter, members, grouped, search]);

  const handleDelete = async (member: Member) => {
    if (
      disabled ||
      !(await confirm({
        title: "Remove crew member?",
        description: `Remove ${member.name} from the roster and clear their scheduled assignments? Their account access is unchanged. This cannot be undone.`,
        confirmLabel: "Remove crew member",
      }))
    )
      return;
    change({
      label: `Remove crew member ${member.name}`,
      write: async (requestId, signal) =>
        crewProfileResultSchema.parse(
          await deleteCrewMember({
            data: {
              orgId,
              id: member.id,
              expectedRevision: member.profileRevision,
              requestId,
            },
            signal,
          }),
        ),
    });
  };
  const beginEditor = async (member: Member | null) => {
    if (disabled) return;
    if (editor && editor.member?.id !== member?.id && !(await discard()))
      return;
    if (!editor || editor.member?.id !== member?.id) setEditor({ member });
    openForm();
  };
  const handleEdit = (member: Member) => void beginEditor(member);
  const handleAdd = () => void beginEditor(null);

  const filterTabs: {
    key: ViewFilter;
    label: string;
    config?: DepartmentConfig;
  }[] = [
    { key: "all", label: "All" },
    ...DEPARTMENT_ORDER.filter((dept) => counts[dept] > 0).map((dept) => ({
      key: dept as ViewFilter,
      label: DEPARTMENTS[dept].label,
      config: DEPARTMENTS[dept],
    })),
  ];

  const onlineCount = members.filter((m) => m.isOnline).length;

  return (
    <div ref={root} tabIndex={-1} className="flex flex-col gap-4 outline-none">
      {editor && !showForm && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--sa-border-strong)] px-3.5 py-2.5">
          <p className="min-w-0 flex-1 text-[13px] text-board-text">Crew draft: {editor.member?.name || "New crew member"}</p>
          <button type="button" onClick={openForm} className={tmSecondary}>Resume draft</button>
          <button type="button" disabled={disabled} onClick={() => void discard()} className={tmSecondary}>Discard draft</button>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        {intro ? <p className="min-w-0 max-w-[560px] flex-1 basis-[18rem] text-[13px] leading-[1.55] text-[var(--sa-ink-2)]">{intro}</p> : <span />}
        <div className="flex flex-wrap items-center gap-3">
          {members.length > 0 && (
            <p className="flex items-center gap-1.5 text-[13px] text-[var(--sa-ink-2)]">
              <span className="tabular-nums">{members.length} {members.length === 1 ? "person" : "people"}</span>
              <span aria-hidden="true">·</span>
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[var(--sa-ok)]" />
              <span className="tabular-nums">{onlineCount} online</span>
            </p>
          )}
          {canManage && members.length > 0 && (
            <button onClick={handleAdd} disabled={disabled} className={tmPrimary}>
              <UserPlus className="h-3.5 w-3.5" />
              Add crew member
            </button>
          )}
        </div>
      </div>

      {members.length === 0 ? (
        <EmptyState onAdd={handleAdd} canManage={canManage && !disabled} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="relative min-w-0 flex-1 basis-[16rem] lg:max-w-[340px]">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--sa-ink-3)]" />
              <input
                type="text"
                aria-label="Search crew by name, role, or badge ID"
                placeholder="Search by name, role, or ID..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--sa-border-strong)] bg-[var(--sa-surface)] pl-9 pr-10 text-[13px] text-board-text outline-none placeholder:text-[var(--sa-ink-3)] focus-visible:ring-2 focus-visible:ring-fire-500 max-lg:h-11"
              />
              {search && (
                <button type="button" onClick={() => setSearch("")} aria-label="Clear crew search" title="Clear crew search"
                  className="absolute right-0.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[var(--sa-ink-3)] hover:text-board-text max-lg:h-11 max-lg:w-11">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar">
              {filterTabs.map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setActiveFilter(tab.key)}
                  aria-pressed={activeFilter === tab.key}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-[13px] max-lg:h-11 ${
                    activeFilter === tab.key
                      ? "border-[var(--sa-border-strong)] bg-[var(--sa-surface-2)] font-medium text-board-text"
                      : "border-transparent text-[var(--sa-ink-2)] hover:text-board-text"
                  }`}
                >
                  {tab.label}
                  <span className="text-xs tabular-nums text-[var(--sa-ink-3)]">{counts[tab.key]}</span>
                </button>
              ))}
            </div>
          </div>

          <section aria-label="Crew roster" className="overflow-hidden rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)]">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_auto]">
              <span className={tmEyebrow}>Person</span>
              <span className={`${tmEyebrow} max-sm:hidden`}>Crew role</span>
              <span className="w-8" />
            </div>
            {search && filteredMembers.length === 0 ? (
              <div className="border-t border-[var(--sa-border)] px-4 py-10 text-center">
                <Search aria-hidden="true" className="mx-auto mb-2 h-5 w-5 text-[var(--sa-ink-3)]" />
                <p className="text-[13px] text-[var(--sa-ink-2)]">No members matching &ldquo;{search}&rdquo;</p>
              </div>
            ) : activeFilter === "all" && !search ? (
              DEPARTMENT_ORDER.map((dept) => {
                const deptMembers = grouped[dept];
                if (deptMembers.length === 0) return null;
                return (
                  <div key={dept}>
                    <h3 className="flex items-center gap-2 border-t border-[var(--sa-border)] bg-board-bg/40 px-4 py-2 text-xs font-medium uppercase tracking-[0.08em] text-[var(--sa-ink-2)]">
                      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${DEPT_DOT[dept]}`} />
                      {DEPARTMENTS[dept].label}
                      <span className="tabular-nums text-[var(--sa-ink-3)]">{deptMembers.length}</span>
                    </h3>
                    <ul>
                      {deptMembers.map((member) => (
                        <MemberRow orgId={orgId} key={member.id} member={member} onEdit={handleEdit} onDelete={handleDelete} deleting={disabled} canManage={canManage} />
                      ))}
                    </ul>
                  </div>
                );
              })
            ) : (
              <ul>
                {filteredMembers.map((member) => (
                  <MemberRow orgId={orgId} key={member.id} member={member} onEdit={handleEdit} onDelete={handleDelete} deleting={disabled} canManage={canManage} />
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {canManage && editor && (
        <MemberForm
          key={editor.member?.id ?? "new-crew"}
          orgId={orgId}
          member={editor.member}
          open={showForm}
          restoreFocus={restoreFocus}
          disabled={disabled}
          change={change}
          onDirtyChange={(value) => {
            setDirty(value);
            onDirtyChange(value);
          }}
          onClose={() => setShowForm(false)}
          onSaved={saved}
        />
      )}
      {ConfirmDialogEl}
    </div>
  );
}
