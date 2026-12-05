import { NamedTimers } from "@/components/timers/NamedTimers";
import { ConfidenceLyricsControls } from "@/components/confidence/ConfidenceLyricsControls";
import type { NamedTimerSample } from "@/lib/named-timers";
import type { ReactNode } from "react";
import { RelaySequenceTracker } from "@showpilot/shared";
import { getRundownStateBySlug } from "@/lib/display-data";
import { getDisplayItemOwnersBySlug } from "@/lib/display-owners";
import { showEndEstimate, upcomingAfter } from "@/lib/display-show-end";
import { closeConfidenceOutputWindow, confidenceOutputReady } from "@/lib/confidence-output";
import { isDesktopRuntime } from "@/lib/desktop-runtime";
import { ConfidenceSlide, ConfidenceScreen, useConfidenceLayout } from "@/components/confidence/ConfidenceSlide";
import { CONFIDENCE_FONTS, DEFAULT_CONFIDENCE_LAYOUT } from "@/lib/confidence-layout";
import { secondaryTimerColor } from "@/lib/stage-timer-color";
import { applyLyricSizeSetting, chooseLyricFit, largestFittingSize } from "@/lib/lyrics-fit";
import { createFileRoute } from "@tanstack/react-router";
import { DisplayAccessGate, useDisplayAudience } from "@/components/display/DisplayAccessGate";
import { ChatEventBand, TimecodeBlock, ConnectingScreen, DISPLAY_TOKENS, DisplayControls, DisplayFooter, IdleMain, ItemTitle, LARGE_TIMER_SCALE, ProgressBar, fitNumerals, reservedFor, TimerShell, idleBadge, numeralSize, type Badge } from "@/components/display/TimerScreenA";
import { useDisplayChatEvents } from "@/hooks/useDisplayChatEvents";
import { DISPLAY_CHAT_MAX_ROWS } from "@/lib/display-chat-events";
import { EMPTY_LOOKS_DOC, findLook, lookChatKinds, lookShowsOwners, resolveLook, type DisplayLook, type DisplayLooksDoc } from "@/lib/display-looks";
import { displayMode, formatServiceDate, formatStartTime, idlePhase, serverClockOffset, type DisplayAudience, type IdlePhase } from "@/lib/display-countdown";
import { useState, useEffect, useRef, useCallback, useMemo, useLayoutEffect } from "react";
import { getDisplaySettingsBySlug, type DisplaySettingsBySlug } from "@/lib/settings";
import { formatClockFull, getTodayDateString, type ClockFormat } from "@/lib/utils";
import type { NativeTimerState } from "@/types/rundown";
import type { PPSlidePayload } from "@/lib/rundown";
import { elapsedAt, nextPlayableItem } from "@/lib/rundown-transport";
import { rebaseTimerToLocalClock } from "@/lib/rundown-clock";
import { useDisplayFullscreen } from "@/hooks/useDisplayFullscreen";
import type { LyricsDisplayState, TimecodeWsMessage } from "@/types/timecode";
import type { TimecodePresentationSample } from "@/lib/timecode-presentation";
import { TimecodeText } from "@/components/timecode/TimecodeDisplay";
import { decodeStageMessage } from "@showpilot/shared";
import {
  type RundownDisplayItem as KioskRundownItem,
  type RundownDisplayState as KioskRundownState,
} from "@/lib/rundown-display";

// ─── Server Functions ────────────────────────────────────────

// ─── Route ───────────────────────────────────────────────────

export const Route = createFileRoute("/timer/$orgSlug")({
  component: AuthorizedTimerPage,
});

function AuthorizedTimerPage() {
  const { orgSlug } = Route.useParams();
  return <DisplayAccessGate orgSlug={orgSlug} surface="timer"><TimerKioskPage /></DisplayAccessGate>;
}

// ─── Types ───────────────────────────────────────────────────

/** OnTime-style color phases */
type TimerPhase = "normal" | "alert" | "danger" | "overtime";

function localizeRundownState(state: KioskRundownState, receivedAt = Date.now()): KioskRundownState {
  return {
    ...state,
    timer: rebaseTimerToLocalClock(state.timer, receivedAt),
  };
}

// ─── Helpers ─────────────────────────────────────────────────

