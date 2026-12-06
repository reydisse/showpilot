import type { RundownItem, RundownTimer } from "@/lib/mobile-api";

/** The Run screen turns amber at 1:30 left, the same threshold the stage display uses. */
export const ATTENTION_MS = 90_000;

export type RunPhase = "standby" | "playing" | "paused";
export type RunTone = "normal" | "attention" | "overtime";

export interface RunView {
  phase: RunPhase;
  current: RundownItem | null;
  /** The header (section) the current item sits under, for the "NOW · SECTION" label. */
  section: string | null;
  next: RundownItem | null;
  /** 1-based position of the current cue among playable items, and how many there are. */
  position: number;
  total: number;
  elapsedMs: number;
  /** Negative once the item runs over. */
  remainingMs: number;
  durationMs: number;
  progress: number;
  tone: RunTone;
  /** Milliseconds behind (positive) or ahead (negative) of the planned start; null when unknown. */
  driftMs: number | null;
}

const playable = (item: RundownItem) => item.type !== "header";

/**
 * Planned start of every item: its own scheduledStart when the server sends one, otherwise
 * the show start plus the durations before it. Headers take no time.
 */
export function plannedStarts(items: RundownItem[], showStart: string | null | undefined): Map<string, number> {
  const starts = new Map<string, number>();
  let cursor = showStart ? Date.parse(showStart) : NaN;
  for (const item of items) {
    const own = item.scheduledStart ? Date.parse(item.scheduledStart) : NaN;
    const start = Number.isFinite(own) ? own : cursor;
    if (Number.isFinite(start)) starts.set(item.id, start);
    if (Number.isFinite(start) && item.type !== "header") cursor = start + item.duration;
  }
  return starts;
}

export function runView(items: RundownItem[], timer: RundownTimer, elapsedMs: number, options: { showStart?: string | null; now?: number } = {}): RunView {
  const cues = items.filter(playable);
  const phase: RunPhase = timer.playback === "play" ? "playing" : timer.playback === "pause" ? "paused" : "standby";
  const currentIndex = items.findIndex((item) => item.id === timer.currentItemId);
  // Standby has no current cue, even if the relay still remembers the last one.
  const current = phase !== "standby" && currentIndex >= 0 && playable(items[currentIndex]!) ? items[currentIndex]! : null;
  let section: string | null = null;
  for (let index = current ? currentIndex : -1; index >= 0; index -= 1) {
    if (items[index]!.type === "header") {
      section = items[index]!.title;
      break;
    }
  }
  const next = current
    ? items.slice(currentIndex + 1).find(playable) ?? null
    : cues.find((item) => item.status !== "complete") ?? null;
  const durationMs = current?.duration ?? 0;
  const remainingMs = durationMs - elapsedMs;
  const tone: RunTone = !current || timer.mode === "clock"
    ? "normal"
    : remainingMs < 0 ? "overtime" : remainingMs <= ATTENTION_MS ? "attention" : "normal";
  const progress = durationMs > 0 ? Math.min(1, Math.max(0, elapsedMs / durationMs)) : 0;
  const planned = current ? plannedStarts(items, options.showStart).get(current.id) ?? NaN : NaN;
  // Late or early = when this cue will end against when it was planned to end.
  const now = options.now ?? Date.now();
  return {
    phase,
    current,
    section,
    next,
    position: current ? cues.indexOf(current) + 1 : 0,
    total: cues.length,
    elapsedMs,
    remainingMs,
    durationMs,
    progress,
    tone,
    // An overrunning cue ends no earlier than now, so overtime only ever adds lateness.
    driftMs: Number.isFinite(planned) && timer.mode !== "clock" ? now + Math.max(0, remainingMs) - (planned + durationMs) : null,
  };
}

/** m:ss, or h:mm:ss past an hour. Negative values get a leading minus sign (U+2212). */
export function clock(ms: number) {
  const negative = ms < 0;
  const total = Math.floor(Math.abs(ms) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const body = hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
    : `${minutes}:${String(seconds).padStart(2, "0")}`;
  return negative ? `−${body}` : body;
}

/** "+2:10 late", "0:45 early" or "On time" (within 15 seconds). */
export function driftLabel(driftMs: number | null) {
  if (driftMs === null) return "—";
  if (Math.abs(driftMs) < 15_000) return "On time";
  return driftMs > 0 ? `+${clock(driftMs)} late` : `${clock(-driftMs)} early`;
}
