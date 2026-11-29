import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { IdleMain, idleBadge } from "./TimerScreenA";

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
