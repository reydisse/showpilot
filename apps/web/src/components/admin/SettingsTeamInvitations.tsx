import { QuietActivity } from "@/components/ui/QuietActivity";
import { useCallback, useEffect, useState } from "react";
import { cancelInvitation, getOrgInvitations } from "@/lib/session";
import type { ReactNode } from "react";
import type { TeamInvitation } from "@/lib/team-invitation-contract";
import { useConfirmedWrite } from "@/hooks/useConfirmedWrite";
import { useOperatorRead } from "@/hooks/useOperatorRead";
import { ConfirmedWriteNotice } from "@/components/layout/ConfirmedWriteNotice";
import { ReadFailureNotice } from "@/components/layout/ReadFailureNotice";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { TeamInvitations, type InvitationChange } from "./TeamInvitations";

export function SettingsTeamInvitations({
  orgId,
  onDirtyChange,
  drawerOpen,
  onDrawerOpenChange,
  importPanel,
}: {
  orgId: string;
  onDirtyChange: (dirty: boolean) => void;
  drawerOpen: boolean;
  onDrawerOpenChange: (open: boolean) => void;
  importPanel?: ReactNode;
}) {
  const load = useCallback(
    (signal: AbortSignal) => getOrgInvitations({ data: { orgId }, signal }),
    [orgId],
  );
  const read = useOperatorRead<TeamInvitation[]>({
    key: orgId,
    initialValue: [],
    read: load,
    errorMessage:
      "Could not load invitation status. Retry before sending another invitation.",
  });
  const writes = useConfirmedWrite(orgId);
  const [draft, setDraft] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const locked = writes.state.status !== "idle";
  useEffect(() => {
    onDirtyChange(draft || locked);
  }, [draft, locked, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const change = (request: InvitationChange) => {
    void writes.start({
      ...request,
      apply: (result) => {
        request.apply(result);
        read.invalidate();
      },
      finish: async (_result, signal) => {
        const refreshed = await read.refresh();
        signal.throwIfAborted();
        if (!refreshed)
          throw new Error(
            "The invitation was saved, but its list could not be refreshed. Retry refresh without sending another email.",
          );
      },
    });
  };
  const review = async () => {
    if (reviewing || writes.state.status !== "failed") return;
    if (
      !(await confirm({
        title: "Review stored invitations?",
        description:
          "The previous request may have saved. Refresh invitations before discarding its exact retry. A running request may still finish later.",
        confirmLabel: "Review invitations",
        variant: "warning",
      }))
    )
      return;
    setReviewing(true);
    if (await read.refresh()) writes.discard();
    setReviewing(false);
  };
  const cancel = async (invitation: TeamInvitation) => {
    if (locked || !(await confirm({
      title: "Cancel invitation?",
      description: `Cancel the invitation for ${invitation.email}? They will no longer be able to join with this invitation.`,
      confirmLabel: "Cancel invitation",
      cancelLabel: "Keep invitation",
    }))) return;
    void writes.start({
      label: `Cancel invitation for ${invitation.email}`,
      write: (requestId, signal) => cancelInvitation({ data: { invitationId: invitation.id, requestId }, signal }),
      apply: () => read.invalidate(),
      finish: async (_result, signal) => {
        const refreshed = await read.refresh();
        signal.throwIfAborted();
        if (!refreshed) throw new Error("The invitation was cancelled, but the list could not be refreshed. Retry refresh.");
      },
    });
  };
  // One notice: inside the drawer while it is open, on the page otherwise.
  const notice = (
    <ConfirmedWriteNotice
      collectionLabel="team"
      state={writes.state}
      retry={() => void writes.retry()}
      review={() => void review()}
      reviewing={reviewing}
    />
  );
  return (
    <div className="flex flex-col gap-3">
      {ConfirmDialogEl}
      {drawerOpen ? null : notice}
      <ReadFailureNotice
        error={read.error}
        refreshing={read.refreshing}
        retry={read.retry}
        label="Retry invitations"
      />
      {read.refreshing && (
        <QuietActivity label="Refreshing invitations…" />
      )}
      <TeamInvitations
        orgId={orgId}
        invitations={read.value}
        disabled={
          locked || read.refreshing || !!read.error || read.confirmedAt === null
        }
        refresh={read.retry}
        change={change}
        onDirtyChange={setDraft}
        variant="a"
        drawerOpen={drawerOpen}
        onDrawerOpenChange={onDrawerOpenChange}
        importPanel={importPanel}
        drawerNotice={drawerOpen ? notice : null}
        cancel={(invitation) => void cancel(invitation)}
      />
    </div>
  );
}
