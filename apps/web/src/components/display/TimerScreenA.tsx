import type { CSSProperties, ReactNode } from "react";
import { Maximize2, Minimize2, Radio, TriangleAlert, WifiOff, Zap } from "lucide-react";
import { CalmDots } from "@/components/display/DisplayAccessGate";
import { finalMinuteFraction, formatCountdown, formatLate, type IdlePhase } from "@/lib/display-countdown";
import { DISPLAY_CHAT_HOLD_MS, visibleDisplayChatRows, type DisplayChatRow } from "@/lib/display-chat-events";
import { useTimecodePresentation } from "@/hooks/useTimecodePresentation";
import { timecodeBlockView, type TimecodeBlockView, type TimecodeTone } from "@/lib/timecode-block";
import type { TimecodePresentationSample } from "@/lib/timecode-presentation";

// Design A timer display. Sizes are specified on a 1920 × 1080 screen and
// scale with the narrow side; small text has a floor so portrait and tablet
// screens stay readable. Inter with tabular numerals throughout.

export const DISPLAY_TOKENS = {
  bg: "#0b0b0c",
  ink: "#f4f4f5",
  ink2: "#a8a8b3",
  ink3: "#8e8e98",
  warn: "#f5a524",
  danger: "#f87171",
  ok: "#3ecf8e",
  accent: "#ffc21a",
  line: "rgba(255,255,255,0.08)",
  track: "rgba(255,255,255,0.08)",
} as const;

/** px on a 1920 × 1080 screen, scaled to this screen. */
const u = (px: number) => `min(${(px / 19.2).toFixed(3)}vw, ${(px / 10.8).toFixed(3)}vh)`;
/** Scaled, but never below `floor` px. */
const uf = (px: number, floor: number) => `max(${floor}px, ${u(px)})`;

