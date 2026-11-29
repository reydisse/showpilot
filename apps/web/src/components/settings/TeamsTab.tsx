import { useCallback } from "react";
import { Tv } from "lucide-react";
import { QuietActivity } from "@/components/ui/QuietActivity";
import { useOperatorRead } from "@/hooks/useOperatorRead";
import { ReadFailureNotice } from "@/components/layout/ReadFailureNotice";
import { getKioskTeams, type AdminTeam } from "@/lib/kiosk-admin";
import { KioskTeamEditor } from "./KioskTeamEditor";

/**
 * Team & Roles › Teams: the org chart kiosks display. Moved here from
 * Kiosk Displays because teams are people management; kiosks only show them.
 */
export function TeamsTab({ orgId, userId, members }: {
  orgId: string;
  userId: string;
  members: Array<{ user: { id: string; name: string; image: string | null } }>;
}) {
  const read = useCallback((signal: AbortSignal) => getKioskTeams({ data: { orgId }, signal }), [orgId]);
  const teamsRead = useOperatorRead<AdminTeam[] | null>({ key: orgId, initialValue: null, read, errorMessage: "Display teams could not be loaded." });
  return (
    <div className="schedule-a flex flex-col gap-4">
      <div className="flex items-center gap-3 rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] px-4 py-3 text-[13px] text-[var(--sa-ink-2)]">
        <Tv aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--sa-ink-3)]" />Teams appear on lobby and booth kiosks as your org chart. Leads are listed first.
      </div>
      <ReadFailureNotice error={teamsRead.error} refreshing={teamsRead.refreshing} retry={teamsRead.retry} label="Retry kiosk organization" />
      {teamsRead.value === null && !teamsRead.error ? <QuietActivity label="Loading kiosk organization…" /> : teamsRead.value === null ? null : (
        <KioskTeamEditor key={`${orgId}:${userId}`} orgId={orgId} userId={userId} teams={teamsRead.value}
          members={members.map((member) => ({ id: member.user.id, name: member.user.name, image: member.user.image }))}
          onChange={teamsRead.invalidate} readFailed={Boolean(teamsRead.error)} />
      )}
    </div>
  );
}
