import { SettingRow, ToggleA } from "./settings-a";
import { plainFailure } from "@showpilot/shared/ui-feedback";
import { QuietActivity } from "@/components/ui/QuietActivity";
import type { NotificationCategory } from "@showpilot/shared";
import { useNotificationPreferences } from "@/hooks/useNotificationPreferences";

const copy: Record<
  NotificationCategory,
  { label: string; description: string }
> = {
  schedule: {
    label: "Schedule",
    description: "Assignments, duty reminders and responses",
  },
  incidents: { label: "Incidents", description: "Issues, replies and changes" },
  chat: { label: "Chat", description: "Messages, mentions and reactions" },
  reports: { label: "Reports", description: "Post-show note requests" },
  system: {
    label: "Admin and safety",
    description: "Workspace and safety reviews",
  },
};
const buttonClass =
  "min-h-11 rounded-lg border border-board-border px-3 text-sm text-board-text focus-visible:outline-2 focus-visible:outline-fire-500 disabled:opacity-50";
export function NotificationPreferences({
  orgId,
  userId,
}: {
  orgId: string;
  userId: string;
}) {
  const controls = useNotificationPreferences(orgId, userId);
  const { query, unfinished, result } = controls;
  return (
    <section aria-label="Your notification categories" className="schedule-a flex flex-col gap-2">
      <p className="text-[13px] leading-[1.55] text-[var(--sa-ink-2)]">
        These choices apply only to your account in this workspace. Everything
        stays in your inbox. The toggles control device alerts only; they also
        need device permission and the organization policy.
      </p>
      {query.isPending && !query.isError && (
        <QuietActivity label="Loading your alert choices…" />
      )}
      {query.isError && (
        <div role="alert" className="space-y-2 text-[13px] text-[var(--sa-warn)]">
          <p>
            Notification choices could not be refreshed.{" "}
            {plainFailure((query.error instanceof Error ? query.error.message : "Try again.") ?? "")}
          </p>
          <button
            className={buttonClass}
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Retry preferences refresh
          </button>
        </div>
      )}
      {unfinished?.status === "pending" && (
        <QuietActivity label="Saving your alert choice…" />
      )}
      {unfinished?.status === "error" && (
        <div role="alert" className="space-y-2 text-[13px] text-[var(--sa-warn)]">
          <p>
            Your alert change needs attention.{" "}
            {plainFailure((unfinished.error instanceof Error
              ? unfinished.error.message
              : "Check your connection.") ?? "")}{" "}
            </p>

          <button className={buttonClass} onClick={controls.retry}>
            Retry preference save
          </button>
        </div>
      )}
      {!unfinished && result && (
        <p role="status" className="text-xs text-[var(--sa-ink-2)]">
          {result.outcome === "applied"
            ? "Alert choice saved."
            : result.outcome === "conflict"
              ? "This choice changed elsewhere. The saved value is shown. Review it before changing it again."
              : "Your alert preference was changed elsewhere."}
        </p>
      )}
      <div className="flex flex-col">
        {query.data?.map((preference) => (
          <SettingRow
            key={preference.category}
            title={copy[preference.category].label}
            description={copy[preference.category].description}
            control={<ToggleA checked={preference.deviceAlerts} label={`${copy[preference.category].label} device alerts`} disabled={controls.locked} onChange={() => controls.change(preference)} />}
          />
        ))}
      </div>
    </section>
  );
}
