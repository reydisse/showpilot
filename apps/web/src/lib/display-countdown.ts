// What the timer display shows when no item is running, and how it counts down
// to the show's scheduled start. Pure functions so every phase is testable.

export type DisplayAudience = "operator" | "stage";

export type CountdownStep = "far" | "day" | "hour" | "minute" | "final";

export type IdlePhase =
  | { kind: "no-show" }
  | { kind: "complete" }
  | { kind: "between" }
  | { kind: "waiting" }
  | { kind: "countdown"; remainingMs: number; step: CountdownStep }
  /** Auto-start is on and the start time has passed; the server is starting the first item. */
  | { kind: "starting" }
  | { kind: "standing-by" }
  | { kind: "late"; lateMs: number };

/** Lateness is only shown after this grace period, and only to operators. */
export const LATE_GRACE_MS = 10_000;
/** Matches the relay's late limit for "Start the show automatically". */
export const AUTO_START_DISPLAY_WINDOW_MS = 2 * 60_000;

interface IdleInput {
  items: ReadonlyArray<{ type: string; status: string }>;
  scheduledStartTime?: string | null;
  /** Device clock corrected by the server offset. */
  now: number;
  audience: DisplayAudience;
  autoStart: boolean;
}

export function idlePhase({ items, scheduledStartTime, now, audience, autoStart }: IdleInput): IdlePhase {
  const playable = items.filter((item) => item.type !== "header");
  if (playable.length === 0) return { kind: "no-show" };
  const complete = playable.filter((item) => item.status === "complete").length;
  if (complete === playable.length) return { kind: "complete" };
  if (complete > 0) return { kind: "between" };
  const start = scheduledStartTime ? Date.parse(scheduledStartTime) : NaN;
  if (!Number.isFinite(start)) return { kind: "waiting" };
  const remainingMs = start - now;
  if (remainingMs > 0) return { kind: "countdown", remainingMs, step: countdownStep(remainingMs) };
  // The server starts the show within this window; after it, fall back to the normal rules.
  if (autoStart && remainingMs > -AUTO_START_DISPLAY_WINDOW_MS) return { kind: "starting" };
  if (remainingMs > -LATE_GRACE_MS || audience === "stage") return { kind: "standing-by" };
  return { kind: "late", lateMs: -remainingMs };
}

export function countdownStep(remainingMs: number): CountdownStep {
  if (remainingMs > 24 * 3_600_000) return "far";
  if (remainingMs > 3_600_000) return "day";
  if (remainingMs > 60_000) return "hour";
  if (remainingMs > 10_000) return "minute";
  return "final";
}

const pad = (value: number) => String(value).padStart(2, "0");

/** 6d 23h · 2:14:18 · 41:57 · 00:42 — rounded up so 0:00 is reached at the start time. */
export function formatCountdown(remainingMs: number, step: CountdownStep): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  if (step === "far") {
    const totalHours = Math.floor(totalSeconds / 3600);
    return `${Math.floor(totalHours / 24)}d ${totalHours % 24}h`;
  }
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

/** Lateness reads MM:SS, and H:MM:SS from one hour. */
export function formatLate(lateMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(lateMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

/** Share of the final minute still to run, for the draining bar. */
export function finalMinuteFraction(remainingMs: number): number {
  return Math.min(1, Math.max(0, remainingMs / 60_000));
}

/**
 * Server clock offset: the display trusts the server's time, so a wrong device
 * clock cannot shift the countdown. offset = receivedAt - serverTime.
 */
export function serverClockOffset(serverTime: number | undefined, receivedAt: number): number {
  if (typeof serverTime !== "number" || !Number.isFinite(serverTime)) return 0;
  const offset = receivedAt - serverTime;
  // Ignore absurd offsets (a cached or replayed payload) rather than jump the clock.
  return Math.abs(offset) > 24 * 3_600_000 ? 0 : offset;
}

/** "10:30 AM", plus the zone name when the display's clock is set to another zone. */
export function formatStartTime(iso: string, options: { clockFormat: "12hr" | "24hr"; orgTimezone?: string; withDate?: boolean }): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  const zone = options.orgTimezone || undefined;
  let deviceZone: string | undefined;
  try { deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { deviceZone = undefined; }
  const showZone = Boolean(zone && deviceZone && zone !== deviceZone);
  const format = (opts: Intl.DateTimeFormatOptions) => {
    try { return new Intl.DateTimeFormat("en-US", { ...opts, timeZone: zone }).format(date); }
    catch { return new Intl.DateTimeFormat("en-US", opts).format(date); }
  };
  const time = format({ hour: "numeric", minute: "2-digit", hour12: options.clockFormat === "12hr", ...(showZone ? { timeZoneName: "short" } : {}) });
  if (!options.withDate) return time;
  return `${format({ weekday: "long", month: "short", day: "numeric" })} · ${time}`;
}

/** "Sunday, Nov 29" from a YYYY-MM-DD service date, without shifting the day. */
export function formatServiceDate(serviceDate?: string | null): string {
  if (!serviceDate || !/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) return "";
  const [year, month, day] = serviceDate.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, month - 1, day)));
}

/**
 * One display, two modes, chosen by the pass (handoff, decided Nov 29):
 * 1. A kiosk token is always stage; no address parameter can raise it.
 * 2. output=clean (the desktop Confidence output window) is stage.
 * 3. A member pass is operator unless the address lowers it with view=stage.
 *    view=minimal retired into stage. Unknown view values fall back to the pass.
 */
export function displayMode(input: { audience: DisplayAudience; view: string | null; clean: boolean; lookAudience?: DisplayAudience | null }): DisplayAudience {
  if (input.audience === "stage") return "stage";
  if (input.view === "stage" || input.view === "minimal") return "stage";
  // 4. A member pass carrying a look follows the look's audience. A Desktop output
  //    (output=clean) can show an operator look; without a look it stays stage.
  if (input.lookAudience) return input.lookAudience;
  return input.clean ? "stage" : "operator";
}