export const TIMER_SCREEN_CSS = `
  .tda { position: relative; display: flex; flex-direction: column; width: 100vw; height: 100%; overflow: hidden;
    background: ${DISPLAY_TOKENS.bg}; color: ${DISPLAY_TOKENS.ink}; font-family: 'Inter', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif;
    font-variant-numeric: tabular-nums; -webkit-font-smoothing: antialiased; transition: background-color 0.4s ease; }
  .tda-overtime { background: #160c0c; }
  .tda-overtime-pulse { animation: tda-pulse 2.4s ease-in-out infinite; }
  @keyframes tda-pulse { 0%, 100% { background-color: #140b0b; } 50% { background-color: #2a1111; } }
  .tda-head { display: flex; align-items: flex-start; justify-content: space-between; gap: ${u(32)}; padding: ${uf(56, 20)} ${uf(96, 20)} ${uf(28, 12)}; flex-shrink: 0; }
  .tda-name { font-size: ${uf(52, 20)}; font-weight: 600; line-height: 1.15; letter-spacing: -0.01em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tda-date { margin-top: ${u(6)}; font-size: ${uf(34, 15)}; color: ${DISPLAY_TOKENS.ink2}; }
  .tda-right { display: flex; align-items: center; gap: ${uf(28, 10)}; flex-shrink: 0; }
  .tda-clock { font-size: ${uf(48, 18)}; font-weight: 500; letter-spacing: -0.01em; }
  .tda-badge { display: inline-flex; align-items: center; gap: ${uf(12, 6)}; padding: ${uf(14, 5)} ${uf(26, 10)}; border-radius: 999px;
    font-size: ${uf(30, 12)}; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; white-space: nowrap; }
  .tda-badge-dot { width: ${uf(12, 6)}; height: ${uf(12, 6)}; border-radius: 999px; background: currentColor; }
  .tda-conn { align-self: center; display: inline-flex; align-items: center; gap: ${uf(12, 6)}; margin-top: ${u(4)}; padding: ${uf(10, 4)} ${uf(22, 10)};
    border-radius: 999px; background: rgba(245,165,36,0.12); color: ${DISPLAY_TOKENS.warn}; font-size: ${uf(26, 12)}; font-weight: 600; }
  .tda-main { flex: 1; min-height: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: ${u(18)};
    padding: ${u(12)} ${uf(96, 20)}; text-align: center; animation: tda-in 0.4s ease; }
  @keyframes tda-in { from { opacity: 0; } to { opacity: 1; } }
  .tda-chip { padding: ${uf(8, 3)} ${uf(16, 8)}; border: 1px solid rgba(255,255,255,0.14); border-radius: ${uf(8, 4)};
    font-size: ${uf(24, 18)}; font-weight: 600; letter-spacing: 0.1em; text-transform: uppercase; color: ${DISPLAY_TOKENS.ink2}; }
  /* Looks with a large timer, Show end or several Next rows: the numerals shrink to the room left. */
  .tda-main.tda-main-fit { container-type: size; }
  .tda-title { max-width: 100%; font-size: ${uf(84, 26)}; font-weight: 600; line-height: 1.1; letter-spacing: -0.015em;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Owner (Looks › Owner): a quieter centred line under the item title. */
  .tda-title-block { display: flex; flex-direction: column; align-items: center; gap: ${u(6)}; max-width: 100%; min-width: 0; }
  .tda-owner { max-width: 100%; font-size: ${uf(48, 18)}; font-weight: 500; color: ${DISPLAY_TOKENS.ink2};
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tda-foot-time { font-weight: 700; }
  .tda-foot.tda-foot-list { flex-direction: column; align-items: stretch; gap: ${uf(14, 8)}; }
  .tda-foot-row { display: flex; align-items: center; justify-content: space-between; gap: ${u(32)}; min-width: 0; }
  .tda-foot-later .tda-foot-title, .tda-foot-later .tda-foot-time { color: ${DISPLAY_TOKENS.ink2}; }
  /* Later rows leave room for the corner controls on the first row. */
  .tda-foot-later .tda-foot-owner { margin-right: ${uf(64, 40)}; }
  .tda-foot-owner { font-size: ${uf(44, 22)}; color: ${DISPLAY_TOKENS.ink2}; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; max-width: 30vw; }
  .tda-label { font-size: ${uf(44, 18)}; font-weight: 650; letter-spacing: 0.14em; text-transform: uppercase; color: ${DISPLAY_TOKENS.ink2}; }
  .tda-num { font-weight: 600; line-height: 0.95; letter-spacing: -0.03em; white-space: nowrap; transition: color 0.3s ease; }
  .tda-words { font-size: ${u(250)}; font-weight: 600; line-height: 1; letter-spacing: -0.03em; }
  .tda-sub { font-size: ${uf(52, 18)}; color: ${DISPLAY_TOKENS.ink2}; }
  .tda-sub strong { color: ${DISPLAY_TOKENS.ink}; font-weight: 600; }
  .tda-auto { display: inline-flex; align-items: center; gap: ${uf(10, 6)}; font-size: ${uf(36, 15)}; color: ${DISPLAY_TOKENS.ink2}; }
  .tda-bar { width: min(62vw, 1190px); height: ${uf(10, 5)}; border-radius: 999px; background: ${DISPLAY_TOKENS.track}; overflow: hidden; flex-shrink: 0; }
  .tda-bar > span { display: block; height: 100%; border-radius: 999px; }
  .tda-foot { display: flex; align-items: center; justify-content: space-between; gap: ${u(32)}; padding: ${uf(34, 14)} ${uf(96, 20)};
    border-top: 1px solid ${DISPLAY_TOKENS.line}; flex-shrink: 0; }
  .tda-foot-group { display: flex; align-items: baseline; gap: ${uf(22, 10)}; min-width: 0; }
  .tda-foot-label { font-size: ${uf(30, 20)}; font-weight: 650; letter-spacing: 0.12em; text-transform: uppercase; color: ${DISPLAY_TOKENS.ink2}; flex-shrink: 0; }
  .tda-foot-title { font-size: ${uf(44, 22)}; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .tda-foot-value { font-size: ${uf(44, 22)}; color: ${DISPLAY_TOKENS.ink2}; flex-shrink: 0; }
  .tda-foot-strong { font-size: ${uf(44, 22)}; font-weight: 500; flex-shrink: 0; }
  .tda-controls { display: flex; align-items: center; gap: ${uf(18, 10)}; flex-shrink: 0; }
  .tda-corner { position: absolute; right: ${uf(96, 20)}; bottom: ${uf(28, 12)}; }
  .tda-brand { font-size: ${uf(20, 12)}; font-weight: 600; letter-spacing: 0.12em; text-transform: uppercase; color: ${DISPLAY_TOKENS.ink3}; }
  .tda-fs { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 8px;
    border: 1px solid rgba(255,255,255,0.14); background: transparent; color: ${DISPLAY_TOKENS.ink3}; cursor: pointer; }
  .tda-fs:hover, .tda-fs:focus-visible { color: ${DISPLAY_TOKENS.ink}; outline: none; border-color: rgba(255,255,255,0.3); }
  @media (max-width: 1023px) { .tda-fs { width: 44px; height: 44px; } }
  .tda-tc { display: flex; align-items: center; gap: ${uf(14, 8)}; }
  .tda-tc-rule { padding-right: ${uf(24, 10)}; border-right: 2px solid ${DISPLAY_TOKENS.line}; }
  .tda-tc-op { display: flex; flex-direction: column; align-items: flex-end; gap: ${u(2)}; }
  .tda-tc-line { display: inline-flex; align-items: center; gap: ${uf(8, 5)}; font-size: ${uf(20, 12)}; font-weight: 650; letter-spacing: 0.1em; text-transform: uppercase; white-space: nowrap; }
  .tda-tc-dot { width: ${uf(10, 6)}; height: ${uf(10, 6)}; border-radius: 999px; background: currentColor; }
  .tda-tc-digits { font-size: ${uf(44, 22)}; font-weight: 500; letter-spacing: -0.01em; white-space: nowrap; }
  .tda-tc-tag { font-size: ${uf(20, 12)}; font-weight: 650; letter-spacing: 0.1em; color: ${DISPLAY_TOKENS.ink3}; }
  .tda-tc-stage { font-size: ${uf(40, 20)}; font-weight: 500; white-space: nowrap; }
  .tda-tc-held { display: inline-flex; align-items: center; gap: ${uf(6, 4)}; font-size: ${uf(20, 12)}; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: ${DISPLAY_TOKENS.warn}; }
  .tda-band { display: flex; flex-direction: column; flex-shrink: 0; margin-top: ${u(3)}; transition: opacity 0.3s ease; }
  .tda-band-dim { opacity: 0.6; }
  .tda-cue { animation: tda-cue-in 0.3s ease-out; position: relative; display: flex; align-items: center; gap: ${uf(36, 12)}; padding: ${uf(26, 10)} ${uf(96, 20)};
    overflow: hidden; background: #1a1a1d; box-shadow: inset 0 -1px 0 rgba(255,255,255,0.14); }
  .tda-cue-alert { background: rgba(248,113,113,0.16); box-shadow: inset 0 ${uf(4, 3)} 0 ${DISPLAY_TOKENS.danger}; }
  .tda-cue-chip { display: inline-flex; align-items: center; gap: ${uf(12, 6)}; flex-shrink: 0; padding: ${uf(10, 4)} ${uf(20, 8)}; border-radius: ${uf(12, 6)};
    font-size: ${uf(28, 12)}; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; background: rgba(245,165,36,0.16); color: ${DISPLAY_TOKENS.warn}; }
  .tda-cue-alert .tda-cue-chip { background: ${DISPLAY_TOKENS.danger}; color: ${DISPLAY_TOKENS.bg}; }
  .tda-cue-chip svg { width: ${uf(30, 14)}; height: ${uf(30, 14)}; }
  .tda-cue-text { flex: 1; min-width: 0; font-size: ${uf(52, 18)}; font-weight: 600; letter-spacing: -0.01em; line-height: 1.2; padding: 0.06em 0;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
  .tda-cue-alert .tda-cue-text { font-weight: 700; }
  .tda-cue-meta { flex-shrink: 0; text-align: right; font-size: ${uf(30, 12)}; line-height: 1.2; color: ${DISPLAY_TOKENS.ink2}; }
  .tda-cue-meta b { display: block; color: ${DISPLAY_TOKENS.ink}; font-weight: 600; }
  .tda-cue-more { display: inline-flex; align-items: center; flex-shrink: 0; padding: ${uf(8, 4)} ${uf(18, 8)}; border-radius: 999px;
    font-size: ${uf(24, 12)}; font-weight: 650; letter-spacing: 0.04em; background: #141416; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.14); }
  .tda-cue-drain { position: absolute; left: 0; bottom: 0; height: ${uf(6, 3)}; background: ${DISPLAY_TOKENS.warn}; transition: width 0.25s linear; }
  .tda-cue-alert .tda-cue-drain { background: ${DISPLAY_TOKENS.danger}; }
  @keyframes tda-cue-in { from { transform: translateY(-100%); opacity: 0; } to { transform: none; opacity: 1; } }
  @media (orientation: landscape) and (max-width: 1366px) { .tda-cue-text { font-size: max(18px, 3.35vw); } }
  @media (orientation: portrait) {
    .tda-head { flex-wrap: wrap; }
    .tda-cue { padding: max(12px, 2.6vw) max(16px, 3.4vw); gap: max(10px, 2.4vw); }
    .tda-cue-text { font-size: max(18px, 4.4vw); }
    .tda-cue-chip { font-size: max(12px, 2vw); }
    .tda-cue-chip svg { width: max(14px, 2.4vw); height: max(14px, 2.4vw); }
    .tda-cue-meta { font-size: max(12px, 2.1vw); }
    .tda-cue-more { font-size: max(12px, 1.9vw); }
    .tda-title { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    .tda-foot { flex-direction: column; align-items: flex-start; gap: 12px; }
    .tda-words { font-size: min(14vw, 9vh); }
  }
  @media (prefers-reduced-motion: reduce) {
    .tda-overtime-pulse, .tda-main, .tda-cue { animation: none; }
    .tda-overtime-pulse { background: #1c0e0e; }
  }
`;

