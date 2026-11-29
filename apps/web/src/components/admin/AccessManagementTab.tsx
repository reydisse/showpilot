import { plainFailure } from "@showpilot/shared/ui-feedback";
import { workspaceCopy } from "@showpilot/shared";
import { useTerms as useWorkspaceTerms } from "@/components/workspace/WorkspaceProvider";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Clock3,
  KeyRound,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  ACCESS_CAPABILITIES,
  GRANTABLE_PERMISSIONS,
  getAccessCapability,
} from "@/lib/access-capabilities";
import {
  grantMemberAccess,
  revokeMemberAccess,
  retryAccessGrantNotification,
  type getAccessManagementSnapshot,
} from "@/lib/access-grants";
import { ROLE_META, normalizeRole } from "@/lib/permissions";
import { getPortableAvatarUrl } from "@/lib/avatar-image";

import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { tmEyebrow, tmPrimary, tmSecondary } from "@/components/dashboard/tm-a";
import {
  grantAccessSchema,
  accessWriteResultSchema,
  type AccessWriteResult,
} from "@/lib/access-write-contract";

type AccessSnapshot = Awaited<ReturnType<typeof getAccessManagementSnapshot>>;
type AccessAuthority = AccessSnapshot["authority"];
type ActiveGrant = AccessSnapshot["grants"][number];
export type AccessChange = {
  label: string;
  write: (requestId: string, signal: AbortSignal) => Promise<AccessWriteResult>;
  apply: (result: AccessWriteResult) => void;
};

