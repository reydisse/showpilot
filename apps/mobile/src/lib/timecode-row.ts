export type TimelineTagTone = "ok" | "warn" | "danger" | "strong" | "neutral";

interface EventLike {
  id: string;
  enabled: boolean;
  skipped?: boolean;
  fired?: boolean;
  executionStatus?: "scheduled" | "dispatching" | "acknowledged" | "failed";
}

/**
 * The tag on a timeline row. Failure and timing problems win over everything else,
 * then the cue's own state, then "Scheduled · next" for the one that fires next.
 */
export function timelineTag(event: EventLike, timing: "missed" | "overdue" | string | null | undefined, isNext: boolean): { label: string; tone: TimelineTagTone } {
  if (event.executionStatus === "failed") return { label: "Failed", tone: "danger" };
  if (timing === "missed") return { label: "Missed", tone: "warn" };
  if (timing === "overdue") return { label: "Overdue", tone: "warn" };
  if (event.executionStatus === "dispatching") return { label: "Sending", tone: "neutral" };
  if (!event.enabled) return { label: "Disabled", tone: "neutral" };
  if (event.skipped) return { label: "Skipped", tone: "neutral" };
  if (event.executionStatus === "acknowledged") return { label: "Acknowledged", tone: "ok" };
  if (event.fired) return { label: "Fired", tone: "ok" };
  if (isNext) return { label: "Scheduled · next", tone: "strong" };
  return { label: "Scheduled", tone: "neutral" };
}

/** Rows that show their actions without a tap: the next cue, failures and disabled cues. */
export function timelineRowOpen(event: EventLike, isNext: boolean, selected: boolean) {
  return selected || isNext || event.executionStatus === "failed" || !event.enabled;
}

/** HH:MM:SS;FF for drop-frame, HH:MM:SS:FF otherwise. */
export function timelineTimecode(time: { hours: number; minutes: number; seconds: number; frames: number }, dropFrame: "df" | "ndf") {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(time.hours)}:${pad(time.minutes)}:${pad(time.seconds)}${dropFrame === "df" ? ";" : ":"}${pad(time.frames)}`;
}
