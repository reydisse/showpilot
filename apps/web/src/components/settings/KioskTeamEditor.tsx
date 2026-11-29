import { plainFailure } from "@showpilot/shared/ui-feedback";
import { QuietActivity } from "@/components/ui/QuietActivity";
import {
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useState, useSyncExternalStore } from "react";
import { writeKioskTeam, type AdminTeam } from "@/lib/kiosk-admin";
import {
  kioskTeamCommandSchema,
  kioskTeamResultSchema,
  type KioskTeamCommand,
} from "@/lib/kiosk-team-contract";
import { withOperationTimeout } from "@/lib/operation-timeout";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { MoreHorizontal, Plus } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
const COLORS = [
  ["Cyan", "#22d3ee"],
  ["Blue", "#3b82f6"],
  ["Purple", "#8b5cf6"],
  ["Pink", "#ec4899"],
  ["Red", "#f43f5e"],
  ["Amber", "#f59e0b"],
  ["Green", "#10b981"],
  ["Slate", "#64748b"],
] as const;
type Draft = { name: string; color: string };
type EditorState = {
  create: Draft;
  editing: (Draft & { id: string; revision: number }) | null;
  people: Record<string, string>;
};
const initial = (): EditorState => ({
  create: { name: "", color: COLORS[0][1] },
  editing: null,
  people: {},
});
const inputClass =
  "h-10 w-full min-w-0 rounded-lg border border-[var(--sa-border-strong)] bg-board-bg px-3 text-[13px] text-board-text outline-none placeholder:text-[var(--sa-ink-3)] focus:border-board-text/60 disabled:opacity-60 max-lg:h-11";
const secondaryClass =
  "inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--sa-border-strong)] bg-[var(--sa-surface-2)] px-3 text-[13px] font-medium text-board-text hover:bg-[var(--sa-surface-3)] disabled:opacity-40 max-lg:h-11";
const primaryClass =
  "inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-fire-500 px-3 text-[13px] font-semibold text-[#1a1300] hover:bg-fire-400 disabled:opacity-40 max-lg:h-11";
const quietClass =
  "inline-flex h-8 items-center justify-center rounded-lg px-2.5 text-[13px] font-medium text-[var(--sa-ink-2)] hover:bg-[var(--sa-surface-2)] hover:text-board-text disabled:opacity-40 max-lg:h-11";
const iconClass =
  "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--sa-ink-3)] hover:bg-[var(--sa-surface-2)] hover:text-board-text disabled:opacity-40 max-lg:h-11 max-lg:w-11";
