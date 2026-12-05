import type { TimecodeSourceType } from "@/types/timecode";
import type { TimecodePresentationSample } from "./timecode-presentation";

// The timecode block in the display header (canvas "Timecode block · states").
// Operator: a source and state line above the digits. Stage: digits only, plus
// "Held" when the number is not moving because of a fault.

export type TimecodeTone = "ink" | "ink2" | "ink3";

export interface TimecodeBlockView {
  /** Operator line, e.g. "MTC · Locked". */
  line: string;
  /** ok: green dot, neutral: grey dot, warn: amber triangle and words. */
  lineTone: "ok" | "neutral" | "warn";
  digitsTone: TimecodeTone;
  /** Show --:--:--:-- instead of a value. */
  dashes: boolean;
  /** Stage shows "Held" (amber): the one state stage must see. */
  stageHeld: boolean;
}

const SOURCE_LABEL: Record<TimecodeSourceType, string> = {
  mtc: "MTC",
  "ltc-bridge": "LTC",
  network: "Network",
  "internal-freerun": "Internal",
  "internal-rundown": "Internal",
};

/**
 * What the block shows for the latest sample. Null means draw nothing and let the
 * header close up: no timecode for the show, or the clock is idle.
 */
export function timecodeBlockView(
  sample: TimecodePresentationSample | null,
  { connected, stale }: { connected: boolean; stale: boolean },
): TimecodeBlockView | null {
  if (!sample) return null;
  const status = sample.signal?.status ?? (sample.running ? "live" : "paused");
  if (status === "idle") return null;
  const kind = sample.sourceKind;
  const source = kind ? SOURCE_LABEL[kind] : "Timecode";
  if (!connected) return { line: "Timecode unconfirmed", lineTone: "neutral", digitsTone: "ink3", dashes: false, stageHeld: false };
  if (stale || status === "timecode-lost" || status === "timecode-stalled") {
    return { line: `${source} · Signal lost · held`, lineTone: "warn", digitsTone: "ink3", dashes: false, stageHeld: true };
  }
  if (status === "format-mismatch") return { line: "Format mismatch · held", lineTone: "warn", digitsTone: "ink3", dashes: false, stageHeld: true };
  if (status === "waiting" || status === "midi-waiting") {
    return { line: `${source} · Waiting for timecode`, lineTone: "neutral", digitsTone: "ink3", dashes: true, stageHeld: false };
  }
  if (status === "paused" || status === "midi-stopped" || !sample.running) {
    return { line: `${source} · ${status === "midi-stopped" ? "Stopped" : "Paused"} · held`, lineTone: "neutral", digitsTone: "ink2", dashes: false, stageHeld: false };
  }
  if (kind === "internal-freerun" || kind === "internal-rundown") {
    return { line: `Internal · ${kind === "internal-freerun" ? "Free-run" : "Rundown"}`, lineTone: "neutral", digitsTone: "ink", dashes: false, stageHeld: false };
  }
  return { line: `${source} · Locked`, lineTone: "ok", digitsTone: "ink", dashes: false, stageHeld: false };
}