export type BadgeTone = "ok" | "warn" | "danger" | "neutral";
export interface Badge { label: string; tone: BadgeTone }

const toneStyle: Record<BadgeTone, CSSProperties> = {
  ok: { color: DISPLAY_TOKENS.ok, background: "rgba(62,207,142,0.12)" },
  warn: { color: DISPLAY_TOKENS.warn, background: "rgba(245,165,36,0.12)" },
  danger: { color: DISPLAY_TOKENS.danger, background: "rgba(248,113,113,0.12)" },
  neutral: { color: DISPLAY_TOKENS.ink, background: "rgba(255,255,255,0.07)" },
};

export function DisplayBadge({ badge }: { badge: Badge }) {
  return (
    <span className="tda-badge" style={toneStyle[badge.tone]} role="status">
      <span aria-hidden="true" className="tda-badge-dot" />
      {badge.label}
    </span>
  );
}

export function TimerShell({
  name, date, badge, clock, quietClock = false, reconnecting, overtime, chat, message, slide, footer, controls, children,
  headerRight = ["status-badge", "timecode", "clock"], timecode = null,
}: {
  /** The look's order for the header's right side; blocks it turns off are simply absent. */
  headerRight?: readonly ("status-badge" | "timecode" | "clock")[];
  /** The timecode block, when the look shows it. */
  timecode?: ReactNode;
  /** Empty in stage mode: the top row keeps only the clock. */
  name: string;
  date?: string;
  badge: Badge | null;
  clock: string;
  /** Stage mode draws the clock in ink-2. */
  quietClock?: boolean;
  /** Wording for the reconnecting pill, or null when connected. */
  reconnecting: string | null;
  overtime: "none" | "tint" | "pulse";
  /** Operator mode: chat cues and alerts, above every message so none can cover them. */
  chat?: ReactNode;
  /** Stage message band, rendered exactly as before. */
  message: ReactNode;
  slide: ReactNode;
  footer: ReactNode;
  /** Brand mark and fullscreen button; drawn in the corner when there is no footer. */
  controls: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={`tda ${overtime === "pulse" ? "tda-overtime tda-overtime-pulse" : overtime === "tint" ? "tda-overtime" : ""}`}>
      <style dangerouslySetInnerHTML={{ __html: TIMER_SCREEN_CSS }} />
      <header className="tda-head">
        <div style={{ minWidth: 0 }}>
          {name ? <p className="tda-name">{name}</p> : null}
          {name && date ? <p className="tda-date">{date}</p> : null}
        </div>
        <div className="tda-right">
          {headerRight.map((block) => block === "status-badge"
            ? (badge ? <DisplayBadge key={block} badge={badge} /> : null)
            : block === "timecode"
              ? (timecode ? <span key={block} style={{ display: "contents" }}>{timecode}</span> : null)
              : (clock ? <time key={block} className="tda-clock" style={quietClock ? { color: DISPLAY_TOKENS.ink2 } : undefined} suppressHydrationWarning>{clock}</time> : null))}
        </div>
      </header>
      {chat}
      {message}
      {reconnecting ? (
        <span className="tda-conn" role="status"><WifiOff aria-hidden="true" style={{ width: "1em", height: "1em" }} />{reconnecting}</span>
      ) : null}
      {slide}
      {children}
      {footer}
      {footer ? null : <div className="tda-corner">{controls}</div>}
    </div>
  );
}