function formatDurationHHMMSS(ms: number): string {
  const negative = ms < 0;
  const abs = Math.abs(ms);
  const totalSeconds = Math.floor(abs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const prefix = negative ? "-" : "";
  if (hours > 0) {
    return `${prefix}${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${prefix}${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/** Show elapsed always reads HH:MM:SS (00:41:12). */
function formatElapsedClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(Math.floor(totalSeconds / 3600))}:${pad(Math.floor((totalSeconds % 3600) / 60))}:${pad(totalSeconds % 60)}`;
}

function formatDurationShort(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}



function computeElapsed(timer: NativeTimerState, now: number): number {
  // Preserve negative elapsed offsets: they represent time added beyond the
  // item's assigned duration. serverTime is intentionally not part of this
  // calculation because it changes on every relay broadcast.
  return elapsedAt(timer, now);
}

function computeRemaining(
  timer: NativeTimerState,
  currentItem: KioskRundownItem | null,
  now: number
): number {
  if (!currentItem) return 0;
  const elapsed = computeElapsed(timer, now);
  return currentItem.duration - elapsed;
}

/**
 * OnTime-style phase calculation:
 * - normal:  > 2 minutes remaining
 * - alert: <= 2 minutes remaining (amber)
 * - danger:  <= 30 seconds remaining (red, slow blink)
 * - overtime: negative remaining (red, fast blink)
 */
function getTimerPhase(remaining: number, playback: string): TimerPhase {
  if (playback === "stop") return "normal";
  if (remaining < 0) return "overtime";
  if (remaining <= 30_000) return "danger";
  if (remaining <= 120_000) return "alert";
  return "normal";
}

// ─── Phase Colors ────────────────────────────────────────────

const PHASE_COLORS: Record<TimerPhase, {
  timer: string;
  bg: string;
  accent: string;
  progressFill: string;
}> = {
  normal: {
    timer: "#ffffff",
    bg: "#0a0a0a",
    accent: "#ffc107",
    progressFill: "#ffffff",
  },
  alert: {
    timer: "#f59e0b",
    bg: "#0a0a0a",
    accent: "#f59e0b",
    progressFill: "#f59e0b",
  },
  danger: {
    timer: "#ef4444",
    bg: "#0a0a0a",
    accent: "#ef4444",
    progressFill: "#ef4444",
  },
  overtime: {
    timer: "#ef4444",
    bg: "#1a0000",
    accent: "#ef4444",
    progressFill: "#ef4444",
  },
};

// ─── Styles ──────────────────────────────────────────────────

const COLORS = {
  bg: "#0a0a0a",
  text: "#ffffff",
  muted: "#666666",
  accent: "#ffc107",
  danger: "#ef4444",
  alert: "#f59e0b",
  green: "#22c55e",
  progressBg: "#222222",
  barBg: "rgba(255,255,255,0.04)",
  nextBg: "rgba(255,255,255,0.03)",
} as const;

const TIMER_CSS = `
  html, body, #root {
    width: 100%;
    height: 100%;
    background: ${COLORS.bg};
    overflow: hidden;
    font-family: 'Inter', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    color: ${COLORS.text};
  }

  @keyframes blink-slow {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.3; }
  }

  @keyframes blink-fast {
    0%, 100% { opacity: 1; }
    35% { opacity: 0.25; }
    65% { opacity: 0.25; }
  }

  @keyframes blink-bg {
    0%, 100% { background-color: #1a0000; }
    50% { background-color: #300000; }
  }

  @keyframes pulse-glow {
    0%, 100% { text-shadow: 0 0 20px rgba(239, 68, 68, 0.3); }
    50% { text-shadow: 0 0 60px rgba(239, 68, 68, 0.8), 0 0 120px rgba(239, 68, 68, 0.4); }
  }

  @keyframes message-pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.7; }
  }

  @keyframes progress-sweep {
    0% { width: 0%; opacity: 0.5; }
    100% { opacity: 1; }
  }

  @keyframes lyrics-in {
    from { opacity: 0; transform: translateY(10px); }
    to { opacity: 1; transform: translateY(0); }
  }

  .phase-normal {}
  .phase-alert { animation: none; }
  .phase-danger { animation: blink-slow 1s ease-in-out infinite; }
  .phase-overtime { animation: blink-fast 1.4s ease-in-out infinite; }

  .bg-overtime { animation: blink-bg 1.8s ease-in-out infinite; }

  .glow-overtime { animation: pulse-glow 1.8s ease-in-out infinite; }

  .message-bar { animation: message-pulse 2s ease-in-out infinite; }

  @media (prefers-reduced-motion: reduce) {
    .phase-danger, .phase-overtime, .bg-overtime, .glow-overtime, .message-bar {
      animation: none;
    }
    .bg-overtime { background-color: #1a0000; }
    .glow-overtime { text-shadow: 0 0 20px rgba(239, 68, 68, 0.3); }
  }
`;

// ─── Main Component ──────────────────────────────────────────

function TimerKioskPage() {
  const { orgSlug } = Route.useParams();

  // view= can only lower a member pass to stage mode (see displayMode).
  const viewParam = useMemo(() => typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("view"), []);
  // The link carries its look (look=); a link without one uses the org default for its mode.
  const lookParam = useMemo(() => typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("look"), []);

  const [state, setState] = useState<KioskRundownState | null>(null);
  // Server clock offset, so a wrong device clock cannot shift the countdown.
  const [clockOffset, setClockOffset] = useState(0);
  const acceptState = useCallback((next: KioskRundownState) => {
    const receivedAt = Date.now();
    setClockOffset(serverClockOffset(next.timer?.serverTime, receivedAt));
    setState(localizeRundownState(next, receivedAt));
  }, []);
  const audience = useDisplayAudience();
  const [autoStartShow, setAutoStartShow] = useState(false);
  const [showMeta, setShowMeta] = useState<{ id: string; name: string; start: string | null }>({ id: "", name: "", start: null });
  // Settings › Looks. Until the first poll, the built-in look for the mode is drawn and no chat connects.
  const [looks, setLooks] = useState<DisplayLooksDoc>(EMPTY_LOOKS_DOC);
  const [looksLoaded, setLooksLoaded] = useState(false);
  const [stageMessage, setStageMessage] = useState("");
  const [messagePriority, setMessagePriority] = useState(false);
  const [messageProminent, setMessageProminent] = useState(false);
  const lastStageMessageRef = useRef("");
  const messageProminentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [confidenceLayout, setConfidenceLayout] = useState(DEFAULT_CONFIDENCE_LAYOUT);
  const [cleanOutput, setCleanOutput] = useState(false);
  useEffect(() => { setCleanOutput(new URLSearchParams(window.location.search).get("output") === "clean"); }, []);
  const [ppSlide, setPpSlide] = useState<PPSlidePayload | null>(null);
  const [namedTimers, setNamedTimers] = useState<NamedTimerSample | null>(null);
  const [requestedTimer, setRequestedTimer] = useState<string | null>(null);
  const [pinnedTimerShow, setPinnedTimerShow] = useState<string | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setRequestedTimer(params.get("namedTimer"));
    setPinnedTimerShow(params.get("namedTimer") ? params.get("showId") : null);
  }, []);
  const [lyrics, setLyrics] = useState<LyricsDisplayState | null>(null);
  const [lyricsTimecode, setLyricsTimecode] = useState<TimecodePresentationSample | null>(null);
  const [timecodeConnected, setTimecodeConnected] = useState(false);
  const [connected, setConnected] = useState(true);
  const [now, setNow] = useState(Date.now());
  const [clockFormat, setClockFormat] = useState<ClockFormat>("12hr");
  const [timezoneDisplay, setTimezoneDisplay] = useState<DisplaySettingsBySlug["timezoneDisplay"]>("local");
  const [orgTimezone, setOrgTimezone] = useState("");
  const [overtimeBehavior, setOvertimeBehavior] = useState<DisplaySettingsBySlug["overtimeBehavior"]>("flash");
  const { isFullscreen, toggleFullscreen } = useDisplayFullscreen();
  const serviceDate = useRef(getTodayDateString());
  const [relayServiceDate, setRelayServiceDate] = useState(serviceDate.current);
  const [relayShowId, setRelayShowId] = useState("");
  useEffect(() => {
    if (!cleanOutput || !isDesktopRuntime()) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") void closeConfidenceOutputWindow().catch(() => {}); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [cleanOutput]);
  const hasOutputData = requestedTimer ? namedTimers !== null : state !== null;
  useEffect(() => {
    if (!cleanOutput || !hasOutputData || !isDesktopRuntime()) return;
    // Wait for the clean layout to paint before the native engine captures it.
    const timer = setTimeout(() => { void confidenceOutputReady().catch(() => {}); }, 200);
    return () => clearTimeout(timer);
  }, [cleanOutput, hasOutputData]);
  const hasActiveServiceDateRef = useRef(false);
  const lastTodayRef = useRef(serviceDate.current);

  const applyStageMessage = useCallback((raw: string) => {
    const { text: message, priority } = decodeStageMessage(raw);
    const changed = raw !== lastStageMessageRef.current;
    lastStageMessageRef.current = raw;
    setStageMessage(message);
    setMessagePriority(priority);

    if (!message || priority) {
      if (messageProminentTimerRef.current) clearTimeout(messageProminentTimerRef.current);
      setMessageProminent(false);
      return;
    }
    // A normal message gets the operator's attention first, then yields
    // the screen back to the timer while remaining visible at the top.
    if (!changed) return;
    if (messageProminentTimerRef.current) clearTimeout(messageProminentTimerRef.current);
    setMessageProminent(true);
    messageProminentTimerRef.current = setTimeout(() => setMessageProminent(false), 5000);
  }, []);

  useEffect(() => () => {
    if (messageProminentTimerRef.current) clearTimeout(messageProminentTimerRef.current);
  }, []);

  const resolvedOrgTimezoneDate = useMemo(() => getTodayDateString(orgTimezone || undefined), [orgTimezone]);

  // Keep the display attached to the active show. A production manager can
  // switch between two shows on the same date while this kiosk remains open.
  useEffect(() => {
    let active = true;
    let refreshing = false;
    const refreshDisplayTarget = async () => {
      if ((!cleanOutput && document.visibilityState !== "visible") || refreshing) return;
      refreshing = true;
      try {
        const settings = await getDisplaySettingsBySlug({ data: { orgSlug } });
        if (!active) return;
        setConfidenceLayout(previous => JSON.stringify(previous) === JSON.stringify(settings.confidenceLayout) ? previous : settings.confidenceLayout);
        setClockFormat(settings.clockFormat);
        setTimezoneDisplay(settings.timezoneDisplay);
        setOrgTimezone(settings.orgTimezone);
        setOvertimeBehavior(settings.overtimeBehavior);
        setAutoStartShow(settings.autoStartShow === true);
        const nextLooks = settings.looks ?? EMPTY_LOOKS_DOC;
        setLooks((previous) => JSON.stringify(previous) === JSON.stringify(nextLooks) ? previous : nextLooks);
        setLooksLoaded(true);
        setShowMeta((previous) => previous.id === settings.activeShowId && previous.name === settings.activeShowName && previous.start === settings.activeShowStartTime
          ? previous
          : { id: settings.activeShowId, name: settings.activeShowName ?? "", start: settings.activeShowStartTime ?? null });
        const orgToday = getTodayDateString(settings.orgTimezone || undefined);
        const activeDate = settings.rundownServiceDate || orgToday;
        hasActiveServiceDateRef.current = Boolean(settings.activeServiceDate) || activeDate !== orgToday;
        serviceDate.current = activeDate;
        lastTodayRef.current = orgToday;
        setRelayServiceDate(activeDate);
        setRelayShowId(settings.activeShowId);
      } catch {
        // Keep the last known display target during a temporary outage.
      } finally {
        refreshing = false;
      }
    };
    void refreshDisplayTarget();
    const interval = window.setInterval(refreshDisplayTarget, 5_000);
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refreshDisplayTarget();
    };
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [orgSlug, cleanOutput]);

  // Real-time sync via RundownRelay DO WebSocket
  const wsRef = useRef<WebSocket | null>(null);
  const wsConnectedRef = useRef(false);

  useEffect(() => {
    let disposed = false;
    let activeSocket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let reconnectAttempts = 0;
    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    const query = new URLSearchParams({ serviceDate: relayServiceDate });
    query.set("display", "1");
    if (relayShowId) query.set("showId", relayShowId);
    const url = `${protocol}://${window.location.host}/api/rundown/${orgSlug}/ws?${query.toString()}`;

    const clearPing = () => {
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
    };

    const clearReconnect = () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed || reconnectTimer) return;
      const delay = Math.min(1000 * 2 ** reconnectAttempts, 30000);
      reconnectAttempts = Math.min(reconnectAttempts + 1, 6);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connectWS();
      }, delay);
    };

    function connectWS() {
      if (disposed) return;
      if (
        activeSocket?.readyState === WebSocket.OPEN ||
        activeSocket?.readyState === WebSocket.CONNECTING
      ) {
        return;
      }

      const ws = new WebSocket(url);
      activeSocket = ws;
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed || activeSocket !== ws || wsRef.current !== ws) return;
        reconnectAttempts = 0;
        wsConnectedRef.current = true;
        setConnected(true);
        clearPing();
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        if (disposed || activeSocket !== ws || wsRef.current !== ws) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "hydrate" || msg.type === "state") {
            const s = msg.state;
            // Always accept DO state — it is the source of truth
            // Empty items is valid (e.g. after clearing rundown)
            if (s.items) {
              acceptState(s);
              setConnected(true);
            }
            if (s.ppSlide !== undefined) {
              setPpSlide(s.ppSlide);
            }
            // Stage message is now in DO state — real-time delivery
            if (Object.prototype.hasOwnProperty.call(s, "stageMessage")) {
              const raw = typeof s.stageMessage === "string" ? s.stageMessage : "";
              applyStageMessage(raw);
            }
          }
        } catch {}
      };

      ws.onclose = () => {
        if (disposed || activeSocket !== ws) return;
        activeSocket = null;
        if (wsRef.current === ws) wsRef.current = null;
        wsConnectedRef.current = false;
        clearPing();
        scheduleReconnect();
      };

      ws.onerror = () => {};
    }

    connectWS();

    return () => {
      disposed = true;
      clearReconnect();
      clearPing();
      if (wsRef.current === activeSocket) wsRef.current = null;
      activeSocket?.close();
      activeSocket = null;
      wsConnectedRef.current = false;
    };
  }, [acceptState, applyStageMessage, orgSlug, relayServiceDate, relayShowId]);

  const timecodeShowId = pinnedTimerShow ?? relayShowId;
  useEffect(() => {
    setLyrics(null); setLyricsTimecode(null); setNamedTimers(null); setTimecodeConnected(false);
    if (!timecodeShowId) return;
    let disposed = false;
    const sequence = new RelaySequenceTracker();
    let socket: WebSocket | null = null;
    let reconnect: ReturnType<typeof setTimeout> | null = null;
    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(`${protocol}://${window.location.host}/api/timecode/${encodeURIComponent(orgSlug)}/ws?display=1&showId=${encodeURIComponent(timecodeShowId)}`);
      const current = socket;
      let hydrateTimeout: ReturnType<typeof setTimeout> | undefined;
      const awaitHydrate = () => { clearTimeout(hydrateTimeout); hydrateTimeout = setTimeout(() => current.close(), 5000); };
      socket.onopen = awaitHydrate;
      socket.onmessage = (event) => {
        if (disposed || socket !== current) return;
        try {
          const message = JSON.parse(event.data) as TimecodeWsMessage;
          if (message.type === "hydrate") { clearTimeout(hydrateTimeout); sequence.snapshot(message); }
          else {
            const decision = sequence.delta(message);
            if (decision === "refresh") { setTimecodeConnected(false); awaitHydrate(); current.send(JSON.stringify({ type: "sync", lastSeenSequence: sequence.lastSeenSequence } satisfies TimecodeWsMessage)); }
            if (decision !== "apply") return;
          }
          if (message.type === "hydrate" || message.type === "tc-update") {
            if (message.state.showId !== timecodeShowId) { current.close(); return; }
            if (message.type === "hydrate") setTimecodeConnected(true);
            setLyrics(message.state.lyrics ?? null);
            setLyricsTimecode(message.state);
            setNamedTimers(message.state.namedTimers ?? null);
          }
          else if (message.type === "lyrics-update") setLyrics(message.lyrics);
          else if (message.type === "lyrics-clear") setLyrics(null);
        } catch {}
      };
      socket.onclose = () => {
        clearTimeout(hydrateTimeout);
        if (!disposed && socket === current) { setTimecodeConnected(false); sequence.disconnect(); reconnect = setTimeout(connect, 2_000); }
      };
      socket.onerror = () => current.close();
    };
    connect();
    return () => { disposed = true; if (reconnect) clearTimeout(reconnect); socket?.close(); };
  }, [orgSlug, timecodeShowId]);

  // Fallback poll for messages + PP slide (not in DO yet) — slower rate
  const poll = useCallback(async () => {
    if ((!cleanOutput && document.visibilityState !== "visible") || wsConnectedRef.current) return;
    try {
      const result = await getRundownStateBySlug({
        data: { orgSlug, serviceDate: serviceDate.current, showId: relayShowId || undefined },
      });
      if (result) {
        // The poll is strictly a fallback. Once the relay is connected it
        // is newer than D1 (the relay update and persistence are separate
        // requests), so applying a poll response here can resurrect stale
        // state and, most visibly, erase a kiosk message seconds after it
        // arrived.
        if (!wsConnectedRef.current) {
          acceptState(result.state);
          applyStageMessage(result.message);
          setPpSlide(result.ppSlide);
          setConnected(true);
        }
      }
    } catch {
      if (!wsConnectedRef.current) setConnected(false);
    }
  }, [acceptState, applyStageMessage, orgSlug, relayShowId, cleanOutput]);

  useEffect(() => {
    if (hasActiveServiceDateRef.current) return;
    const next = resolvedOrgTimezoneDate;
    if (serviceDate.current !== next) {
      serviceDate.current = next;
      setRelayServiceDate(next);
      lastTodayRef.current = next;
      if (!wsConnectedRef.current) {
        void poll();
      }
    }
  }, [poll, resolvedOrgTimezoneDate]);

  useEffect(() => {
    void poll();
    const interval = setInterval(poll, 5000); // WS handles real-time; poll is fallback only
    const pollWhenVisible = () => {
      if (document.visibilityState === "visible") void poll();
    };
    document.addEventListener("visibilitychange", pollWhenVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", pollWhenVisible);
    };
  }, [poll]);

  useEffect(() => {
    const interval = setInterval(() => {
      const nextToday = resolvedOrgTimezoneDate;
      const lastToday = lastTodayRef.current;

      if (nextToday === lastToday) {
        return;
      }

      lastTodayRef.current = nextToday;
      if (serviceDate.current !== lastToday) {
        return;
      }

      serviceDate.current = nextToday;
      setRelayServiceDate(nextToday);
      if (!wsConnectedRef.current) {
        void poll();
      }
    }, 30000);

    return () => clearInterval(interval);
  }, [poll, resolvedOrgTimezoneDate]);

  // A tenth-second cadence keeps the timer visually responsive without
  // rerendering this full-screen display on every animation frame.
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(interval);
  }, []);

  // Derived state
  const items = state?.items ?? [];
  const timer = state?.timer ?? null;

  const currentItem = useMemo(() => {
    if (!timer?.currentItemId) return null;
    return items.find((i) => i.id === timer.currentItemId) ?? null;
  }, [items, timer?.currentItemId]);

  const nextItem = useMemo(() => {
    return nextPlayableItem(items, timer?.currentItemId ?? null);
  }, [items, timer?.currentItemId]);

  const elapsed = timer ? computeElapsed(timer, now) : 0;
  const remaining = timer ? computeRemaining(timer, currentItem, now) : 0;
  const phase = timer ? getTimerPhase(remaining, timer.playback) : "normal";
  const phaseColors = PHASE_COLORS[phase];

  // Progress percentage — computed at 60fps from RAF-driven `now`
  const progress = currentItem && currentItem.duration > 0 && timer?.mode !== "clock"
    ? Math.min(100, (elapsed / currentItem.duration) * 100)
    : 0;

  const displayTime = useMemo(() => {
    if (!timer) return "00:00";
    if (timer.mode === "clock") return formatClockForZone(new Date(now), clockFormat, timezoneDisplay === "utc" ? "UTC" : timezoneDisplay === "org" && orgTimezone ? orgTimezone : undefined);
    if (!currentItem) return "00:00";
    if (timer.mode === "count-down") {
      if (remaining < 0) {
        if (overtimeBehavior === "stop") return "00:00";
        // Count up shows time over as it grows; flash keeps the minus sign.
        if (overtimeBehavior === "countup") return `+${formatDurationHHMMSS(-remaining)}`;
        return formatDurationHHMMSS(remaining);
      }
      return formatDurationHHMMSS(remaining);
    }
    return formatDurationHHMMSS(elapsed);
  }, [timer, currentItem, remaining, elapsed, now, clockFormat, timezoneDisplay, orgTimezone, overtimeBehavior]);

  // Total elapsed across completed items + current
  const totalElapsed = useMemo(() => {
    let total = 0;
    for (const item of items) {
      if (item.status === "complete") {
        total += item.duration;
      }
    }
    if (currentItem) total += elapsed;
    return total;
  }, [items, currentItem, elapsed]);

  // Nothing running: pre-show countdown, standing by, late, complete, waiting or no show.
  // Late by is only for an operator's own full timer view, never a stage screen.
  const mode: DisplayAudience = displayMode({ audience, view: viewParam, clean: cleanOutput, lookAudience: findLook(looks, lookParam)?.audience ?? null });
  const operatorView = mode === "operator";
  // Chat cues and alerts: operator screens only, and only the kinds admins left on.
  const look: DisplayLook = resolveLook(looks, mode, lookParam);
  // Clock, start and end times follow the look's format when it sets one.
  const lookClockFormat: ClockFormat = look.clockFormat === "org" ? clockFormat : look.clockFormat;
  const chatKinds = looksLoaded ? lookChatKinds(look) : [];
  // Desktop outputs (output=clean) showing an operator look get cues and alerts too.
  const chatEvents = useDisplayChatEvents(orgSlug, operatorView && chatKinds.length > 0, lookParam);
  const chatRows = chatEvents.rows.filter((row) => chatKinds.includes(row.kind));
  const owners = useDisplayItemOwners({
    orgSlug, enabled: looksLoaded && lookShowsOwners(look), mode, look: lookParam,
    serviceDate: relayServiceDate, showId: relayShowId, revision: state?.revision,
  });
  // The relay's live values win; the settings poll covers a relay that has not loaded the show yet.
  const metaMatches = !state?.showId || state.showId === showMeta.id;
  const scheduledStartTime = state?.scheduledStartTime !== undefined ? state.scheduledStartTime : metaMatches ? showMeta.start : null;
  const serviceName = state?.serviceName !== undefined ? state.serviceName : metaMatches ? showMeta.name : "";
  const rawIdle: IdlePhase | null = state && !currentItem
    ? idlePhase({ items, scheduledStartTime, now: now - clockOffset, audience: mode, autoStart: autoStartShow })
    : null;
  // Stage mode does not need the reason: a show without a start time reads Standing by.
  const idle: IdlePhase | null = rawIdle?.kind === "waiting" && !operatorView ? { kind: "standing-by" } : rawIdle;
  const startTimeText = scheduledStartTime
    ? formatStartTime(scheduledStartTime, { clockFormat: lookClockFormat, orgTimezone, withDate: idle?.kind === "countdown" && idle.step === "far" })
    : "";
  // Operator: "Scheduled start 10:30 AM". Stage: "Starts at 10:30 AM", and no start line once standing by.
  const startLine = startTimeText && (operatorView || idle?.kind === "countdown" || idle?.kind === "starting") ? (
    idle?.kind === "countdown" && idle.step === "far"
      ? <p className="tda-sub">{startTimeText.split(" · ")[0]} · <strong>{startTimeText.split(" · ")[1]}</strong></p>
      : <p className="tda-sub">{operatorView ? "Scheduled start" : "Starts at"} <strong>{startTimeText}</strong></p>
  ) : null;
  const firstItem = items.find((item) => item.type !== "header" && item.status !== "complete") ?? null;
  const showDate = formatServiceDate(state?.serviceDate ?? relayServiceDate);
  const showName = serviceName?.trim() || showDate || "Today's show";
  // Named timers occupy their own row, so lyrics and stage messages stay visible.
  const frame = (content: ReactNode) => <ConfidenceScreen layout={confidenceLayout} clean={cleanOutput}>
    <div className="flex h-[100dvh] min-h-0 flex-col bg-black">
      <NamedTimers sample={namedTimers} connected={timecodeConnected} mode="strip" />
      <div className="min-h-0 flex-1">{content}</div>
    </div>
  </ConfidenceScreen>;
  if (requestedTimer) return <ConfidenceScreen layout={confidenceLayout} clean={cleanOutput}>
    <style>{TIMER_CSS}</style><div className="h-[100dvh]"><NamedTimers sample={namedTimers} connected={timecodeConnected} mode="single" selectedName={requestedTimer} /></div>
    <button type="button" onClick={toggleFullscreen} className="fixed bottom-4 right-4 min-h-11 rounded-xl border border-white/20 bg-black px-4 text-sm text-white">{isFullscreen ? "Exit fullscreen" : "Fullscreen"}</button>
  </ConfidenceScreen>;

  // ── Render by view mode ──

  // A priority message overrides the lyrics: the screen shows the same priority
  // layout as every other screen (band, small timer, Next). Lyrics return when it clears.
  if (lyrics && !(stageMessage && messagePriority)) {
    // Lyrics take the screen, but the stage still needs the running countdown and
    // any producer message ("Wrap up") while a song is up.
    const lyricStatus: LyricStatus | null = timer && timer.playback !== "stop" && (currentItem || timer.mode === "clock")
      ? { label: currentItem ? `${currentItem.title}${timer.playback === "pause" ? " · Paused" : ""}` : "Clock", time: displayTime, phase, color: phaseColors.timer }
      : null;
    return frame(<div className="flex h-full min-h-0 flex-col"><div className="min-h-0 flex-1"><LyricsKiosk lyrics={lyrics} timecode={lyricsTimecode} connected={timecodeConnected} status={lyricStatus} stageMessage={stageMessage} isFullscreen={isFullscreen} toggleFullscreen={toggleFullscreen} /></div>
      {!cleanOutput && relayShowId && <ConfidenceLyricsControls key={`${orgSlug}:${relayShowId}`} orgSlug={orgSlug} showId={relayShowId} lyrics={lyrics} connected={timecodeConnected} />}
    </div>);
  }

  // Before the first state arrives, say so calmly instead of "No Active Item".
  // A link that names a look waits for the looks list, so it never flashes the other mode.
  if (!state || (lookParam && !looksLoaded)) return frame(<ConnectingScreen />);

  return (
    frame(<FullTimerView
      currentItem={currentItem}
      nextItem={nextItem}
      displayTime={displayTime}
      phase={phase}
      phaseColors={phaseColors}
      timer={timer}
      connected={connected}
      totalElapsed={totalElapsed}
      stageMessage={stageMessage}
      messagePriority={messagePriority || messageProminent}
      ppSlide={ppSlide}
      clockTime={formatClockForZone(new Date(now), lookClockFormat, timezoneDisplay === "utc" ? "UTC" : timezoneDisplay === "org" && orgTimezone ? orgTimezone : undefined, look.clockSeconds)}
      overtimeBehavior={overtimeBehavior}
      isFullscreen={isFullscreen}
      toggleFullscreen={toggleFullscreen}
      progress={progress}
      owners={owners}
      items={items}
      showEnd={(() => {
        // Looks › Show end: while an item runs, when the show ends if everything left runs to time.
        if (!look.blocks["show-end"] || !currentItem || !timer || timer.mode === "clock") return null;
        const estimate = showEndEstimate(items, currentItem.id, remaining, now);
        return estimate ? { at: formatStartTime(new Date(estimate.endsAt).toISOString(), { clockFormat: lookClockFormat, orgTimezone }), left: formatDurationHHMMSS(estimate.leftMs) } : null;
      })()}
      firstItem={firstItem}
      showName={showName}
      showDate={serviceName?.trim() ? showDate : ""}
      idle={idle}
      startLine={startLine}
      autoStart={autoStartShow && operatorView}
      mode={mode}
      look={look}
      timecode={look.blocks.timecode && timecodeShowId ? (
        <TimecodeBlock
          sample={lyricsTimecode}
          connected={timecodeConnected}
          audience={mode}
          sourceLine={look.timecodeSourceLine}
          rule={look.blocks.clock && look.headerOrder.indexOf("timecode") < look.headerOrder.indexOf("clock")}
        />
      ) : null}
      chatRowCount={operatorView ? Math.min(chatRows.length, DISPLAY_CHAT_MAX_ROWS) : 0}
      chat={operatorView && chatRows.length > 0 ? (
        <ChatEventBand
          rows={chatRows}
          connected={chatEvents.connected}
          formatTime={(timestamp) => formatClockForZone(new Date(timestamp), clockFormat, timezoneDisplay === "utc" ? "UTC" : timezoneDisplay === "org" && orgTimezone ? orgTimezone : undefined)}
        />
      ) : null}
    />)
  );
}

