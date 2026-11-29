import { QuietActivity } from "@/components/ui/QuietActivity";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Mail, MoreHorizontal, RefreshCw, Send, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TabsA, inputA, primaryA, quietA } from "@/components/settings/settings-a";
import { inviteMember, retryTeamInvitationDelivery } from "@/lib/session";
import type { TeamInvitation } from "@/lib/team-invitation-contract";
import { ASSIGNABLE_ROLES, ROLE_META } from "@/lib/permissions";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";

export type InvitationChange = {
  label: string;
  write: (requestId: string, signal: AbortSignal) => Promise<TeamInvitation>;
  apply: (invitation: TeamInvitation) => void;
};
const control =
  "min-h-11 min-w-11 rounded-lg border border-board-border px-3 py-2 text-sm text-board-text outline-none hover:bg-board-bg focus-visible:ring-2 focus-visible:ring-fire-500 disabled:opacity-40";

export function invitationDeliveryMessage(invitation: TeamInvitation): string {
  if (invitation.status !== "pending")
    return `Invitation ${invitation.status}. No email will be retried.`;
  if (invitation.expiresAt.getTime() <= Date.now())
    return "This invitation has expired. Send again to renew it before sharing the link.";
  switch (invitation.delivery.state) {
    case "accepted": return "";
    case "failed": return "The invitation email could not be sent.";
    case "uncertain": return "The invitation email needs attention.";
    case "sending": return "";
    case "ready": return "";
    case "unknown": return "The invitation email needs attention.";
  }
}

function InvitationExpiry({ value }: { value: Date }) {
  const iso = value.toISOString();
  const [local, setLocal] = useState(iso);
  useEffect(() => {
    setLocal(new Date(iso).toLocaleString());
  }, [iso]);
  return <time dateTime={iso}>{local}</time>;
}

function CopyInvitationLink({ invitation }: { invitation: TeamInvitation }) {
  const [state, setState] = useState<"idle" | "copying" | "copied" | "failed">(
    "idle",
  );
  const attempt = useRef(0);
  useEffect(
    () => () => {
      attempt.current++;
    },
    [],
  );
  const copy = async () => {
    const current = ++attempt.current;
    setState("copying");
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        navigator.clipboard.writeText(
          new URL(
            `/invite/${encodeURIComponent(invitation.id)}`,
            window.location.origin,
          ).href,
        ),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Clipboard timed out")),
            5_000,
          );
        }),
      ]);
      if (current === attempt.current) setState("copied");
    } catch {
      if (current === attempt.current) setState("failed");
    } finally {
      clearTimeout(timer);
    }
  };
  return (
    <div className="space-y-1">
      <button
        type="button"
        className={control}
        disabled={state === "copying"}
        onClick={() => void copy()}
        aria-label={`Copy invitation link for ${invitation.email}`}
      >
        {state === "copying"
          ? <QuietActivity label="Copying…" />
          : state === "copied"
            ? "Copied"
            : state === "failed"
              ? "Retry copy"
              : "Copy link"}
      </button>
      {state === "failed" && (
        <p role="alert" className="max-w-xs text-xs text-red-400">
          Could not copy the invitation link. Check clipboard permission and
          retry.
        </p>
      )}
    </div>
  );
}