/**
 * Chat cues and alerts on an operator screen: two rows at most, alerts above cues,
 * newest first, the rest behind "+N more". While reconnecting the rows dim and
 * their clear timers pause.
 */
export function ChatEventBand({ rows, connected, formatTime }: { rows: DisplayChatRow[]; connected: boolean; formatTime: (timestamp: number) => string }) {
  const { visible, waiting } = visibleDisplayChatRows(rows);
  if (visible.length === 0) return null;
  return (
    <div className={`tda-band${connected ? "" : " tda-band-dim"}`} aria-live="polite">
      {visible.map((row, index) => {
        const alert = row.kind === "alert";
        const Icon = alert ? TriangleAlert : Radio;
        const share = Math.max(0, Math.min(1, row.remainingMs / DISPLAY_CHAT_HOLD_MS[row.kind]));
        return (
          <div key={row.id} className={`tda-cue${alert ? " tda-cue-alert" : ""}`} role={alert ? "alert" : undefined}>
            <span className="tda-cue-chip"><Icon aria-hidden="true" />{alert ? "Alert" : "Cue"}</span>
            <p className="tda-cue-text">{row.text}</p>
            {row.senderName ? (
              <p className="tda-cue-meta"><b>{row.senderName}</b><time dateTime={new Date(row.timestamp).toISOString()}>{formatTime(row.timestamp)}</time></p>
            ) : null}
            {index === visible.length - 1 && waiting > 0 ? <span className="tda-cue-more">+{waiting} more</span> : null}
            <i aria-hidden="true" className="tda-cue-drain" style={{ width: `${share * 100}%` }} />
          </div>
        );
      })}
    </div>
  );
}

