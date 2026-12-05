// Chat cues and alerts on the operator display (canvas: "Display — Chat cues and
// alerts · operator only"). The chat relay sends a display only these minimal
// events, never other chat traffic, and never to a stage (kiosk) screen.

export type DisplayChatKind = "alert" | "cue";
export const DISPLAY_CHAT_KINDS: readonly DisplayChatKind[] = ["alert", "cue"];

/** How long a row stays on screen once shown. */
export const DISPLAY_CHAT_HOLD_MS: Record<DisplayChatKind, number> = { alert: 60_000, cue: 30_000 };
/** Rows on screen at once; the rest wait behind "+N more". */
export const DISPLAY_CHAT_MAX_ROWS = 2;
/** Handoff: text up to 200 characters on the display. */
const TEXT_LIMIT = 200;
const NAME_LIMIT = 60;

export interface DisplayChatEvent {
  id: string;
  kind: DisplayChatKind;
  text: string;
  senderName: string;
  timestamp: number;
}

export type DisplayChatFrame =
  | { type: "display-hydrate"; serverTime: number; events: DisplayChatEvent[] }
  | { type: "display-event"; event: DisplayChatEvent }
  | { type: "display-retract"; id: string };

interface ChatLike {
  id?: unknown;
  type?: unknown;
  text?: unknown;
  senderName?: unknown;
  timestamp?: unknown;
  roomId?: unknown;
  deletedAt?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Only alert/cue messages in the production room, stripped to what the screen shows. */
export function displayChatEvent(message: unknown, kinds: ReadonlySet<DisplayChatKind>): DisplayChatEvent | null {
  if (!isRecord(message)) return null;
  const value = message as ChatLike;
  if (value.type !== "alert" && value.type !== "cue") return null;
  if (!kinds.has(value.type)) return null;
  if (value.roomId !== undefined && value.roomId !== "production") return null;
  if (value.deletedAt !== undefined && value.deletedAt !== null) return null;
  if (typeof value.id !== "string" || !value.id || typeof value.timestamp !== "number" || !Number.isFinite(value.timestamp)) return null;
  const text = typeof value.text === "string" ? value.text.replace(/\s+/g, " ").trim().slice(0, TEXT_LIMIT) : "";
  if (!text) return null;
  const senderName = typeof value.senderName === "string" ? value.senderName.trim().slice(0, NAME_LIMIT) : "";
  return { id: value.id, kind: value.type, text, senderName, timestamp: value.timestamp };
}

/** Events still within their hold time, for a display that just connected. */
export function activeDisplayChatEvents(messages: readonly unknown[], kinds: ReadonlySet<DisplayChatKind>, now: number): DisplayChatEvent[] {
  return messages.flatMap((message) => {
    const event = displayChatEvent(message, kinds);
    return event && now - event.timestamp < DISPLAY_CHAT_HOLD_MS[event.kind] ? [event] : [];
  });
}

/**
 * Maps one chat relay broadcast to what a display may receive, or null.
 * Typing, read receipts, gateway status and ordinary messages never reach a display.
 */
export function displayChatFrame(raw: string, kinds: ReadonlySet<DisplayChatKind>, now: number): DisplayChatFrame | null {
  let frame: unknown;
  try { frame = JSON.parse(raw); } catch { return null; }
  if (!isRecord(frame)) return null;
  if (frame.type === "message") {
    const event = displayChatEvent(frame.message, kinds);
    return event ? { type: "display-event", event } : null;
  }
  if (frame.type === "message-edited" || frame.type === "message-deleted") {
    const message = frame.message;
    if (!isRecord(message) || typeof message.id !== "string") return null;
    const event = frame.type === "message-edited" ? displayChatEvent(message, kinds) : null;
    // An edit keeps a row up to date; a delete, or an edit that is no longer a cue
    // or alert, takes it off the screen. Unknown ids are ignored by the screen.
    return event ? { type: "display-event", event } : { type: "display-retract", id: message.id };
  }
  if (frame.type === "hydrate" && frame.historyCleared === true) {
    return { type: "display-hydrate", serverTime: now, events: [] };
  }
  return null;
}

export function parseDisplayChatFrame(raw: unknown): DisplayChatFrame | null {
  if (typeof raw !== "string") return null;
  let frame: unknown;
  try { frame = JSON.parse(raw); } catch { return null; }
  if (!isRecord(frame)) return null;
  const all = new Set(DISPLAY_CHAT_KINDS);
  if (frame.type === "display-event") {
    const event = displayChatEvent({ ...(isRecord(frame.event) ? frame.event : {}), type: isRecord(frame.event) ? frame.event.kind : undefined }, all);
    return event ? { type: "display-event", event } : null;
  }
  if (frame.type === "display-retract") return typeof frame.id === "string" ? { type: "display-retract", id: frame.id } : null;
  if (frame.type === "display-hydrate" && typeof frame.serverTime === "number" && Array.isArray(frame.events)) {
    const events = frame.events.flatMap((item) => {
      const event = isRecord(item) ? displayChatEvent({ ...item, type: item.kind }, all) : null;
      return event ? [event] : [];
    });
    return { type: "display-hydrate", serverTime: frame.serverTime, events };
  }
  return null;
}

/** A row on screen and how much of its hold time is left. */
export interface DisplayChatRow extends DisplayChatEvent {
  /** Hold time still to run; only counts down while the row is visible and connected. */
  remainingMs: number;
}

/** Alerts above cues, newest first inside each. */
export function orderDisplayChatRows<T extends DisplayChatEvent>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => (a.kind === b.kind ? b.timestamp - a.timestamp : a.kind === "alert" ? -1 : 1));
}

