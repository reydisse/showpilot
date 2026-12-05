import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChatEventBand, DisplayFooter, IdleMain, ItemTitle, LARGE_TIMER_SCALE, ProgressBar, fitNumerals, reservedFor, TimecodeBlock, TimerShell, numeralSize } from "@/components/display/TimerScreenA";
import type { DisplayChatRow } from "@/lib/display-chat-events";
import type { DisplayLook } from "@/lib/display-looks";

// Draws the real display at 1920 × 1080 inside a scaled frame, with sample data.
// The display sizes itself in vw/vh, so it renders into an iframe of that size.

export type PreviewState = "live" | "pre-show" | "no-signal";
const SAMPLE_LATER = [
  { title: "Message", duration: "25:00", owner: "Pastor Mike" },
  { title: "Response Song", duration: "4:00", owner: "Worship Team" },
];
const SAMPLE_ROWS: DisplayChatRow[] = [
  { id: "sample-cue", kind: "cue", text: "Standby: lyrics on screen for verse 2", senderName: "Jordan Lee", timestamp: Date.UTC(2026, 10, 29, 15, 41, 16), remainingMs: 21_000 },
];

function ScaledFrame({ children, label, width }: { children: ReactNode; label: string; width?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(width ? width / 1920 : 0.25);
  const [body, setBody] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (width || !box.current) return;
    const node = box.current;
    const observer = new ResizeObserver(() => setScale(node.clientWidth / 1920));
    observer.observe(node);
    setScale(node.clientWidth / 1920);
    return () => observer.disconnect();
  }, [width]);
  const attach = (frame: HTMLIFrameElement | null) => {
    const doc = frame?.contentDocument;
    if (!doc || doc.body.dataset.ready) return;
    doc.body.dataset.ready = "1";
    doc.body.style.margin = "0";
    doc.body.style.height = "1080px";
    doc.body.style.background = "#0b0b0c";
    // The app's fonts (Inter) and resets.
    for (const node of Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))) doc.head.appendChild(node.cloneNode(true));
    setBody(doc.body);
  };
  return (
    <div ref={box} className="relative w-full overflow-hidden rounded-lg border border-[var(--sa-border-strong)] bg-[#0b0b0c]" style={{ aspectRatio: "16 / 9", width }}>
      <iframe
        ref={attach}
        title={label}
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-0 origin-top-left border-0"
        style={{ width: 1920, height: 1080, transform: `scale(${scale})` }}
      />
      {body ? createPortal(<div style={{ height: "100vh" }}>{children}</div>, body) : null}
    </div>
  );
}

/** The screen a look draws, with sample show, cue and times. Never touches a live screen. */
export function LookPreview({ look, state = "live", width }: { look: DisplayLook; state?: PreviewState; width?: number }) {
  const show = look.blocks;
  const operator = look.audience === "operator";
  const rows = operator ? SAMPLE_ROWS.filter((row) => (row.kind === "cue" ? show["chat-cues"] : show["chat-alerts"])) : [];
  const preShow = state === "pre-show";
  const scale = look.timerSize === "large" ? LARGE_TIMER_SCALE : 1;
  const fit = look.timerSize === "large" || show["show-end"] || (show.next && look.nextCount > 1);
  // A fixed state: the preview never runs a clock.
  const tcPreview = {
    display: "01:02:14:08",
    view: state === "no-signal"
      ? { line: "MTC · Signal lost · held", lineTone: "warn" as const, digitsTone: "ink3" as const, dashes: false, stageHeld: true }
      : { line: "MTC · Locked", lineTone: "ok" as const, digitsTone: "ink" as const, dashes: false, stageHeld: false },
  };
  const elapsed = operator && show.elapsed && !preShow ? "00:41:12" : undefined;
  const footer = show.next || elapsed ? (
    <DisplayFooter label={preShow ? "First up" : "Next"} title="Welcome and Announcements" owner={look.nextOwner ? "Sam Rivera" : undefined} duration="3:00" later={SAMPLE_LATER.slice(0, look.nextCount - 1).map((item) => ({ ...item, owner: look.nextOwner ? item.owner : undefined }))} elapsed={elapsed} showNext={show.next} elapsedFirst={look.footerOrder[0] === "elapsed"} />
  ) : null;
  return (
    <ScaledFrame label={`Preview of ${look.name}`} width={width}>
      <TimerShell
        name={operator && show["show-name"] ? "Traditional Service" : ""}
        date={preShow && operator && show["show-name"] ? "Sunday, Nov 29" : undefined}
        badge={operator && show["status-badge"] ? (preShow ? { label: "Pre-show", tone: "neutral" } : { label: "Live", tone: "ok" }) : null}
        clock={show.clock ? sampleClock(preShow ? [9, 48, 3] : [10, 41, 26], look) : ""}
        quietClock={!operator}
        headerRight={look.headerOrder}
        timecode={show.timecode ? <TimecodeBlock sample={null} connected audience={look.audience} sourceLine={look.timecodeSourceLine} rule={show.clock} preview={tcPreview} /> : null}
        reconnecting={null}
        overtime="none"
        chat={rows.length ? <ChatEventBand rows={rows} connected formatTime={() => "10:41:16 AM"} /> : null}
        message={null}
        slide={null}
        footer={footer}
        controls={null}
      >
        {preShow ? (
          <IdleMain phase={{ kind: "countdown", remainingMs: 41 * 60_000 + 57_000, step: "hour" }} startLine={<p className="tda-sub">{operator ? "Scheduled start" : "Starts at"} <strong>10:30 AM</strong></p>} autoStart={false} band={false} chatRows={rows.length} title={show["preshow-title"] ? "Traditional Service" : undefined} scale={scale} fit={fit} />
        ) : (
          <main className={fit ? "tda-main tda-main-fit" : "tda-main"}>
            {operator && show["item-type"] ? <span className="tda-chip">Song</span> : null}
            <ItemTitle title={show["item-title"] ? "Praise and Worship" : null} owner={show["item-owner"] ? "Worship Team" : undefined} />
            <p className="tda-num" style={{ fontSize: fit
              ? fitNumerals(numeralSize("12:34", false, rows.length, "live", scale), reservedFor([
                ...(operator && show["item-type"] ? ["chip" as const] : []),
                ...(show["item-title"] ? ["title" as const] : []),
                ...(show["item-owner"] ? ["owner" as const] : []),
                ...(show.progress ? ["bar" as const] : []),
                ...(show["show-end"] ? ["sub" as const] : []),
              ]))
              : numeralSize("12:34", false, rows.length, "live", scale), color: "#f4f4f5" }}>12:34</p>
            {show.progress ? <ProgressBar percent={42} color="#f4f4f5" /> : null}
            {show["show-end"] ? <p className="tda-sub">Show ends <strong>11:42 AM</strong> · 1:00:34 left</p> : null}
          </main>
        )}
      </TimerShell>
    </ScaledFrame>
  );
}

/** The sample clock in the look's format; "org" previews as 12-hour. */
function sampleClock([hour, minute, second]: [number, number, number], look: DisplayLook): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const seconds = look.clockSeconds ? `:${pad(second)}` : "";
  if (look.clockFormat === "24hr") return `${pad(hour)}:${pad(minute)}${seconds}`;
  return `${hour % 12 || 12}:${pad(minute)}${seconds} ${hour < 12 ? "AM" : "PM"}`;
}