type LyricStatus = { label: string; time: string; phase: TimerPhase; color: string };

/**
 * The stage message band from the old plain timer view (/timer/{org}), verbatim.
 * Every screen, including the lyrics screen, draws messages with it (Rey, Dec 5).
 * `large`: a new message for its first 5 s, or a priority message.
 */
function PlainMessageBand({ text, large }: { text: string; large: boolean }) {
  const messagePriority = large;
  const stageMessage = text;
  return (
    <div
      className="message-bar"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: messagePriority ? "3vh 3vw" : "1.5vh 3vw",
        background: messagePriority ? "rgba(255, 193, 7, 0.18)" : "rgba(255, 193, 7, 0.12)",
        borderBottom: `2px solid rgba(255, 193, 7, ${messagePriority ? "0.5" : "0.3"})`,
        flexShrink: messagePriority ? 0 : 0,
        flex: messagePriority ? 1 : undefined,
        minHeight: messagePriority ? 0 : undefined,
        transition: "all 0.4s ease",
      }}
    >
      <div data-stage-message-text
        style={{
          fontSize: messagePriority ? "min(8vw, 12vh)" : "min(3vw, 3.5vh)",
          fontWeight: 700,
          color: COLORS.accent,
          textAlign: "center",
          lineHeight: 1.1,
          transition: "font-size 0.4s ease",
        }}
      >
        {stageMessage}
      </div>
    </div>
  );
}