export function visibleDisplayChatRows<T extends DisplayChatEvent>(rows: readonly T[]): { visible: T[]; waiting: number } {
  const ordered = orderDisplayChatRows(rows);
  return { visible: ordered.slice(0, DISPLAY_CHAT_MAX_ROWS), waiting: Math.max(0, ordered.length - DISPLAY_CHAT_MAX_ROWS) };
}

/**
 * Advances the clock for rows on screen. Waiting rows and every row while the
 * screen is reconnecting keep their remaining time. Rows that run out are removed.
 */
export function tickDisplayChatRows(rows: readonly DisplayChatRow[], elapsedMs: number, connected: boolean): DisplayChatRow[] {
  if (!connected || elapsedMs <= 0) return [...rows];
  const shown = new Set(visibleDisplayChatRows(rows).visible.map((row) => row.id));
  return rows
    .map((row) => (shown.has(row.id) ? { ...row, remainingMs: row.remainingMs - elapsedMs } : row))
    .filter((row) => row.remainingMs > 0);
}

/** Applies one relay frame to the rows a screen holds. */
export function applyDisplayChatFrame(rows: readonly DisplayChatRow[], frame: DisplayChatFrame): DisplayChatRow[] {
  if (frame.type === "display-retract") return rows.filter((row) => row.id !== frame.id);
  if (frame.type === "display-event") {
    const existing = rows.find((row) => row.id === frame.event.id);
    if (existing) return rows.map((row) => (row.id === frame.event.id ? { ...frame.event, remainingMs: existing.remainingMs } : row));
    return [...rows, { ...frame.event, remainingMs: DISPLAY_CHAT_HOLD_MS[frame.event.kind] }];
  }
  // Hydration replaces the set with what the relay says is still active. A row
  // already on screen keeps its paused time; a new one gets what is left of its hold.
  return frame.events.map((event) => {
    const existing = rows.find((row) => row.id === event.id);
    const left = DISPLAY_CHAT_HOLD_MS[event.kind] - Math.max(0, frame.serverTime - event.timestamp);
    return { ...event, remainingMs: existing ? existing.remainingMs : left };
  }).filter((row) => row.remainingMs > 0);
}