const TC_TONE: Record<TimecodeTone, string> = { ink: DISPLAY_TOKENS.ink, ink2: DISPLAY_TOKENS.ink2, ink3: DISPLAY_TOKENS.ink3 };

/**
 * Header timecode block, left of the clock. Operator: source and state line above the
 * digits (optional). Stage: "TC" and the digits, plus "Held" on a fault. Draws nothing
 * when the show has no timecode or the clock is idle, so the header closes up.
 */
export function TimecodeBlock({ sample, connected, audience, sourceLine, rule, preview }: {
  sample: TimecodePresentationSample | null; connected: boolean; audience: "operator" | "stage"; sourceLine: boolean; rule: boolean;
  /** Settings previews: a fixed state and value instead of a running clock. */
  preview?: { view: TimecodeBlockView; display: string };
}) {
  const presentation = useTimecodePresentation(preview ? null : sample, connected);
  const view = preview ? preview.view : timecodeBlockView(sample, { connected, stale: presentation.stale });
  if (!view) return null;
  const digits = view.dashes ? "--:--:--:--" : preview ? preview.display : presentation.display;
  const toneColor = { ok: DISPLAY_TOKENS.ok, neutral: DISPLAY_TOKENS.ink3, warn: DISPLAY_TOKENS.warn }[view.lineTone];
  if (audience === "operator") {
    return (
      <div className={`tda-tc tda-tc-op${rule ? " tda-tc-rule" : ""}`} data-timecode-block="operator">
        {sourceLine ? (
          <span className="tda-tc-line" style={{ color: view.lineTone === "neutral" ? DISPLAY_TOKENS.ink2 : toneColor }}>
            {view.lineTone === "warn" ? <TriangleAlert aria-hidden="true" style={{ width: "1em", height: "1em" }} /> : <span aria-hidden="true" className="tda-tc-dot" style={{ color: toneColor }} />}
            {view.line}
          </span>
        ) : null}
        <span className="tda-tc-digits" style={{ color: TC_TONE[view.digitsTone] }} aria-label={`Timecode ${digits}${sourceLine ? "" : view.lineTone === "warn" ? ", held" : ""}`}>{digits}</span>
      </div>
    );
  }
  // Stage digits sit in ink-2 like the stage clock; faults dim them further.
  const stageTone = view.digitsTone === "ink" ? "ink2" : view.digitsTone;
  return (
    <div className={`tda-tc${rule ? " tda-tc-rule" : ""}`} data-timecode-block="stage">
      <span className="tda-tc-tag" aria-hidden="true">TC</span>
      <span className="tda-tc-stage" style={{ color: TC_TONE[stageTone] }} aria-label={`Timecode ${digits}`}>{digits}</span>
      {view.stageHeld ? <span className="tda-tc-held" role="status"><TriangleAlert aria-hidden="true" style={{ width: "1em", height: "1em" }} />Held</span> : null}
    </div>
  );
}

