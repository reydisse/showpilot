import { Lock, X } from "lucide-react";
import { plainFailure } from "@showpilot/shared/ui-feedback";
import { QuietActivity } from "@/components/ui/QuietActivity";
import { useState } from "react";
import {
  useMutation,
  useMutationState,
  useQueryClient,
} from "@tanstack/react-query";
import { deleteOrganization } from "@/lib/org-deletion";
import {
  organizationDeletionSchema,
  organizationDeletionResultSchema,
  type OrganizationDeletion,
} from "@/lib/organization-deletion-contract";
import { withOperationTimeout } from "@/lib/operation-timeout";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export function DeleteOrganization({
  orgId,
  orgName,
  userId,
  disabled = false,
  onDeleted,
}: {
  orgId: string;
  orgName: string;
  userId: string;
  disabled?: boolean;
  onDeleted: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const client = useQueryClient();
  const mutationKey = ["delete-organization", orgId, userId];
  const history = useMutationState({
    filters: { mutationKey, exact: true },
    select: (mutation) => {
      const command = organizationDeletionSchema.safeParse(
        mutation.state.variables,
      );
      const result = organizationDeletionResultSchema.safeParse(
        mutation.state.data,
      );
      return {
        status: mutation.state.status,
        command: command.success ? command.data : null,
        result: result.success ? result.data : null,
        error: mutation.state.error,
        at: mutation.state.submittedAt,
      };
    },
  });
  const latest = history.at(-1);
  const pending = latest?.status === "pending";
  const unfinished =
    latest?.command &&
    (latest.status === "pending" ||
      latest.status === "error")
      ? latest.command
      : null;
  const mutation = useMutation({
    mutationKey,
    gcTime: Infinity,
    retry: false,
    networkMode: "always",
    mutationFn: async (command: OrganizationDeletion) => {
      const controller = new AbortController();
      try {
        return organizationDeletionResultSchema.parse(
          await withOperationTimeout(
            deleteOrganization({ data: command, signal: controller.signal }),
            20_000,
            "This change needs attention.",
          ),
        );
      } finally {
        controller.abort();
      }
    },
    onSuccess: () => withOperationTimeout(
      Promise.resolve().then(onDeleted),
      5_000,
      "The organization was deleted, but navigation did not finish. Retry to continue.",
    ),
    onSettled: () => {
      for (const item of client
        .getMutationCache()
        .findAll({ mutationKey, exact: true }))
        if (item.state.status !== "pending")
          client.getMutationCache().remove(item);
    },
  });
  return (
    <section
      aria-label="Delete organization"
      className="schedule-a flex flex-col gap-3 rounded-xl border border-[var(--sa-danger)]/35 bg-[var(--sa-danger)]/[0.04] px-5 py-5"
    >
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setName("");
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <div className="min-w-0 flex-1 basis-[18rem]">
            <p className="flex items-center gap-2 text-[15px] font-semibold text-board-text">Delete organization
              <span className="inline-flex h-6 items-center gap-1 rounded-full border border-[var(--sa-danger)]/40 px-2 text-xs font-medium text-[var(--sa-danger)]"><Lock aria-hidden="true" className="h-3 w-3" />Owner only</span>
            </p>
            <p className="mt-1 text-[13px] leading-[1.5] text-[var(--sa-ink-2)]">
              Permanently remove {orgName} and its shared data.
            </p>
            <ul className="mt-3 flex flex-col gap-1.5 text-[13px] text-[var(--sa-ink-2)]">
              {[
                <>Deletes all of {orgName}'s data: shows, rundowns, people and settings. <strong className="text-board-text">This can't be undone.</strong></>,
                "Everyone loses access, including all members and Bridge, kiosk and Companion keys.",
                "Cancels the Pro subscription in Stripe.",
              ].map((line, index) => <li key={index} className="flex items-start gap-2"><X aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--sa-danger)]" /><span>{line}</span></li>)}
            </ul>
          </div>
          <DialogTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              className="h-8 rounded-lg border border-[var(--sa-danger)]/30 bg-[var(--sa-danger)]/10 px-3 text-[13px] font-semibold text-[var(--sa-danger)] hover:bg-[var(--sa-danger)]/15 hover:text-[var(--sa-danger)] max-lg:h-11"
              disabled={disabled || Boolean(unfinished)}
            >
              Delete organization
            </Button>
          </DialogTrigger>
        </div>
        <DialogContent
          showCloseButton={false}
          className="schedule-a max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto rounded-[14px] border-[var(--sa-border-strong)] bg-[var(--sa-surface)] text-board-text sm:max-w-[480px]"
        >
          <DialogHeader>
            <DialogTitle>Delete this organization?</DialogTitle>
            <DialogDescription>
              This permanently deletes {orgName}, its shared data and uploaded files
              for everyone, and cancels its ShowPilot subscription. This cannot be
              undone. Your account and other organizations are kept. Only the owner
              can delete an organization, with a sign-in from the last 30 minutes.
            </DialogDescription>
          </DialogHeader>
          <label className="min-w-0 space-y-2 text-[13px] text-[var(--sa-ink-2)]">
            Type the organization name:{" "}
            <strong className="break-words font-mono font-semibold text-[var(--sa-danger)]">{orgName}</strong>
            <input
              aria-label="Organization name to delete organization"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="off"
              className="mt-2 h-10 w-full rounded-lg border border-[var(--sa-border-strong)] bg-board-bg px-3 font-mono text-[13px] outline-none focus:border-fire-500 max-lg:h-11"
            />
          </label>
          <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="h-auto min-h-11 min-w-0 whitespace-normal"
              onClick={() => {
                setOpen(false);
                setName("");
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="h-auto min-h-11 min-w-0 whitespace-normal"
              disabled={name !== orgName || pending}
              onClick={() => {
                if (name !== orgName || unfinished) return;
                mutation.mutate({
                  orgId,
                  confirmName: name,
                });
                setOpen(false);
                setName("");
              }}
            >
              Permanently delete organization
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {pending ? (
        <QuietActivity />
      ) : null}
      {unfinished && !pending ? (
        <div role="alert" className="space-y-2 text-[13px] text-[var(--sa-warn)]">
          <p>
            {plainFailure((latest?.error instanceof Error
              ? latest.error.message
              : "This change needs attention.") ?? "")}{" "}
            Retry continues cleanup for this organization. It does not affect your account or other organizations.
          </p>
          {latest ? (
            null
          ) : null}
          <Button
            type="button"
            variant="outline"
            className="h-auto min-h-11 min-w-0 whitespace-normal"
            onClick={() => mutation.mutate(unfinished)}
          >
            Retry organization deletion
          </Button>
        </div>
      ) : null}
      {!unfinished && latest?.result ? (
        <p role="status" className="text-sm text-board-muted">
          </p>
      ) : null}
    </section>
  );
}