/** The parent owns the pending write so exact Retry survives tabs and form close. */
export function TeamInvitations({
  orgId,
  invitations,
  disabled,
  change,
  refresh,
  onDirtyChange,
  cancel,
  variant = "default",
  drawerOpen = false,
  onDrawerOpenChange,
  importPanel,
  drawerNotice,
}: {
  orgId: string;
  invitations: TeamInvitation[];
  disabled: boolean;
  change: (change: InvitationChange) => void;
  refresh: () => void;
  onDirtyChange: (dirty: boolean) => void;
  cancel?: (invitation: TeamInvitation) => void;
  /** "a": Settings design A — the form lives in a drawer, rows keep actions in a ⋯ menu. */
  variant?: "default" | "a";
  drawerOpen?: boolean;
  onDrawerOpenChange?: (open: boolean) => void;
  /** Second drawer tab (Import CSV). */
  importPanel?: ReactNode;
  /** Pending-change notice shown inside the drawer, so Retry is never hidden behind it. */
  drawerNotice?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<"invite" | "import">("invite");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("member");
  const [receipt, setReceipt] = useState<TeamInvitation | null>(null);
  const prefix = useId();
  const dirty = !!email.trim() || role !== "member";
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const submitted = (result: TeamInvitation) => {
    setReceipt(result);
    setEmail("");
    setRole("member");
  };
  const retry = (invitation: TeamInvitation) => {
    const deliveryId = invitation.delivery.id;
    if (disabled || !deliveryId || !invitation.delivery.retryable) return;
    change({
      label: `Retry invitation email for ${invitation.email}`,
      write: (_requestId, signal) =>
        retryTeamInvitationDelivery({
          data: { orgId, invitationId: invitation.id, deliveryId },
          signal,
        }),
      apply: setReceipt,
    });
  };
  const sendAgain = async (invitation: TeamInvitation) => {
    if (disabled || !invitation.role || invitation.delivery.state === "sending")
      return;
    if (
      !(await confirm({
        title: "Send another invitation email?",
        description: `Send another email to ${invitation.email} using the same invitation link? They may already have received a previous email. This also renews the invitation for 48 hours.`,
        confirmLabel: "Send again",
        variant: "warning",
      }))
    )
      return;
    change({
      label: `Send another invitation email to ${invitation.email}`,
      write: (requestId, signal) =>
        inviteMember({
          data: {
            orgId,
            email: invitation.email,
            role: invitation.role ?? "member",
            requestId,
            resend: {
              invitationId: invitation.id,
              previousDeliveryId: invitation.delivery.id,
            },
          },
          signal,
        }),
      apply: setReceipt,
    });
  };
  if (variant === "a") {
    const roleLabel = (value: string | null) => Object.entries(ROLE_META).find(([key]) => key === value)?.[1].label ?? value ?? "Member";
    return (
      <div className="flex flex-col gap-3">
        {ConfirmDialogEl}
        <Dialog open={drawerOpen} onOpenChange={(next) => onDrawerOpenChange?.(next)}>
          <DialogContent showCloseButton={false} aria-describedby={`${prefix}-drawer-desc`}
            className="schedule-a sp-modal-a !left-auto !right-0 !top-0 flex h-dvh !max-w-[480px] !translate-x-0 !translate-y-0 flex-col gap-0 rounded-none border-y-0 border-r-0 border-l-[var(--sa-border-strong)] bg-[var(--sa-surface)] p-0 data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100 sm:!max-w-[480px]">
            <header className="flex items-start justify-between gap-4 px-5 pb-2 pt-5">
              <div>
                <DialogTitle className="text-base font-semibold">Invite people</DialogTitle>
                <DialogDescription id={`${prefix}-drawer-desc`} className="mt-1 text-[13px] text-[var(--sa-ink-2)]">Closing keeps your draft.</DialogDescription>
              </div>
              <button type="button" aria-label="Close invitation form" onClick={() => onDrawerOpenChange?.(false)} className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--sa-ink-3)] hover:bg-[var(--sa-surface-2)] hover:text-board-text max-lg:h-11 max-lg:w-11"><X className="h-4 w-4" /></button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
              {drawerNotice ? <div className="mb-4 empty:hidden">{drawerNotice}</div> : null}
              {importPanel ? <TabsA<"invite" | "import"> label="Invite people" value={drawerTab} onChange={setDrawerTab} tabs={[{ id: "invite" as const, label: "Invite" }, { id: "import" as const, label: "Import CSV" }]} /> : null}
              {drawerTab === "import" && importPanel ? importPanel : (
                <form
                  className="flex flex-col gap-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (disabled) return;
                    const draft = { email: email.trim(), role, orgId };
                    change({
                      label: `Invite ${draft.email}`,
                      write: (requestId, signal) => inviteMember({ data: { ...draft, requestId }, signal }),
                      apply: submitted,
                    });
                  }}
                >
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor={`${prefix}-email`} className="text-[13px] font-medium">Member email</label>
                    <input id={`${prefix}-email`} className={inputA} type="email" autoComplete="email" maxLength={254} required value={email} disabled={disabled}
                      onChange={(event) => { setEmail(event.target.value); setReceipt(null); }} placeholder="name@example.com" />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor={`${prefix}-role`} className="text-[13px] font-medium">Invitation role</label>
                    <select id={`${prefix}-role`} className={inputA} value={role} disabled={disabled} onChange={(event) => setRole(event.target.value)}>
                      {ASSIGNABLE_ROLES.map((value) => <option key={value} value={value}>{ROLE_META[value].label}</option>)}
                    </select>
                    <p className="text-xs leading-[1.5] text-[var(--sa-ink-3)]">{ROLE_META[role as keyof typeof ROLE_META]?.description}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="submit" className={primaryA} disabled={disabled || !email.trim()}><Send className="h-3.5 w-3.5" />Create invitation</button>
                    <span className="text-xs text-[var(--sa-ink-3)]">The invitation appears under Invitations.</span>
                  </div>
                  {receipt ? (
                    <p role="status" className="rounded-lg border border-[var(--sa-border)] px-3 py-2.5 text-[13px]">
                      Invitation for {receipt.email}. {receipt.status === "pending" ? "Its email status shows under Invitations." : `Invitation ${receipt.status}.`}
                    </p>
                  ) : null}
                </form>
              )}
            </div>
          </DialogContent>
        </Dialog>
        <div className="flex items-center justify-end">
          <button type="button" className={quietA} disabled={disabled} onClick={refresh}><RefreshCw className="h-3.5 w-3.5" />Refresh invitations</button>
        </div>
        {invitations.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[var(--sa-border-strong)] px-4 py-6 text-center text-[13px] text-[var(--sa-ink-2)]">No pending invitations.</p>
        ) : invitations.map((invitation) => {
          const failed = invitation.delivery.retryable;
          return (
            <article key={invitation.id} aria-label={`Invitation for ${invitation.email}`} className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] px-4 py-3">
              <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--sa-surface-2)] text-[var(--sa-ink-3)]"><Mail className="h-3.5 w-3.5" /></span>
              <div className="min-w-0 flex-1 basis-[14rem]">
                <p className="break-words text-[13px] font-semibold text-board-text">{invitation.email}</p>
                <p className="text-xs text-[var(--sa-ink-2)]">{roleLabel(invitation.role)} · expires <InvitationExpiry value={invitation.expiresAt} /></p>
                <p className={`text-xs ${failed ? "text-[var(--sa-danger)]" : "text-[var(--sa-ink-3)]"}`}>{invitationDeliveryMessage(invitation)}</p>
              </div>
              <CopyInvitationLink invitation={invitation} />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label={`Actions for invitation to ${invitation.email}`} disabled={disabled} className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--sa-ink-3)] hover:bg-[var(--sa-surface-2)] hover:text-board-text disabled:opacity-40 max-lg:h-11 max-lg:w-11"><MoreHorizontal className="h-4 w-4" /></button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="schedule-a min-w-[200px]">
                  {failed ? <DropdownMenuItem onSelect={() => retry(invitation)}><RefreshCw className="h-3.5 w-3.5" />Retry email</DropdownMenuItem> : null}
                  <DropdownMenuItem disabled={invitation.delivery.state === "sending" || !invitation.role} onSelect={() => void sendAgain(invitation)}><Mail className="h-3.5 w-3.5" />Send again</DropdownMenuItem>
                  {cancel ? <DropdownMenuItem variant="destructive" onSelect={() => cancel(invitation)} aria-label={`Cancel invitation for ${invitation.email}`}><X className="h-3.5 w-3.5" />Cancel invitation</DropdownMenuItem> : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </article>
          );
        })}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {ConfirmDialogEl}
      <button
        type="button"
        className={control}
        onClick={() => setOpen((value) => !value)}
      >
        {open
          ? "Close invitation form"
          : dirty
            ? "Resume invitation"
            : "Invite Member"}
      </button>
      <form
        hidden={!open}
        className="space-y-3 rounded-xl border border-board-border bg-board-card p-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (disabled) return;
          const draft = { email: email.trim(), role, orgId };
          change({
            label: `Invite ${draft.email}`,
            write: (requestId, signal) =>
              inviteMember({ data: { ...draft, requestId }, signal }),
            apply: submitted,
          });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,auto)]">
          <div className="min-w-0 space-y-1">
            <label
              htmlFor={`${prefix}-email`}
              className="text-sm text-board-muted"
            >
              Member email
            </label>
            <input
              id={`${prefix}-email`}
              className={`${control} w-full bg-board-bg`}
              type="email"
              autoComplete="email"
              maxLength={254}
              required
              value={email}
              disabled={disabled}
              onChange={(event) => {
                setEmail(event.target.value);
                setReceipt(null);
              }}
            />
          </div>
          <div className="min-w-0 space-y-1">
            <label
              htmlFor={`${prefix}-role`}
              className="text-sm text-board-muted"
            >
              Invitation role
            </label>
            <select
              id={`${prefix}-role`}
              className={`${control} w-full bg-board-bg`}
              value={role}
              disabled={disabled}
              onChange={(event) => setRole(event.target.value)}
            >
              {ASSIGNABLE_ROLES.map((value) => (
                <option key={value} value={value}>
                  {ROLE_META[value].label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <button
          type="submit"
          className={`${control} bg-fire-500 text-black`}
          disabled={disabled || !email.trim()}
        >
          Create invitation
        </button>
        <p className="text-xs text-board-muted">
          The invitation and its email status appear below. Closing this form
          keeps your draft.
        </p>
      </form>
      {receipt && (
        <p
          role="status"
          className="rounded-lg border border-board-border p-3 text-sm text-board-text"
        >
          Invitation for{receipt.email}.{" "}
          {receipt.status === "pending"
            ? "See pending invitations below for current email status."
            : `Invitation ${receipt.status}.`}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-board-muted">
          Pending invitations
        </h2>
        <button
          type="button"
          className={control}
          disabled={disabled}
          onClick={refresh}
        >
          Refresh invitations
        </button>
      </div>
      {invitations.map((invitation) => (
        <article
          key={invitation.id}
          aria-label={`Invitation for ${invitation.email}`}
          className="space-y-3 rounded-xl border border-board-border bg-board-card p-3"
        >
          <div className="min-w-0">
            <p className="break-words text-sm font-medium text-board-text">
              {invitation.email}
            </p>
            <p className="text-xs text-board-muted">
              {Object.entries(ROLE_META).find(
                ([key]) => key === invitation.role,
              )?.[1].label ?? invitation.role}{" "}
              · expires <InvitationExpiry value={invitation.expiresAt} />
            </p>
          </div>
          <p className="text-sm text-board-muted">
            {invitationDeliveryMessage(invitation)}
          </p>
          <div className="flex flex-wrap items-start gap-2">
            <CopyInvitationLink invitation={invitation} />
            {invitation.delivery.retryable && (
              <button
                type="button"
                className={control}
                disabled={disabled}
                onClick={() => retry(invitation)}
              >
                Retry email
              </button>
            )}
            <button
              type="button"
              className={control}
              disabled={
                disabled ||
                invitation.delivery.state === "sending" ||
                !invitation.role
              }
              onClick={() => void sendAgain(invitation)}
            >
              Send again
            </button>
            {cancel && (
              <button
                type="button"
                className={control}
                disabled={disabled}
                onClick={() => cancel(invitation)}
                aria-label={`Cancel invitation for ${invitation.email}`}
              >
                Cancel invitation
              </button>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}