/** Quiet, always visible, bottom right. The ShowPilot mark is operator mode only. */
export function DisplayControls({ brand, isFullscreen, toggleFullscreen }: { brand: boolean; isFullscreen: boolean; toggleFullscreen: () => void }) {
  return (
    <div className="tda-controls">
      {brand ? <span className="tda-brand">ShowPilot</span> : null}
      <button type="button" className="tda-fs" onClick={toggleFullscreen} aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}>
        {isFullscreen ? <Minimize2 aria-hidden="true" className="h-4 w-4" /> : <Maximize2 aria-hidden="true" className="h-4 w-4" />}
      </button>
    </div>
  );
}

/** Footer: Next and Elapsed. A look can hide either and put Elapsed first. */
export interface FooterItem { title: string; duration?: string; owner?: string }

export function DisplayFooter({ label, title, owner, duration, elapsed, controls, showNext = true, elapsedFirst = false, later = [] }: {
  label: string; title: string; duration?: string; elapsed?: string; controls?: ReactNode; showNext?: boolean; elapsedFirst?: boolean;
  /** The Next or First up item's owner, when the look names owners. */
  owner?: string;
  /** Items after Next (Looks › Next › Items), one quieter row each under it. */
  later?: FooterItem[];
}) {
  const next = showNext ? (
    <div className="tda-foot-group">
      <span className="tda-foot-label">{label}</span>
      <span className="tda-foot-title">{title}</span>
      {duration ? <span className={owner ? "tda-foot-strong tda-foot-time" : "tda-foot-value"}>{duration}</span> : null}
    </div>
  ) : null;
  const elapsedGroup = elapsed ? (
    <span className="tda-foot-group">
      <span className="tda-foot-label">Elapsed</span>
      <span className="tda-foot-strong">{elapsed}</span>
    </span>
  ) : null;
  // Owner: at the right end of the footer, apart from the item and its time.
  const ownerName = showNext && owner ? <span className="tda-foot-owner">{owner}</span> : null;
  const first = (
    <>
      {elapsedFirst ? elapsedGroup ?? <span /> : next ?? <span />}
      <div className="tda-foot-group" style={{ alignItems: "center", gap: uf(28, 12) }}>
        {elapsedFirst ? null : ownerName}
        {elapsedFirst ? next : elapsedGroup}
        {elapsedFirst ? ownerName : null}
        {controls}
      </div>
    </>
  );
  const rows = showNext ? later : [];
  if (rows.length === 0) return <footer className="tda-foot">{first}</footer>;
  // The label column is kept (hidden) on later rows so every title starts on one edge.
  return (
    <footer className="tda-foot tda-foot-list">
      <div className="tda-foot-row">{first}</div>
      {rows.map((item, index) => (
        <div key={index} className="tda-foot-row tda-foot-later">
          <div className="tda-foot-group">
            <span className="tda-foot-label" aria-hidden="true" style={{ visibility: "hidden" }}>{label}</span>
            <span className="tda-foot-title">{item.title}</span>
            {item.duration ? <span className={item.owner ? "tda-foot-strong tda-foot-time" : "tda-foot-value"}>{item.duration}</span> : null}
          </div>
          {item.owner ? <span className="tda-foot-owner">{item.owner}</span> : null}
        </div>
      ))}
    </footer>
  );
}

