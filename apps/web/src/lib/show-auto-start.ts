// "Start the show automatically" (Production Defaults). When the org setting is
// on, the show's relay starts its first item at the scheduled start time, from
// the server, once. It never starts a show that is already live or complete and
// never starts one retroactively.

export const AUTO_START_SETTING_KEY = "auto-start-show";
/** How far ahead the cron arms a show's relay. The cron runs every 5 minutes. */
export const AUTO_START_ARM_AHEAD_MS = 15 * 60_000;
/** A relay alarm that fires late still starts within this window, never after. */
export const AUTO_START_LATE_LIMIT_MS = 2 * 60_000;

export interface AutoStartRecord {
  orgId: string;
  showId: string;
  serviceDate: string;
  /** Scheduled start (epoch ms) the record was armed for. */
  startAt: number;
}

export type AutoStartDecision =
  | { kind: "wait" }
  | { kind: "rearm"; startAt: number }
  | { kind: "drop"; reason: "setting-off" | "start-changed" | "too-late" | "other-show" | "already-started" | "no-items" }
  | { kind: "start"; itemId: string };

interface DecisionInput {
  record: AutoStartRecord;
  now: number;
  settingOn: boolean;
  /** The show's current scheduled start from D1 (ISO), or null when it was cleared. */
  currentStart: string | null;
  relayShowId: string | null | undefined;
  currentItemId: string | null;
  items: ReadonlyArray<{ id: string; type: string; status: string }>;
}

export function autoStartDecision(input: DecisionInput): AutoStartDecision {
  const { record, now } = input;
  if (now < record.startAt) return { kind: "wait" };
  if (!input.settingOn) return { kind: "drop", reason: "setting-off" };
  const current = input.currentStart ? Date.parse(input.currentStart) : NaN;
  if (!Number.isFinite(current)) return { kind: "drop", reason: "start-changed" };
  if (current !== record.startAt) {
    // A later start re-arms; an earlier one that has already passed is never retroactive.
    return current > now ? { kind: "rearm", startAt: current } : { kind: "drop", reason: "start-changed" };
  }
  if (now - record.startAt > AUTO_START_LATE_LIMIT_MS) return { kind: "drop", reason: "too-late" };
  if (input.relayShowId && input.relayShowId !== record.showId) return { kind: "drop", reason: "other-show" };
  const playable = input.items.filter((item) => item.type !== "header");
  if (input.currentItemId || playable.some((item) => item.status === "complete" || item.status === "live"))
    return { kind: "drop", reason: "already-started" };
  const first = playable[0];
  if (!first) return { kind: "drop", reason: "no-items" };
  return { kind: "start", itemId: first.id };
}

/** Shows whose start is close enough to arm now: in the future, within the arm-ahead window. */
export function shouldArm(startIso: string | null, now: number): number | null {
  const start = startIso ? Date.parse(startIso) : NaN;
  if (!Number.isFinite(start) || start <= now || start - now > AUTO_START_ARM_AHEAD_MS) return null;
  return start;
}