function ColorPicker({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-1.5 text-[13px] font-medium text-board-text">{label}</legend>
      <div className="flex flex-wrap gap-1">
        {COLORS.map(([name, color]) => (
          <button
            key={color}
            type="button"
            className="flex h-10 w-8 items-center justify-center rounded-lg disabled:opacity-40 max-lg:h-11 max-lg:w-11"
            aria-label={name}
            aria-pressed={value === color}
            onClick={() => onChange(color)}
          >
            <span
              aria-hidden
              className={`h-6 w-6 rounded-md ${value === color ? "ring-2 ring-board-text ring-offset-2 ring-offset-[var(--sa-surface)]" : ""}`}
              style={{ background: color }}
            />
          </button>
        ))}
      </div>
    </fieldset>
  );
}
export function KioskTeamEditor({
  orgId,
  userId,
  teams,
  members,
  onChange,
  readFailed = false,
}: {
  orgId: string;
  userId: string;
  teams: AdminTeam[];
  members: { id: string; name: string; image: string | null }[];
  onChange: () => void;
  readFailed?: boolean;
}) {
  const client = useQueryClient();
  const draftKey = ["kiosk-team-editor", orgId, userId],
    mutationKey = ["kiosk-team-command", orgId, userId];
  const { data: storedDraft } = useQuery({
    queryKey: draftKey,
    queryFn: initial,
    initialData: initial,
    enabled: false,
    gcTime: Infinity,
  });
  // Subscribe synchronously for controlled inputs and acknowledgements from a
  // command that started in a previous editor mount.
  const subscribe = useCallback(
    (changed: () => void) => client.getQueryCache().subscribe(changed),
    [client],
  );
  const draft = useSyncExternalStore(
    subscribe,
    () => client.getQueryData<EditorState>(draftKey) ?? storedDraft,
    () => storedDraft,
  );
  const edit = (update: (previous: EditorState) => EditorState) =>
    client.setQueryData<EditorState>(draftKey, (previous) =>
      update(previous ?? initial()),
    );
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [confirming, setConfirming] = useState(false);
  const history = useMutationState({
    filters: { mutationKey, exact: true },
    select: (mutation) => {
      const command = kioskTeamCommandSchema.safeParse(
          mutation.state.variables,
        ),
        result = kioskTeamResultSchema.safeParse(mutation.state.data);
      return {
        status: mutation.state.status,
        command: command.success ? command.data : null,
        result: result.success ? result.data : null,
        error: mutation.state.error,
        at: mutation.state.submittedAt,
      };
    },
  });
  const latest = history.at(-1),
    pending = latest?.status === "pending";
  const unfinished =
    latest?.command && (pending || latest.status === "error")
      ? latest.command
      : null;
  const locked = Boolean(unfinished) || confirming;
  const disabled = locked || readFailed;
  const mutation = useMutation({
    mutationKey,
    retry: false,
    networkMode: "always",
    gcTime: Infinity,
    mutationFn: async (command: KioskTeamCommand) => {
      const controller = new AbortController();
      try {
        return kioskTeamResultSchema.parse(
          await withOperationTimeout(
            writeKioskTeam({ data: command, signal: controller.signal }),
            10_000,
            "This change needs attention.",
          ),
        );
      } finally {
        controller.abort();
      }
    },
    onSuccess: (result, command) => {
      if (result.outcome === "applied")
        edit((previous) => ({
          ...previous,
          create:
            command.action === "create" ? initial().create : previous.create,
          editing:
            (command.action === "update" || command.action === "delete") &&
            previous.editing?.id === command.id
              ? null
              : previous.editing,
          people:
            command.action === "set-member"
              ? { ...previous.people, [command.id]: "" }
              : previous.people,
        }));
      onChange();
    },
    onSettled: () => {
      for (const old of client
        .getMutationCache()
        .findAll({ mutationKey, exact: true }))
        if (old.state.status !== "pending")
          client.getMutationCache().remove(old);
    },
  });
  const send = (command: KioskTeamCommand) => {
    if (!disabled)
      mutation.mutate(
        command.action === "create" || command.action === "update"
          ? {
              ...command,
              name: command.name.trim(),
              color: command.color.trim(),
            }
          : command,
      );
  };
  const scope = () => ({ orgId, requestId: crypto.randomUUID() });
  const guarded = async (
    command: KioskTeamCommand,
    title: string,
    description: string,
    label: string,
  ) => {
    if (disabled) return;
    setConfirming(true);
    const accepted = await confirm({
      title,
      description,
      confirmLabel: label,
      variant: "warning",
    });
    setConfirming(false);
    if (accepted) mutation.mutate(command);
  };
  const discard = async () => {
    if (locked) return;
    if (
      await confirm({
        title: "Discard team edits?",
        description: "Your unsaved name and color changes will be discarded.",
        confirmLabel: "Discard edits",
        variant: "warning",
      })
    )
      edit((previous) => ({ ...previous, editing: null }));
  };
  return (
    <section aria-label="Kiosk org chart" className="flex flex-col gap-4">
      {ConfirmDialogEl}
      {pending ? (
        <QuietActivity label="Saving team…" />
      ) : null}
      {unfinished && !pending ? (
        <div role="alert" className="space-y-2 text-[13px] text-[var(--sa-warn)]">
          <p>
            {plainFailure((latest?.error instanceof Error
              ? latest.error.message
              : "This change needs attention.") ?? "")}{" "}
            Your draft is retained.
          </p>

          <Button
            className="min-h-11 h-auto whitespace-normal"
            variant="outline"
            onClick={() => mutation.mutate(unfinished)}
          >
            Retry team command
          </Button>
        </div>
      ) : null}
      {!unfinished && latest?.result ? (
        <p
          role={latest.result.outcome === "conflict" ? "alert" : "status"}
          className="text-sm text-board-muted"
        >
          {latest.result.outcome === "conflict"
            ? "The team or organization membership changed after you reviewed it. Your command was not applied. Review the current team before trying again."
            : ""}
        </p>
      ) : null}
      {!teams.length ? (
        <p className="rounded-xl border border-dashed border-[var(--sa-border-strong)] py-6 text-center text-[13px] text-[var(--sa-ink-2)]">
          No teams yet. Add one below to build the org chart.
        </p>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-2">
        {teams.map((team) => {
          const editing = draft.editing?.id === team.id ? draft.editing : null,
            available = members.filter(
              (person) => !team.members.some((m) => m.userId === person.id),
            );
          const selected = draft.people[team.id] ?? "",
            lead = team.members.find((person) => person.role === "lead");
          return (
            <article
              key={team.id}
              aria-label={`${team.name} team`}
              className="min-w-0 overflow-hidden rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)]"
            >
              <div className="flex items-center gap-2.5 border-b border-[var(--sa-border)] px-4 py-3">
                <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-[3px]" style={{ background: team.color }} />
                <h3 className="min-w-0 flex-1 break-words text-[13px] font-semibold text-board-text">{team.name}</h3>
                <span className="shrink-0 text-xs tabular-nums text-[var(--sa-ink-3)]">{team.members.length} {team.members.length === 1 ? "person" : "people"}</span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" aria-label={`Actions for ${team.name}`} disabled={disabled} className={iconClass}><MoreHorizontal className="h-4 w-4" /></button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="schedule-a min-w-[180px]">
                    <DropdownMenuItem disabled={Boolean(draft.editing)} onSelect={() =>
                      edit((previous) => ({
                        ...previous,
                        editing: { id: team.id, name: team.name, color: team.color, revision: team.revision },
                      }))}>Edit team</DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onSelect={() =>
                      void guarded(
                        { ...scope(), action: "delete", id: team.id, revision: team.revision },
                        `Delete ${team.name}?`,
                        `It disappears from kiosk org charts. People stay in the organization.`,
                        "Delete team",
                      )}>Delete team</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              {editing ? (
                <form
                  aria-label={`Edit ${team.name}`}
                  className="flex flex-col gap-3 border-b border-[var(--sa-border)] px-4 py-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    send({ ...scope(), action: "update", ...editing });
                  }}
                >
                  <label className="flex flex-col gap-1.5 text-[13px] font-medium text-board-text">
                    <span>Team name</span>
                    <input
                      className={inputClass}
                      maxLength={200}
                      required
                      value={editing.name}
                      disabled={disabled}
                      onChange={(e) =>
                        edit((previous) => ({
                          ...previous,
                          editing: { ...editing, name: e.target.value },
                        }))
                      }
                    />
                  </label>
                  <ColorPicker
                    label="Team color"
                    value={editing.color}
                    disabled={disabled}
                    onChange={(color) =>
                      edit((previous) => ({
                        ...previous,
                        editing: { ...editing, color },
                      }))
                    }
                  />
                  {editing.revision !== team.revision ? (
                    <div role="alert" className="space-y-2 text-[13px] text-[var(--sa-warn)]">
                      <p>
                        This team changed while you were editing. Your draft is
                        kept. Review the current name, color and membership
                        above before applying it.
                      </p>
                      <button
                        type="button"
                        className={secondaryClass}
                        disabled={disabled}
                        onClick={async () => {
                          if (
                            await confirm({
                              title: "Apply draft to the current team?",
                              description: `Keep your draft name and color, using the latest ${team.name} team revision.`,
                              confirmLabel: "Use reviewed team",
                              variant: "warning",
                            })
                          )
                            edit((previous) => ({
                              ...previous,
                              editing: { ...editing, revision: team.revision },
                            }));
                        }}
                      >
                        Review latest team
                      </button>
                    </div>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <button
                      className={primaryClass}
                      type="submit"
                      disabled={disabled || editing.revision !== team.revision || !editing.name.trim()}
                    >
                      Save team
                    </button>
                    <button className={quietClass} type="button" disabled={locked} onClick={() => void discard()}>
                      Cancel edits
                    </button>
                  </div>
                </form>
              ) : null}
              <ul>
                {team.members.map((person) => (
                  <li key={person.userId} className="flex min-h-11 items-center gap-2.5 border-b border-[var(--sa-border)] px-4 py-1.5 last:border-b-0">
                    <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--sa-surface-3)] text-[10px] font-semibold text-[var(--sa-ink-2)] max-sm:hidden">{person.name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("")}</span>
                    <span className="min-w-0 flex-1 break-words text-[13px] font-medium text-board-text">{person.name}</span>
                    {person.role === "lead" ? <span className="inline-flex h-5 items-center rounded-full border border-[var(--sa-border-strong)] px-2 text-xs text-[var(--sa-ink-2)]">Lead</span> : null}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button type="button" aria-label={`Actions for ${person.name} in ${team.name}`} disabled={disabled} className={iconClass}><MoreHorizontal className="h-4 w-4" /></button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="schedule-a min-w-[200px]">
                        <DropdownMenuItem onSelect={() =>
                          void guarded(
                            { ...scope(), action: "set-member", id: team.id, revision: team.revision, userId: person.userId, role: person.role === "lead" ? "member" : "lead" },
                            person.role === "lead" ? `Remove ${person.name} as lead?` : `Make ${person.name} lead?`,
                            person.role === "lead" ? "They remain a member of this kiosk team." : lead ? `${lead.name} will become a member. The team has one lead.` : "This makes them the kiosk team lead.",
                            person.role === "lead" ? "Make member" : "Make lead",
                          )}>{person.role === "lead" ? "Make member" : "Make lead"}</DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" aria-label={`Remove ${person.name} from kiosk team`} onSelect={() =>
                          void guarded(
                            { ...scope(), action: "remove-member", id: team.id, revision: team.revision, userId: person.userId },
                            `Remove ${person.name}?`,
                            `Remove them from ${team.name} on the kiosk org chart. Their organization account is kept.`,
                            "Remove member",
                          )}>Remove from team</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </li>
                ))}
              </ul>
              {available.length ? (
                <form
                  className="flex items-center gap-2 border-t border-[var(--sa-border)] px-4 py-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (selected)
                      send({ ...scope(), action: "set-member", id: team.id, revision: team.revision, userId: selected, role: "member" });
                  }}
                >
                  <label className="min-w-0 flex-1">
                    <span className="sr-only">Add member to {team.name}</span>
                    <select
                      className={inputClass}
                      disabled={disabled}
                      value={selected}
                      onChange={(e) =>
                        edit((previous) => ({
                          ...previous,
                          people: { ...previous.people, [team.id]: e.target.value },
                        }))
                      }
                    >
                      <option value="">Add a person</option>
                      {available.map((person) => (
                        <option key={person.id} value={person.id}>{person.name}</option>
                      ))}
                    </select>
                  </label>
                  <button type="submit" className={secondaryClass} disabled={disabled || !available.some((person) => person.id === selected)}>
                    Add member
                  </button>
                </form>
              ) : null}
            </article>
          );
        })}
        </div>
      )}
      <form
        aria-label="New kiosk team"
        className="flex flex-wrap items-end gap-x-4 gap-y-3 rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] px-5 py-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.create.name.trim())
            send({ ...scope(), action: "create", ...draft.create });
        }}
      >
        <label className="flex min-w-0 flex-1 basis-[12rem] flex-col gap-1.5 text-[13px] font-medium text-board-text">
          <span>New team name</span>
          <input
            className={inputClass}
            maxLength={200}
            required
            placeholder="Team name, e.g. Audio"
            value={draft.create.name}
            disabled={disabled}
            onChange={(e) =>
              edit((previous) => ({
                ...previous,
                create: { ...previous.create, name: e.target.value },
              }))
            }
          />
        </label>
        <ColorPicker
          label="Colour"
          value={draft.create.color}
          disabled={disabled}
          onChange={(color) =>
            edit((previous) => ({
              ...previous,
              create: { ...previous.create, color },
            }))
          }
        />
        <button
          type="submit"
          className={secondaryClass}
          disabled={disabled || !draft.create.name.trim()}
        >
          <Plus aria-hidden="true" className="h-3.5 w-3.5" />Add Team
        </button>
      </form>
    </section>
  );
}
