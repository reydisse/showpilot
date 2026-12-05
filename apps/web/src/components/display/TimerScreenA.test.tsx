import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ChatEventBand, DisplayFooter, IdleMain, ItemTitle, TimecodeBlock, chatNumeralShare, idleBadge, numeralSize } from "./TimerScreenA";

afterEach(cleanup);

describe("timer display idle screens", () => {
  it("counts down with the start line and says when the show starts automatically", () => {
    render(<IdleMain phase={{ kind: "countdown", remainingMs: 41 * 60_000 + 57_000, step: "hour" }} startLine={<p>Scheduled start 10:30 AM</p>} autoStart band={false} />);
    expect(screen.getByText("Starts in")).toBeTruthy();
    expect(screen.getByText("41:57")).toBeTruthy();
    expect(screen.getByText("Scheduled start 10:30 AM")).toBeTruthy();
    expect(screen.getByText("Starts automatically")).toBeTruthy();
  });

  it("shows Late by with the scheduled start, and the words states", () => {
    render(<IdleMain phase={{ kind: "late", lateMs: 252_000 }} startLine={<p>Scheduled start 10:30 AM</p>} autoStart={false} band={false} />);
    expect(screen.getByText("Late by")).toBeTruthy();
    expect(screen.getByText("04:12")).toBeTruthy();
    cleanup();
    render(<IdleMain phase={{ kind: "waiting" }} startLine={null} autoStart={false} band={false} />);
    expect(screen.getByText("Waiting to start")).toBeTruthy();
    expect(screen.getByText("No start time is set for this show")).toBeTruthy();
  });

  it("labels each phase with the right badge", () => {
    expect(idleBadge({ kind: "countdown", remainingMs: 3_000_000, step: "hour" })).toEqual({ label: "Pre-show", tone: "neutral" });
    expect(idleBadge({ kind: "countdown", remainingMs: 30_000, step: "minute" })).toEqual({ label: "Starting soon", tone: "warn" });
    expect(idleBadge({ kind: "late", lateMs: 20_000 })).toEqual({ label: "Late", tone: "warn" });
    expect(idleBadge({ kind: "complete" })).toEqual({ label: "Complete", tone: "neutral" });
    expect(idleBadge({ kind: "no-show" })).toBeNull();
  });
});