/** Numeral size: 460 px for MM:SS, 380 px for H:MM:SS, smaller still when a message band is up. */
export type NumeralContext = "live" | "countdown" | "late";

/**
 * Share of full size the numerals keep while chat cues or alerts are on screen
 * (handoff, Dec 4): 93% with one row, 76% with two, 65% beside a stage message
 * band, 87% before the show and 83% for Late by. 1 when no rows are shown.
 */
export function chatNumeralShare(chatRows: number, band: boolean, context: NumeralContext = "live"): number {
  if (chatRows <= 0) return 1;
  if (band) return 0.65;
  if (context === "countdown") return 0.87;
  if (context === "late") return 0.83;
  return chatRows >= 2 ? 0.76 : 0.93;
}

/** Looks › Timer size › Large: numerals this much bigger, still inside 1920 × 1080 with the footer. */
export const LARGE_TIMER_SCALE = 1.18;

/** Design heights (px at 1080) of the lines that can share the main area with the numerals. */
export const MAIN_LINE_HEIGHTS = { title: 92, owner: 64, chip: 40, label: 48, sub: 62, auto: 43, bar: 10, gap: 18, padding: 24 } as const;

/**
 * Numerals no taller than the main area allows once its other lines are drawn.
 * Needs a .tda-main-fit container; `reserved` is the design px those lines use.
 */
export function fitNumerals(size: string, reserved: number): string {
  return `min(${size}, calc((100cqh - ${u(reserved)}) / 0.95))`;
}

/** Design px a main area reserves for its lines (plus the gaps between them and the numerals). */
export function reservedFor(lines: (keyof typeof MAIN_LINE_HEIGHTS)[]): number {
  return MAIN_LINE_HEIGHTS.padding + lines.reduce((total, line) => total + MAIN_LINE_HEIGHTS[line] + MAIN_LINE_HEIGHTS.gap, 0);
}

export function numeralSize(text: string, band: boolean, chatRows = 0, context: NumeralContext = "live", scale = 1): string {
  const long = text.replace(/[^0-9]/g, "").length > 4;
  if (chatRows <= 0) return u((band ? (long ? 320 : 380) : long ? 380 : 460) * scale);
  return u((long ? 380 : 460) * chatNumeralShare(chatRows, band, context) * scale);
}

export function ProgressBar({ percent, color }: { percent: number; color: string }) {
  return <div className="tda-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.max(0, percent))}%`, background: color }} /></div>;
}

/** The item title; its owner on a quieter line underneath when the look names owners. */
export function ItemTitle({ title, owner }: { title: string | null; owner?: string }) {
  if (!owner) return title ? <p className="tda-title">{title}</p> : null;
  return (
    <div className="tda-title-block">
      {title ? <p className="tda-title">{title}</p> : null}
      <p className="tda-owner">{owner}</p>
    </div>
  );
}