function LyricsKiosk({ lyrics, timecode, connected, status, stageMessage, isFullscreen, toggleFullscreen }: { lyrics: LyricsDisplayState; timecode: TimecodePresentationSample | null; connected: boolean; status: LyricStatus | null; stageMessage: string; isFullscreen: boolean; toggleFullscreen: () => void }) {
  const lyricAreaRef = useRef<HTMLDivElement>(null);
  const lyricTextRef = useRef<HTMLParagraphElement>(null);
  // Native lyrics follow the same Confidence layout settings as ProPresenter slides.
  const layout = useConfidenceLayout();
  const style = layout.lyrics;
  const previousLyrics = useRef(lyrics.lyrics);
  useLayoutEffect(() => {
    const area = lyricAreaRef.current;
    const text = lyricTextRef.current;
    if (!area || !text) return;
    // Fit the actual rendered slide, including wrapped lines. Import and manual
    // editing can both produce more than four lines; never discard their text.
    const fit = () => {
      if (!area.clientWidth || !area.clientHeight) return;
      const max = Math.min(window.innerWidth * 0.08, 144);
      let wrap = false;
      const size = applyLyricSizeSetting((cap) => {
        const largest = (wrapLines: boolean) => {
          text.style.whiteSpace = wrapLines ? "pre-line" : "pre";
          return largestFittingSize((value) => {
            text.style.fontSize = `${value}px`;
            return text.scrollHeight <= area.clientHeight && text.scrollWidth <= area.clientWidth;
          }, cap);
        };
        const choice = chooseLyricFit(largest(false), largest(true));
        wrap = choice.wrap;
        return choice.size;
      }, max, style.size);
      text.style.whiteSpace = wrap ? "pre-line" : "pre";
      text.style.fontSize = `${size}px`;
    };
    fit();
    // "Advance" motion: the same short upward hint ProPresenter slides get.
    const advanced = previousLyrics.current !== lyrics.lyrics;
    previousLyrics.current = lyrics.lyrics;
    if (advanced && layout.motion === "scroll" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      text.animate([{ transform: `translateY(${Math.min(14, area.clientHeight * 0.035)}px)` }, { transform: "translateY(0)" }], { duration: 320, easing: "ease-out" });
    }
    const observer = new ResizeObserver(fit);
    observer.observe(area);
    let disposed = false;
    void document.fonts.ready.then(() => { if (!disposed) fit(); });
    return () => { disposed = true; observer.disconnect(); text.getAnimations().forEach((animation) => animation.cancel()); };
  }, [lyrics.lyrics, style.size, style.font, layout.motion]);
  const justify = style.align === "left" ? "justify-start" : style.align === "right" ? "justify-end" : "justify-center";
  // Stage messages use the old plain timer band (Rey, Dec 5): thin above the lyrics.
  // A priority message never reaches here; it shows the normal priority screen.
  return <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-black">
    {stageMessage ? <PlainMessageBand text={stageMessage} large={false} /> : null}
    <main className="relative flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-black px-[5vw] py-[4vh] text-white">
    <style>{TIMER_CSS}</style>
    <header className="flex items-start justify-between gap-4">
      <div className="min-w-0"><p className="text-[clamp(.7rem,1.4vw,1.25rem)] font-bold uppercase tracking-[.18em] text-amber-400">{lyrics.sectionLabel}</p>{style.showReference && <h1 className="mt-1 text-[clamp(1rem,2vw,2rem)] font-semibold text-white/70">{lyrics.songTitle}</h1>}</div>
      <div className="flex shrink-0 items-start gap-4">
        {status && <div data-lyrics-countdown className="max-w-[40vw] text-right">
          <p className="truncate text-[clamp(.65rem,1.1vw,1rem)] font-semibold uppercase tracking-[.14em] text-white/55">{status.label}</p>
          <p className={`phase-${status.phase} font-bold leading-none tracking-[-.02em] text-[clamp(1.75rem,4.5vw,4.5rem)]`} style={{ color: status.color, fontVariantNumeric: "tabular-nums" }}>{status.time}</p>
        </div>}
        <button type="button" aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"} onClick={toggleFullscreen} className="rounded-xl border border-white/10 px-3 py-2 text-xs text-white/50">{isFullscreen ? "Exit" : "Fullscreen"}</button>
      </div>
    </header>
    <div ref={lyricAreaRef} data-lyrics-area className={`flex min-h-0 flex-1 items-center ${justify}`} style={{ textAlign: style.align }}><p ref={lyricTextRef} data-lyrics-current className="w-full whitespace-pre-line text-balance font-bold leading-[1.08] tracking-[-.025em]" style={{ overflowWrap: "anywhere", color: style.color, fontFamily: CONFIDENCE_FONTS[style.font] }}>{lyrics.lyrics}</p></div>
    <footer className="flex items-end justify-between gap-4">{style.showNext ? <span data-lyrics-next className="font-semibold" style={{ fontSize: `calc(clamp(.85rem,1.7vw,1.6rem) * ${style.nextSize})`, color: style.nextColor ?? style.color, opacity: style.nextOpacity }}>{lyrics.nextLabel ? `NEXT · ${lyrics.nextLabel}` : "END OF SONG"}</span> : <span />}{timecode ? <span className="font-mono text-[clamp(.7rem,1.2vw,1.1rem)] text-white/40"><TimecodeText state={timecode} connected={connected} /></span> : null}</footer>
    </main>
  </div>;
}