describe("chat cues and alerts on the operator screen", () => {
  it("gives the rows room: 93% with one row, 76% with two, 65% beside a stage message, 87% before the show, 83% for Late by", () => {
    expect(chatNumeralShare(0, false)).toBe(1);
    expect(chatNumeralShare(1, false)).toBe(0.93);
    expect(chatNumeralShare(2, false)).toBe(0.76);
    expect(chatNumeralShare(1, true)).toBe(0.65);
    expect(chatNumeralShare(2, false, "countdown")).toBe(0.87);
    expect(chatNumeralShare(1, false, "late")).toBe(0.83);
    // Without rows the numerals keep today's sizes exactly.
    expect(numeralSize("12:34", false)).toBe(numeralSize("12:34", false, 0));
    expect(numeralSize("12:34", true)).toBe(numeralSize("12:34", true, 0));
  });

  it("draws two rows, alerts first, with +N more, and dims while reconnecting", () => {
    const row = (id: string, kind: "alert" | "cue", timestamp: number) => ({ id, kind, text: `${kind} ${id}`, senderName: "Jordan Lee", timestamp, remainingMs: 10_000 });
    const { container, rerender } = render(<ChatEventBand rows={[row("1", "cue", 1), row("2", "alert", 2), row("3", "cue", 3), row("4", "cue", 4)]} connected formatTime={() => "10:41 AM"} />);
    const texts = [...container.querySelectorAll(".tda-cue-text")].map((node) => node.textContent);
    expect(texts).toEqual(["alert 2", "cue 4"]);
    expect(screen.getByText("+2 more")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("alert 2");
    expect(container.querySelector(".tda-band-dim")).toBeNull();
    rerender(<ChatEventBand rows={[row("1", "cue", 1)]} connected={false} formatTime={() => "10:41 AM"} />);
    expect(container.querySelector(".tda-band-dim")).not.toBeNull();
    rerender(<ChatEventBand rows={[]} connected formatTime={() => "10:41 AM"} />);
    expect(container.querySelector(".tda-band")).toBeNull();
  });
});

describe("timecode block", () => {
  const held = { display: "01:02:14:08", view: { line: "MTC · Signal lost · held", lineTone: "warn" as const, digitsTone: "ink3" as const, dashes: false, stageHeld: true } };
  it("gives operators the source and state line, and stage only TC, the digits and Held", () => {
    const { container, rerender } = render(<TimecodeBlock sample={null} connected audience="operator" sourceLine rule preview={held} />);
    expect(container.textContent).toContain("MTC · Signal lost · held");
    expect(container.textContent).toContain("01:02:14:08");
    rerender(<TimecodeBlock sample={null} connected audience="operator" sourceLine={false} rule preview={held} />);
    expect(container.textContent).not.toContain("Signal lost");
    rerender(<TimecodeBlock sample={null} connected audience="stage" sourceLine rule preview={held} />);
    expect(container.textContent).toBe("TC01:02:14:08Held");
  });

  it("draws nothing for a show without timecode", () => {
    const { container } = render(<TimecodeBlock sample={null} connected audience="operator" sourceLine rule />);
    expect(container.innerHTML).toBe("");
  });
});

describe("look options: show title, owners", () => {
  it("puts the show title above the countdown, Late by and Standing by, and leaves it off when not asked", () => {
    const { unmount } = render(<IdleMain phase={{ kind: "countdown", remainingMs: 600_000, step: "hour" }} startLine={null} autoStart={false} band={false} title="Traditional Service" />);
    const main = screen.getByRole("main");
    expect(main.firstElementChild?.textContent).toBe("Traditional Service");
    unmount();
    render(<IdleMain phase={{ kind: "standing-by" }} startLine={null} autoStart={false} band={false} title="Traditional Service" />);
    expect(screen.getByText("Traditional Service")).toBeTruthy();
    cleanup();
    render(<IdleMain phase={{ kind: "countdown", remainingMs: 600_000, step: "hour" }} startLine={null} autoStart={false} band={false} />);
    expect(screen.queryByText("Traditional Service")).toBeNull();
  });

  it("puts the owner on a line under the title, and the plain title when there is no owner", () => {
    const { container, unmount } = render(<ItemTitle title="Praise and Worship" owner="Worship Team" />);
    expect([...container.querySelector(".tda-title-block")!.children].map((node) => node.textContent)).toEqual(["Praise and Worship", "Worship Team"]);
    unmount();
    const plain = render(<ItemTitle title="Praise and Worship" />);
    expect(plain.container.innerHTML).toBe('<p class="tda-title">Praise and Worship</p>');
  });

  it("keeps the next item and its bold time together, with the owner at the right end of the footer", () => {
    const { container } = render(<DisplayFooter label="First up" title="Welcome" owner="Pastor Mike" duration="3:00" />);
    const [left, right] = [...container.querySelector("footer")!.children];
    expect(left.textContent).toBe("First upWelcome3:00");
    expect(screen.getByText("3:00").className).toContain("tda-foot-time");
    expect(right.firstElementChild?.textContent).toBe("Pastor Mike");
  });
});

describe("Next with several items", () => {
  it("lists later items under Next on one title edge, each with its time and owner", () => {
    const { container } = render(<DisplayFooter label="Next" title="Welcome" owner="Pastor Mike" duration="3:00" later={[{ title: "Message", duration: "25:00", owner: "Pastor John" }, { title: "Response Song", duration: "4:00" }]} />);
    const rows = [...container.querySelectorAll(".tda-foot-row")];
    expect(rows.map((row) => row.textContent)).toEqual(["NextWelcome3:00Pastor Mike", "NextMessage25:00Pastor John", "NextResponse Song4:00"]);
    expect(rows[1].querySelector(".tda-foot-label")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("draws one row, as today, without later items", () => {
    const { container } = render(<DisplayFooter label="Next" title="Welcome" duration="3:00" />);
    expect(container.querySelector(".tda-foot-list")).toBeNull();
  });
});