/** Pre-show, standing by, late, complete, waiting and no show. */
export function IdleMain({ phase, startLine, autoStart, band, chatRows = 0, title, scale = 1, fit = false }: {
  phase: IdlePhase; startLine: ReactNode; autoStart: boolean; band: boolean; chatRows?: number;
  /** Shrink the numerals to the room left (crowded looks). */
  fit?: boolean;
  /** Looks › Timer size: 1, or LARGE_TIMER_SCALE. */
  scale?: number;
  /** Looks › Before the show › Show title: the show's name above the countdown. */
  title?: string;
}) {
  const heading = title ? <p className="tda-title">{title}</p> : null;
  if (phase.kind === "countdown" || phase.kind === "starting") {
    const remaining = phase.kind === "countdown" ? phase.remainingMs : 0;
    const step = phase.kind === "countdown" ? phase.step : "final";
    const text = formatCountdown(remaining, step);
    const color = step === "final" ? DISPLAY_TOKENS.danger : step === "minute" ? DISPLAY_TOKENS.warn : DISPLAY_TOKENS.ink;
    const draining = step === "minute" || step === "final";
    const size = step === "far" ? u((chatRows > 0 ? 380 * chatNumeralShare(chatRows, band, "countdown") : band ? 300 : 380) * scale) : numeralSize(text, band, chatRows, "countdown", scale);
    const lines: (keyof typeof MAIN_LINE_HEIGHTS)[] = ["label", ...(title ? ["title" as const] : []), ...(draining ? ["bar" as const] : []), ...(startLine ? ["sub" as const] : []), ...(autoStart ? ["auto" as const] : [])];
    return (
      <main className={fit ? "tda-main tda-main-fit" : "tda-main"} key="countdown">
        {heading}
        <p className="tda-label">Starts in</p>
        <p className="tda-num" style={{ fontSize: fit ? fitNumerals(size, reservedFor(lines)) : size, color }} aria-label={`Starts in ${text}`}>{text}</p>
        {draining ? <ProgressBar percent={finalMinuteFraction(remaining) * 100} color={color} /> : null}
        {startLine}
        {autoStart ? <p className="tda-auto"><Zap aria-hidden="true" style={{ width: "0.9em", height: "0.9em" }} />Starts automatically</p> : null}
      </main>
    );
  }
  if (phase.kind === "late") {
    const text = formatLate(phase.lateMs);
    return (
      <main className={fit ? "tda-main tda-main-fit" : "tda-main"} key="late">
        {heading}
        <p className="tda-label">Late by</p>
        <p className="tda-num" style={{ fontSize: fit ? fitNumerals(numeralSize(text, band, chatRows, "late", scale), reservedFor(["label", ...(title ? ["title" as const] : []), ...(startLine ? ["sub" as const] : [])])) : numeralSize(text, band, chatRows, "late", scale), color: DISPLAY_TOKENS.warn }}>{text}</p>
        {startLine}
      </main>
    );
  }
  const words = {
    "standing-by": ["Standing by", startLine],
    between: ["Standing by", null],
    complete: ["Show complete", null],
    waiting: ["Waiting to start", <p className="tda-sub" key="sub">No start time is set for this show</p>],
    "no-show": ["No show today", <p className="tda-sub" key="sub">Nothing is scheduled on this display</p>],
  }[phase.kind] as [string, ReactNode];
  return (
    <main className="tda-main" key={phase.kind}>
      {phase.kind === "standing-by" || phase.kind === "waiting" ? heading : null}
      <p className="tda-words">{words[0]}</p>
      {words[1]}
    </main>
  );
}

export function ConnectingScreen() {
  return (
    <div className="tda" style={{ alignItems: "center", justifyContent: "center", gap: 18 }}>
      <style dangerouslySetInnerHTML={{ __html: TIMER_SCREEN_CSS }} />
      <CalmDots />
      <p role="status" style={{ fontSize: uf(30, 16), color: DISPLAY_TOKENS.ink2 }}>Connecting to ShowPilot…</p>
    </div>
  );
}

export function idleBadge(phase: IdlePhase): Badge | null {
  switch (phase.kind) {
    case "countdown":
      return phase.step === "minute" || phase.step === "final" ? { label: "Starting soon", tone: "warn" } : { label: "Pre-show", tone: "neutral" };
    case "starting": return { label: "Starting soon", tone: "warn" };
    case "late": return { label: "Late", tone: "warn" };
    case "complete": return { label: "Complete", tone: "neutral" };
    case "no-show": return null;
    default: return { label: "Standing by", tone: "neutral" };
  }
}
