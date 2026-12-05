import type { AutomationEvent, TimecodeDisplayState, TimecodeState } from "@/types/timecode";

/** Project internal timecode state to the intentionally public kiosk contract. */
export function projectTimecodeDisplayState(
  state: TimecodeState,
  serverTime = Date.now(),
  events: readonly AutomationEvent[] = [],
): TimecodeDisplayState {
  const failedCueCount = events.filter((event) => event.executionStatus === "failed").length;
  return {
    ...(state.showId ? { showId: state.showId, serviceDate: state.serviceDate } : {}),
    display: state.display,
    sourceKind: state.source,
    format: state.format,
    totalFrames: state.totalFrames,
    running: state.running,
    // lastFeedAt identifies the observed frame. A later lyrics/status broadcast
    // must not freshen it just because this message has a newer serverTime.
    ...(state.signal ? { signal: state.signal } : {}),
    serverTime,
    lyrics: state.lyrics,
    ...(state.namedTimers ? { namedTimers: { serverTime: state.namedTimers.serverTime,
      timers: state.namedTimers.timers.map(({ name, durationMs, endsAt }) => ({ name, durationMs, endsAt })),
    } } : {}),
    automation: { status: failedCueCount > 0 ? "failed" : "ok", failedCueCount },
  };
}