function formatDate(value: string) {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function dutyWeekLabel(authority: AccessAuthority) {
  const end = new Date(`${authority.weekEndExclusive}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() - 1);
  return `${formatDate(authority.weekStart)} – ${formatDate(end.toISOString().slice(0, 10))}`;
}

function grantEndLabel(expiresOn: string) {
  const end = new Date(`${expiresOn}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() - 1);
  return formatDate(end.toISOString().slice(0, 10));
}

export function AccessManagementTab({
  orgId,
  currentUserId,
  authority,
  members,
  grants,
  notices,
  disabled,
  change,
  onDirtyChange,
  intro,
}: AccessSnapshot & {
  orgId: string;
  disabled: boolean;
  change: (change: AccessChange) => void;
  onDirtyChange: (dirty: boolean) => void;
  /** One-line description shown beside the Grant access button. */
  intro?: React.ReactNode;
}) {
  const workspaceTerms = useWorkspaceTerms();
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const grantButton = useRef<HTMLButtonElement>(null);
  const eligibleMembers = useMemo(
    () => members.filter((member) => member.userId !== currentUserId),
    [currentUserId, members],
  );
  const [showGrantForm, setShowGrantForm] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);
  const [reviewedWeek, setReviewedWeek] = useState(authority);
  const [userId, setUserId] = useState(eligibleMembers[0]?.userId ?? "");
  const [capability, setCapability] = useState<string>(
    ACCESS_CAPABILITIES[0].id,
  );
  const [customPermissions, setCustomPermissions] = useState<string[]>([]);
  const [duration, setDuration] = useState<"this-week" | "until-revoked">(
    "this-week",
  );
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [resultMessage, setResultMessage] = useState("");
  useEffect(() => {
    onDirtyChange(hasDraft);
  }, [hasDraft, onDirtyChange]);

  const grantsByMember = useMemo(() => {
    const grouped = new Map<string, ActiveGrant[]>();
    for (const grant of grants) {
      const current = grouped.get(grant.userId) ?? [];
      current.push(grant);
      grouped.set(grant.userId, current);
    }
    return grouped;
  }, [grants]);

  const closeForm = () => {
    setShowGrantForm(false);
    requestAnimationFrame(() => grantButton.current?.focus());
  };
  const resetForm = () => {
    closeForm();
    setHasDraft(false);
    setCapability(ACCESS_CAPABILITIES[0].id);
    setCustomPermissions([]);
    setDuration("this-week");
    setReason("");
    setError("");
  };
  const openForm = () => {
    if (!hasDraft) {
      setUserId(eligibleMembers[0]?.userId ?? "");
      setReviewedWeek(authority);
      setHasDraft(true);
    }
    setShowGrantForm(true);
  };
  const recordResult = (result: AccessWriteResult) => {
    setResultMessage(result.notification === "pending" ? "Member alerts could not be sent." : "");
  };
  const submitGrant = (event: React.FormEvent) => {
    event.preventDefault();
    if (disabled) return;
    const parsed = grantAccessSchema.safeParse({
      orgId,
      userId,
      capability,
      permissions: capability === "custom" ? customPermissions : [],
      duration,
      reason,
      expectedWeekStart: reviewedWeek.weekStart,
    });
    if (!parsed.success) {
      setError(
        "Choose a member, capability and valid permissions before granting access.",
      );
      return;
    }
    setError("");
    change({
      label: "Grant operational access",
      write: async (requestId, signal) =>
        accessWriteResultSchema.parse(
          await grantMemberAccess({
            data: { ...parsed.data, requestId },
            signal,
          }),
        ),
      apply: (result) => {
        recordResult(result);
        resetForm();
      },
    });
  };
  const revoke = async (grant: ActiveGrant) => {
    if (
      disabled ||
      !(await confirm({
        title: "Revoke access?",
        description: `${members.find((member) => member.userId === grant.userId)?.user.name ?? "This member"} will lose ${getAccessCapability(grant.capability)?.label ?? "custom operational"} access.`,
        confirmLabel: "Revoke access",
      }))
    )
      return;
    const data = {
      orgId,
      grantId: grant.id,
      expectedWeekStart: authority.weekStart,
    };
    change({
      label: "Revoke operational access",
      write: async (requestId, signal) =>
        accessWriteResultSchema.parse(
          await revokeMemberAccess({ data: { ...data, requestId }, signal }),
        ),
      apply: recordResult,
    });
  };
  const discard = async () => {
    if (
      disabled ||
      !(await confirm({
        title: "Discard access draft?",
        description: "Your unsaved access choices will be removed.",
        confirmLabel: "Discard draft",
      }))
    )
      return;
    resetForm();
  };

  if (!authority.canManage) return null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        {intro ? <p className="min-w-0 flex-1 basis-[18rem] text-[13px] leading-[1.55] text-[var(--sa-ink-2)]">{intro}</p> : <span />}
        {!showGrantForm ? (
        <button
          ref={grantButton}
          onClick={openForm}
          disabled={disabled || eligibleMembers.length === 0}
          className={tmPrimary}
        >
          <KeyRound className="h-3.5 w-3.5" />
          {hasDraft ? "Resume access draft" : "Grant access"}
        </button>
        ) : null}
      </div>
      {ConfirmDialogEl}
      {resultMessage && notices.length === 0 && (
        <p
          role="status"
          className="rounded-lg border border-[var(--sa-border)] px-3.5 py-2.5 text-[13px] text-board-text"
        >
          {resultMessage}
        </p>
      )}
      {notices.length > 0 && (
        <section
          aria-label="Pending access notifications"
          className="space-y-2 rounded-xl border border-[var(--sa-warn)]/30 bg-[var(--sa-warn)]/[0.06] p-3"
        >
          <h3 className="text-sm font-medium text-board-text">
            Access saved, member notifications pending
          </h3>
          {notices.map((notice) => (
            <div
              key={notice.requestId}
              className="flex flex-wrap items-center gap-3"
            >
              <p className="min-w-0 flex-1 text-sm text-board-muted">
                Member alerts could not be sent.
              </p>
              <button
                type="button"
                disabled={disabled}
                className={tmSecondary}
                onClick={() =>
                  change({
                    label: "Retry access notification",
                    write: async (_requestId, signal) =>
                      accessWriteResultSchema.parse(
                        await retryAccessGrantNotification({
                          data: { orgId, requestId: notice.requestId },
                          signal,
                        }),
                      ),
                    apply: recordResult,
                  })
                }
              >
                Retry notification
              </button>
            </div>
          ))}
        </section>
      )}
      <div className="rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] px-4 py-3.5">
        <div className="flex items-center gap-3">
          <div aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--sa-border-strong)] text-[var(--sa-ink-2)]">
            {authority.kind === "permanent" ? (
              <ShieldCheck className="h-4 w-4" />
            ) : (
              <Clock3 className="h-4 w-4" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-[13px] font-semibold text-board-text">
              {authority.kind === "permanent"
                ? "Permanent access authority"
                : "On-duty TM authority"}
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--sa-ink-2)]">
              {authority.kind === "permanent"
                ? "Owners and Admins can grant weekly or ongoing operational access at any time."
                : `You can grant and revoke operational access for this duty week: ${dutyWeekLabel(authority)}.`}
            </p>
          </div>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--sa-danger)]/30 bg-[var(--sa-danger)]/[0.06] px-3 py-2 text-[13px] text-[var(--sa-danger)]"
        >
          {plainFailure(error)}
        </div>
      ) : null}

      {showGrantForm ? (
        <form
          onSubmit={submitGrant}
          className="space-y-4 rounded-xl border border-[var(--sa-border-strong)] bg-[var(--sa-surface)] p-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-[15px] font-semibold text-board-text">
                Grant operational access
              </h3>
              <p className="mt-0.5 text-xs text-[var(--sa-ink-2)]">
                The member keeps their base role.
              </p>
            </div>
            <button
              type="button"
              onClick={closeForm}
              className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--sa-ink-3)] hover:bg-[var(--sa-surface-2)] hover:text-board-text focus-visible:ring-2 focus-visible:ring-fire-500 max-lg:h-11 max-lg:w-11"
              aria-label="Close grant form"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <fieldset
            disabled={disabled}
            className="space-y-4 disabled:opacity-60"
          >
            {reviewedWeek.weekStart !== authority.weekStart && (
              <p role="alert" className="text-sm text-amber-300">
                The duty week changed. This draft still applies to{" "}
                {dutyWeekLabel(reviewedWeek)}. Discard it and review a new grant
                for the current week.
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-[13px] font-medium text-board-text">
                Member
                <span className="relative block">
                  <select
                    value={userId}
                    onChange={(event) => setUserId(event.target.value)}
                    className="h-9 w-full appearance-none rounded-lg border border-[var(--sa-border-strong)] bg-board-bg px-3 pr-9 text-[13px] font-normal text-board-text outline-none focus-visible:ring-2 focus-visible:ring-fire-500 max-lg:h-11"
                  >
                    {eligibleMembers.map((member) => (
                      <option key={member.userId} value={member.userId}>
                        {member.user.name} ·{" "}
                        {ROLE_META[normalizeRole(member.role) ?? "member"]
                          ?.label ?? member.role}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--sa-ink-3)]" />
                </span>
              </label>

              <label className="space-y-1.5 text-[13px] font-medium text-board-text">
                Capability
                <span className="relative block">
                  <select
                    value={capability}
                    onChange={(event) => setCapability(event.target.value)}
                    className="h-9 w-full appearance-none rounded-lg border border-[var(--sa-border-strong)] bg-board-bg px-3 pr-9 text-[13px] font-normal text-board-text outline-none focus-visible:ring-2 focus-visible:ring-fire-500 max-lg:h-11"
                  >
                    {ACCESS_CAPABILITIES.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                    <option value="custom">Custom permissions…</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--sa-ink-3)]" />
                </span>
              </label>
            </div>

            <p className="rounded-lg bg-[var(--sa-surface-2)] px-3 py-2 text-xs leading-relaxed text-[var(--sa-ink-2)]">
              {capability === "custom"
                ? "Choose only the controls this person needs."
                : getAccessCapability(capability)?.description}
            </p>

            {capability === "custom" ? (
              <fieldset className="rounded-lg border border-[var(--sa-border)] p-3">
                <legend className="px-1 text-[13px] font-medium text-board-text">
                  Individual permissions
                </legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {GRANTABLE_PERMISSIONS.map((permission) => {
                    const checked = customPermissions.includes(permission);
                    const label = permission
                      .split(":")
                      .map((part) => part.replaceAll("_", " "))
                      .join(" · ");
                    return (
                      <label
                        key={permission}
                        className={`flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-[13px] capitalize max-lg:min-h-11 ${checked ? "border-board-text/50 bg-[var(--sa-surface-2)] text-board-text" : "border-[var(--sa-border-strong)] text-[var(--sa-ink-2)]"}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setCustomPermissions((items) =>
                              checked
                                ? items.filter((item) => item !== permission)
                                : [...items, permission],
                            )
                          }
                          className="accent-amber-500"
                        />
                        {label}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ) : null}

            {authority.kind === "permanent" ? (
              <fieldset className="space-y-2">
                <legend className="text-[13px] font-medium text-board-text">
                  Duration
                </legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      [
                        "this-week",
                        `This week · ${dutyWeekLabel(reviewedWeek)}`,
                      ],
                      ["until-revoked", "Until manually revoked"],
                    ] as const
                  ).map(([value, label]) => (
                    <label
                      key={value}
                      className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-[13px] max-lg:min-h-11 ${duration === value ? "border-board-text/50 bg-[var(--sa-surface-2)] text-board-text" : "border-[var(--sa-border-strong)] text-[var(--sa-ink-2)]"}`}
                    >
                      <input
                        type="radio"
                        name="duration"
                        value={value}
                        checked={duration === value}
                        onChange={() => setDuration(value)}
                        className="accent-amber-500"
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}

            <label className="block space-y-1.5 text-[13px] font-medium text-board-text">
              Reason{" "}
              <span className="font-normal text-[var(--sa-ink-3)]">
                (optional)
              </span>
              <input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={240}
                placeholder={workspaceCopy(
                  "e.g. Covering rundown for Sunday service",
                  workspaceTerms,
                )}
                className="h-9 w-full rounded-lg border border-[var(--sa-border-strong)] bg-board-bg px-3 text-[13px] font-normal text-board-text outline-none placeholder:text-[var(--sa-ink-3)] focus-visible:ring-2 focus-visible:ring-fire-500 max-lg:h-11"
              />
            </label>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => void discard()}
                className="inline-flex h-8 items-center rounded-lg px-3 text-[13px] font-medium text-[var(--sa-danger)] hover:bg-[var(--sa-danger)]/10 max-lg:h-11"
              >
                Discard draft
              </button>
              <button
                type="button"
                onClick={closeForm}
                className={tmSecondary}
              >
                Keep draft
              </button>
              <button
                type="submit"
                disabled={
                  disabled ||
                  !userId ||
                  (capability === "custom" && customPermissions.length === 0)
                }
                className={tmPrimary}
              >
                Grant access
              </button>
            </div>
          </fieldset>
        </form>
      ) : null}

      <div>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className={tmEyebrow}>
            Active grants
          </h3>
          <span className="text-xs tabular-nums text-[var(--sa-ink-3)]">
            {grants.length}
          </span>
        </div>

        <div className="space-y-3">
          {members.map((member) => {
            const memberGrants = grantsByMember.get(member.userId) ?? [];
            if (memberGrants.length === 0) return null;
            const avatarUrl = getPortableAvatarUrl(member.user.image);
            return (
              <div
                key={member.userId}
                className="overflow-hidden rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)]"
              >
                <div className="flex items-center gap-3 px-4 py-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--sa-surface-3)] text-[11px] font-semibold text-[var(--sa-ink-2)]">
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      member.user.name.charAt(0)
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-board-text">
                      {member.user.name}
                    </p>
                    <p className="truncate text-xs text-[var(--sa-ink-2)]">
                      {member.user.email}
                    </p>
                  </div>
                </div>

                <div>
                  {memberGrants.map((grant) => {
                    const definition = getAccessCapability(grant.capability);
                    return (
                      <div
                        key={grant.id}
                        className="flex flex-col gap-2 border-t border-[var(--sa-border)] py-2.5 pl-[60px] pr-4 sm:flex-row sm:items-center max-sm:pl-4"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[var(--sa-ok)]" />
                            <p className="truncate text-[13px] font-semibold text-board-text">
                              {definition?.label ??
                                (grant.capability === "custom"
                                  ? "Custom operational access"
                                  : grant.capability)}
                            </p>
                          </div>
                          <p className="mt-0.5 text-xs text-[var(--sa-ink-2)]">
                            {grant.expiresOn
                              ? `Active through ${grantEndLabel(grant.expiresOn)}`
                              : "Active until revoked"}{" "}
                            · granted by {grant.grantedBy.name}
                          </p>
                          {grant.reason ? (
                            <p className="mt-1 break-words text-xs text-[var(--sa-ink-3)]">
                              {grant.reason}
                            </p>
                          ) : null}
                        </div>
                        {grant.canRevoke ? (
                          <button
                            onClick={() => void revoke(grant)}
                            disabled={disabled}
                            className="inline-flex h-8 shrink-0 items-center rounded-lg border border-[var(--sa-danger)]/30 bg-[var(--sa-danger)]/10 px-3 text-[13px] font-medium text-[var(--sa-danger)] hover:bg-[var(--sa-danger)]/15 disabled:opacity-40 max-lg:h-11"
                          >
                            Revoke
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {grants.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--sa-border-strong)] px-4 py-10 text-center">
              <KeyRound aria-hidden="true" className="mx-auto h-5 w-5 text-[var(--sa-ink-3)]" />
              <p className="mt-3 text-[13px] font-semibold text-board-text">
                No custom access is active
              </p>
              <p className="mt-1 text-xs text-[var(--sa-ink-2)]">
                Members are using only their normal role permissions.
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