function formatClockForZone(date: Date, clockFormat: ClockFormat, timeZone?: string, seconds = true): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      ...(seconds ? { second: "2-digit" as const } : {}),
      hour12: clockFormat === "12hr",
      timeZone,
    }).format(date);
  } catch {
    return formatClockFull(date, clockFormat);
  }
}

// ─── PP Slide Display ────────────────────────────────────────

function PPSlideDisplay({ slide, size }: { slide: PPSlidePayload; size: "large" | "small" }) {
  return <div style={{ width: "100%", maxWidth: "90vw", height: size === "large" ? "40vh" : "12vh", minHeight: 0, containerType: "inline-size" }}>
    <ConfidenceSlide slide={slide} />
  </div>;
}

// ─── Full Timer View (design A) ─────────────────────────────

function FullTimerView({
  currentItem,
  nextItem,
  firstItem,
  displayTime,
  phase,
  phaseColors,
  timer,
  connected,
  totalElapsed,
  stageMessage,
  messagePriority,
  ppSlide,
  clockTime,
  overtimeBehavior,
  isFullscreen,
  toggleFullscreen,
  progress,
  showName,
  showDate,
  idle,
  startLine,
  autoStart,
  mode,
  chat,
  chatRowCount = 0,
  look,
  timecode = null,
  owners = {},
  items = [],
  showEnd = null,
}: {
  /** Item id → owner, fetched only when the look names owners. */
  owners?: Record<string, string>;
  /** The rundown, for Next's later rows. */
  items?: KioskRundownItem[];
  /** Looks › Show end: "11:42 AM" and "46:10" while an item runs. */
  showEnd?: { at: string; left: string } | null;
  /** The header timecode block, when the look shows it and the show has timecode. */
  timecode?: ReactNode;
  mode: DisplayAudience;
  /** Settings › Looks: which blocks this screen draws. Timer, stage and priority messages are always on. */
  look: DisplayLook;
  /** Chat rows on screen; the numerals give them room (handoff, Dec 4). */
  chatRowCount?: number;
  /** Operator mode only: chat cues and alerts, pinned above every message. */
  chat?: ReactNode;
  currentItem: KioskRundownItem | null;
  nextItem: KioskRundownItem | null;
  firstItem: KioskRundownItem | null;
  displayTime: string;
  phase: TimerPhase;
  phaseColors: typeof PHASE_COLORS.normal;
  timer: NativeTimerState | null;
  connected: boolean;
  totalElapsed: number;
  stageMessage: string;
  messagePriority: boolean;
  ppSlide: PPSlidePayload | null;
  clockTime: string;
  overtimeBehavior: DisplaySettingsBySlug["overtimeBehavior"];
  isFullscreen: boolean;
  toggleFullscreen: () => void;
  progress: number;
  showName: string;
  showDate: string;
  idle: IdlePhase | null;
  startLine: ReactNode;
  autoStart: boolean;
}) {
  const priority = Boolean(messagePriority && stageMessage);
  const slideUp = Boolean(ppSlide && ppSlide.text);
  const receded = priority || slideUp;
  const paused = timer?.playback === "pause";
  const live = Boolean(currentItem && idle === null);
  const operator = mode === "operator";
  const show = look.blocks;
  const timerScale = look.timerSize === "large" ? LARGE_TIMER_SCALE : 1;
  // A large timer, Show end or several Next rows can outgrow 1080 px: those looks fit the numerals to the room left.
  const fit = look.timerSize === "large" || show["show-end"] || (show.next && look.nextCount > 1);
  // A look without Late by reads Standing by instead, as stage screens do.
  if (idle?.kind === "late" && !show["late-by"]) idle = { kind: "standing-by" };

  // Live colours: digits stay solid in every phase (no blinking).
  const liveColor = paused ? DISPLAY_TOKENS.ink2 : phase === "alert" ? DISPLAY_TOKENS.warn : phase === "danger" || phase === "overtime" ? DISPLAY_TOKENS.danger : DISPLAY_TOKENS.ink;
  // Stage mode keeps only "Paused"; colour and the minus sign carry every other phase.
  const badge: Badge | null = operator && !show["status-badge"] ? null : !operator
    ? live && paused ? { label: "Paused", tone: "neutral" } : null
    : live
    ? paused
      ? { label: "Paused", tone: "neutral" }
      : phase === "overtime"
        ? { label: "Overtime", tone: "danger" }
        : phase === "danger"
          ? { label: "Ending", tone: "danger" }
          : phase === "alert"
            ? { label: "Attention", tone: "warn" }
            : { label: "Live", tone: "ok" }
    : idle
      ? idleBadge(idle)
      : null;
  const preShow = idle !== null && idle.kind !== "between" && idle.kind !== "complete";

  // ── Stage messages: the old plain timer band on every screen (Rey, Dec 5) ──
  // Every screen draws stage messages exactly as the old plain timer did: the
  // full-width band (large for 5 s when new, filling the screen when priority).
  const message = stageMessage ? <PlainMessageBand text={stageMessage} large={messagePriority} /> : null;

  // ── ProPresenter slide band: unchanged ──
  const slide = ppSlide && ppSlide.text && !(messagePriority && stageMessage) ? (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "3vh 3vw",
        background: "rgba(255, 255, 255, 0.04)",
        borderBottom: "2px solid rgba(255, 255, 255, 0.08)",
        flex: 1,
        minHeight: 0,
        transition: "all 0.4s ease",
      }}
    >
      <PPSlideDisplay slide={ppSlide} size="large" />
    </div>
  ) : null;

  const footerItem = live ? nextItem : preShow ? firstItem : nextItem;
  const controls = <DisplayControls brand={operator} isFullscreen={isFullscreen} toggleFullscreen={toggleFullscreen} />;
  const elapsedText = preShow || !operator || !show.elapsed ? undefined : formatElapsedClock(totalElapsed);
  const footer = idle?.kind === "complete" || idle?.kind === "no-show" || (!footerItem && !live) || (!show.next && !elapsedText)
    ? null
    : (
      <DisplayFooter
        label={preShow ? "First up" : "Next"}
        title={footerItem?.title ?? "Last item"}
        owner={look.nextOwner && footerItem ? owners[footerItem.id] : undefined}
        later={footerItem && look.nextCount > 1 ? upcomingAfter(items, footerItem.id, look.nextCount - 1).map((item) => ({
          title: item.title,
          duration: formatDurationShort(item.duration),
          owner: look.nextOwner ? owners[item.id] : undefined,
        })) : []}
        duration={footerItem ? formatDurationShort(footerItem.duration) : undefined}
        elapsed={elapsedText}
        showNext={show.next}
        elapsedFirst={look.footerOrder[0] === "elapsed"}
        controls={controls}
      />
    );

  let main: ReactNode;
  if (live && currentItem) {
    main = receded ? (
      // A priority message or slide takes the space; the timer recedes as before.
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "1vh 3vw", gap: "0.5vh", flexShrink: 0 }}>
        <div
          style={{
            fontFamily: "'Inter', monospace",
            fontSize: "min(6vw, 8vh)",
            fontWeight: 700,
            fontVariantNumeric: "tabular-nums",
            letterSpacing: "-0.02em",
            lineHeight: 1,
            color: secondaryTimerColor(phase, phaseColors.timer),
            transition: "font-size 0.4s ease, color 0.3s ease",
          }}
        >
          {displayTime}
        </div>
      </div>
    ) : (
      <main className={fit ? "tda-main tda-main-fit" : "tda-main"} key={`live:${currentItem.id}`}>
        {operator && show["item-type"] ? <span className="tda-chip">{currentItem.type}</span> : null}
        <ItemTitle title={show["item-title"] ? currentItem.title : null} owner={show["item-owner"] ? owners[currentItem.id] : undefined} />
        <p className="tda-num" style={{ fontSize: fit
          ? fitNumerals(numeralSize(displayTime, Boolean(stageMessage), chatRowCount, "live", timerScale), reservedFor([
            ...(operator && show["item-type"] ? ["chip" as const] : []),
            ...(show["item-title"] ? ["title" as const] : []),
            ...(show["item-owner"] && owners[currentItem.id] ? ["owner" as const] : []),
            ...(show.progress && currentItem.duration > 0 && timer?.mode !== "clock" ? ["bar" as const] : []),
            ...(showEnd ? ["sub" as const] : []),
          ]))
          : numeralSize(displayTime, Boolean(stageMessage), chatRowCount, "live", timerScale), color: liveColor }}>{displayTime}</p>
        {show.progress && currentItem.duration > 0 && timer?.mode !== "clock" ? <ProgressBar percent={progress} color={liveColor} /> : null}
        {showEnd ? <p className="tda-sub">Show ends <strong>{showEnd.at}</strong> · {showEnd.left} left</p> : null}
      </main>
    );
  } else if (idle) {
    main = receded ? null : <IdleMain phase={idle} startLine={startLine} autoStart={autoStart} band={Boolean(stageMessage)} chatRows={chatRowCount} title={preShow && show["preshow-title"] ? showName : undefined} scale={timerScale} fit={fit} />;
  } else {
    main = null;
  }

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: TIMER_CSS }} />
      <TimerShell
        name={!operator || !show["show-name"] ? "" : idle?.kind === "no-show" ? "No active show" : showName}
        date={preShow && idle?.kind !== "no-show" ? showDate : undefined}
        badge={badge}
        clock={show.clock ? clockTime : ""}
        headerRight={look.headerOrder}
        timecode={timecode}
        quietClock={!operator}
        reconnecting={connected ? null : chat ? "Reconnecting · timer, cues and alerts unconfirmed" : preShow ? "Reconnecting · start time unconfirmed" : "Reconnecting · timer unconfirmed"}
        overtime={live && phase === "overtime" && !paused ? (overtimeBehavior === "flash" ? "pulse" : "tint") : "none"}
        chat={operator ? chat : null}
        message={message}
        slide={slide}
        footer={footer}
        controls={controls}
      >
        {main}
      </TimerShell>
    </>
  );
}

/**
 * Owner names for a look that shows them (Looks › Owner, Next › Show owner).
 * Fetched apart from the live feed, which never carries names; refreshed when the
 * rundown changes and once a minute. Keeps the last names through a failed read.
 */
function useDisplayItemOwners({ orgSlug, enabled, mode, look, serviceDate, showId, revision }: {
  orgSlug: string; enabled: boolean; mode: DisplayAudience; look: string | null; serviceDate: string; showId: string | null; revision?: number;
}): Record<string, string> {
  const [owners, setOwners] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!enabled) { setOwners({}); return; }
    let cancelled = false;
    const load = async () => {
      try {
        const next = await getDisplayItemOwnersBySlug({ data: { orgSlug, serviceDate, showId: showId || undefined, mode, look } });
        if (!cancelled) setOwners((previous) => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
      } catch {
        // Keep the names already on screen.
      }
    };
    void load();
    const interval = setInterval(() => void load(), 60_000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [enabled, orgSlug, serviceDate, showId, mode, look, revision]);
  return owners;
}
