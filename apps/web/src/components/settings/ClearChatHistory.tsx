import { plainFailure } from "@showpilot/shared/ui-feedback";
import { QuietActivity } from "@/components/ui/QuietActivity";
import { useState } from "react";
import {
  useMutation,
  useMutationState,
  useQueryClient,
} from "@tanstack/react-query";
import { clearChatHistory } from "@/lib/chat";
import {
  chatHistoryClearSchema,
  chatHistoryClearResultSchema,
  type ChatHistoryClear,
} from "@/lib/chat-history-clear-contract";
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

export function ClearChatHistory({
  orgId,
  orgName,
  userId,
  disabled = false,
}: {
  orgId: string;
  orgName: string;
  userId: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const client = useQueryClient();
  const mutationKey = ["clear-chat-history", orgId, userId];
  const history = useMutationState({
    filters: { mutationKey, exact: true },
    select: (mutation) => {
      const command = chatHistoryClearSchema.safeParse(
        mutation.state.variables,
      );
      const result = chatHistoryClearResultSchema.safeParse(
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
      latest.status === "error" ||
      latest.result?.rooms.some((room) => !room.cleared))
      ? latest.command
      : null;
  const mutation = useMutation({
    mutationKey,
    gcTime: Infinity,
    retry: false,
    networkMode: "always",
    mutationFn: async (command: ChatHistoryClear) => {
      const controller = new AbortController();
      try {
        return chatHistoryClearResultSchema.parse(
          await withOperationTimeout(
            clearChatHistory({ data: command, signal: controller.signal }),
            10_000,
            "Some chat rooms could not be cleared.",
          ),
        );
      } finally {
        controller.abort();
      }
    },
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
      aria-label="Clear chat history"
      className="flex flex-col gap-2 border-t border-[var(--sa-border)] pt-3 first:border-t-0 first:pt-0"
    >
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setName("");
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <div>
            <p className="text-[13px] font-semibold text-board-text">Clear chat history
            </p>
            <p className="mt-0.5 text-xs leading-[1.5] text-[var(--sa-ink-2)]">
              Remove message history from all ShowPilot chat rooms.
            </p>
          </div>
          <DialogTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              className="h-8 rounded-lg border border-[var(--sa-danger)]/30 bg-[var(--sa-danger)]/10 px-3 text-[13px] font-semibold text-[var(--sa-danger)] hover:bg-[var(--sa-danger)]/15 hover:text-[var(--sa-danger)] max-lg:h-11"
              disabled={disabled || Boolean(unfinished)}
            >
              Clear chat history
            </Button>
          </DialogTrigger>
        </div>
        <DialogContent
          showCloseButton={false}
          className="schedule-a max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto rounded-[14px] border-[var(--sa-border-strong)] bg-[var(--sa-surface)] text-board-text sm:max-w-[480px]"
        >
          <DialogHeader>
            <DialogTitle>Clear all chat history?</DialogTitle>
            <DialogDescription>
              This permanently removes message history from Production,
              Planning, and direct conversations in {orgName}. Uploaded files
              and connected chat services are unchanged. New messages sent after
              this request are kept.
            </DialogDescription>
          </DialogHeader>
          <label className="space-y-2 text-sm">
            Type the organization name:{" "}
            <strong className="break-words font-mono font-semibold text-[var(--sa-danger)]">{orgName}</strong>
            <input
              aria-label="Organization name to clear chat"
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
              className="min-h-11"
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
              className="min-h-11"
              disabled={name !== orgName || pending}
              onClick={() => {
                if (name !== orgName || unfinished) return;
                mutation.mutate({
                  orgId,
                  confirmName: name,
                  requestId: crypto.randomUUID(),
                });
                setOpen(false);
                setName("");
              }}
            >
              Permanently clear chat history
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
              : "Some chat rooms could not be cleared.") ?? "")}
          </p>
          {latest ? (
            null
          ) : null}
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => mutation.mutate(unfinished)}
          >
            Retry clearing chat history
          </Button>
        </div>
      ) : null}

    </section>
  );
}
