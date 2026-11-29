import { QuietActivity } from "@/components/ui/QuietActivity";
import { useShowCreation } from "@/hooks/useShowCreation";
import { CreationRecovery } from "@/components/shows/CreationRecovery";
import { useDutyRoster } from "@/hooks/useDutyRoster";
import { DutyRosterFeedback } from "@/components/settings/DutyRosterFeedback";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import type { DutyRosterCommand } from "@/lib/duty-roster-contract";
import { workspaceCopy, type WorkspaceTerms } from "@showpilot/shared";
import { useTerms as useWorkspaceTerms } from "@/components/workspace/WorkspaceProvider";
/**
 * Production manager widgets.
 *
 * Every widget here answers "what would the PM do in the next ten
 * minutes?" A widget that can only report a healthy count is not in
 * this file.
 *
 * Region assignment is deliberate: the wide column carries the things
 * you read and act on, the rail carries the things you glance at.
 */

import { Link, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleAlert, CircleCheck, CircleStop, Clapperboard, Copy, Expand, History, ListChecks, Lock, Pause, Play, Radio, RadioTower, RotateCcw, ShieldCheck, TimerReset, TriangleAlert, UserCheck, Users } from "lucide-react";
import { ControlTile, TmPanel, tmEyebrow, tmLink, tmSecondary, toneText, type Tone } from "./tm-a";
import { useNow, type WidgetDefinition } from "./widget";
import { formatDuration } from "@/lib/rundown-timing";
import type {
  AttentionItem,
  CrewPosition,
  Health,
  PmDashboardModel,
} from "@/lib/pm-dashboard-derive";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useRundownSync } from "@/hooks/useRundownSync";
import { useShowEndConfirmation } from "@/hooks/useShowEndConfirmation";
import { nextPlayableItem } from "@/lib/rundown-transport";
import type { RundownState } from "@/types/rundown";
import { isHeaderItem } from "@/types/rundown";

export interface PmWidgetModel {
  terms: WorkspaceTerms;
  model: PmDashboardModel;
  rundownState: RundownState;
  slug: string;
  orgId: string;
  showId: string | null;
  userId: string;
  canManageDuty: boolean;
}

type PmWidget = WidgetDefinition<PmWidgetModel>;

const controlPadWidget: PmWidget = {
  id: "control-pad",
  title: "Rundown control",
  phases: "all",
  region: "banner",
  isRelevant: ({ rundownState }) => rundownState.items.some((item) => !isHeaderItem(item)),
  render: ({ model, rundownState, orgId, showId }) => (
    <PmControlPad orgId={orgId} serviceDate={model.serviceDate} showId={showId} initialState={rundownState} />
  ),
};

function PmControlPad({ orgId, serviceDate, showId, initialState }: {
  orgId: string;
  serviceDate: string;
  showId: string | null;
  initialState: RundownState;
}) {
  const { items, timer, hydrated, connected, stateServiceDate, stateShowId, stateInitialized, sendCommand, seedState } = useRundownSync(orgId, serviceDate, showId ?? undefined);
  const seededRef = useRef(false);

  useEffect(() => {
    seededRef.current = false;
  }, [serviceDate, showId]);

  useEffect(() => {
    if (!hydrated || seededRef.current) return;
    const sameRoom = stateServiceDate === serviceDate && (!showId || stateShowId === showId);
    if (sameRoom && !stateInitialized) {
      seedState(initialState.items, initialState.timer);
    }
    if (sameRoom) seededRef.current = true;
  }, [hydrated, initialState, seedState, serviceDate, showId, stateInitialized, stateServiceDate, stateShowId]);

  const activeItems = stateInitialized ? items : initialState.items;
  const activeTimer = stateInitialized ? timer : initialState.timer;
  const playable = activeItems.filter((item) => !isHeaderItem(item));
  const current = playable.find((item) => item.id === activeTimer.currentItemId) ?? null;
  const first = playable.find((item) => item.status !== "complete") ?? playable[0];
  const { requestEndShow, endShowDialog } = useShowEndConfirmation(
    { orgId, showId, serviceDate }, () => sendCommand("timer-stop"),
    !connected ? "Reconnect to live state before ending this show." : activeTimer.playback === "stop" ? "This show is already stopped." : undefined,
  );
  const command = (action: string, payload?: Record<string, unknown>) => {
    if (!connected) return;
    if (action === "timer-stop" || (action === "timer-next" && !nextPlayableItem(activeItems, activeTimer.currentItemId))) {
      requestEndShow();
      return;
    }
    sendCommand(action, payload);
  };
  const start = () => {
    if (!first) return;
    command("timer-start", { itemId: first.id });
  };
  const pause = () => {
    command("timer-pause");
  };
  const resume = () => {
    command("timer-resume");
  };
  const stop = () => command("timer-stop");
  const adjust = (deltaMs: number) => command("timer-adjust", { deltaMs });
  const now = useNow(1_000);
  const elapsedMs = activeTimer.elapsed + (now !== null && activeTimer.playback === "play" && activeTimer.startedAt ? now - activeTimer.startedAt : 0);
  const remainingMs = current && activeTimer.mode === "count-down" ? current.duration - elapsedMs : null;
  const displayedTime = formatDuration(remainingMs ?? elapsedMs);
  const displayedTimeLabel = remainingMs === null ? "Elapsed" : "Remaining";
  const playback = timer.playback;
  const runState = playback === "play" ? { label: "Playing", tone: "ok" as Tone } : playback === "pause" ? { label: "Paused", tone: "warn" as Tone } : { label: "Stopped", tone: "muted" as Tone };
  const late = remainingMs !== null && remainingMs <= 30_000 ? "danger" : remainingMs !== null && remainingMs <= 120_000 ? "warn" : null;

  return (
    <section aria-label="Production control pad" className="overflow-hidden rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)]">
      {endShowDialog}
      <header className="flex flex-wrap items-center gap-3 px-4 py-3">
        <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--sa-border-strong)] text-[var(--sa-ink-2)]"><RadioTower className="h-4 w-4" strokeWidth={1.75} /></span>
        <div className="min-w-0 flex-1"><h2 className="text-[13px] font-semibold text-board-text">Production control pad</h2><p className="truncate text-xs tabular-nums text-[var(--sa-ink-2)]">{current?.title ?? first?.title ?? "No playable rundown item"} · {displayedTime}</p></div>
        <span role="status" className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium ${runState.tone === "ok" ? "border-[var(--sa-ok)]/40 bg-[var(--sa-ok)]/10 text-[var(--sa-ok)]" : runState.tone === "warn" ? "border-[var(--sa-warn)]/40 bg-[var(--sa-warn)]/10 text-[var(--sa-warn)]" : "border-[var(--sa-border-strong)] text-[var(--sa-ink-2)]"}`}>
          <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${runState.tone === "ok" ? "bg-[var(--sa-ok)]" : runState.tone === "warn" ? "bg-[var(--sa-warn)]" : "shadow-[inset_0_0_0_1.5px_var(--sa-ink-3)]"}`} />{runState.label}
        </span>
        {playback === "stop" ? <button type="button" onClick={start} disabled={!connected || !first} className={tmSecondary}><Play className="h-3.5 w-3.5" />Start</button> : null}
      </header>
      {!connected && <p role="status" className="px-4 pb-2 text-xs text-[var(--sa-warn)]">Offline. Reconnect to control this show.</p>}
      {playback !== "stop" ? (
        <div className="grid grid-cols-2 gap-2 border-t border-[var(--sa-border)] p-3 sm:grid-cols-4 xl:grid-cols-7">
          {playback === "play" ? (
            <ControlTile icon={Pause} label="Pause" detail="Hold timer" onClick={pause} disabled={!connected} />
          ) : (
            <ControlTile icon={Play} label="Resume" detail="Continue timer" onClick={resume} disabled={!connected} />
          )}
          <ControlTile icon={CircleStop} label="Stop" detail="Stop transport" onClick={stop} disabled={!connected} danger />
          <ControlTile icon={ChevronLeft} label="Previous" detail="Previous item" onClick={() => command("timer-prev")} disabled={!connected} />
          <ControlTile icon={ChevronRight} label="Next" detail="Advance item" onClick={() => command("timer-next")} disabled={!connected} />
          <ControlTile icon={TimerReset} label="+1 minute" detail="Add time" onClick={() => adjust(60_000)} disabled={!connected} />
          <ControlTile icon={RotateCcw} label="−1 minute" detail="Subtract time" onClick={() => adjust(-60_000)} disabled={!connected} />
          <div className="flex min-h-[86px] flex-col justify-center rounded-lg border border-[var(--sa-border)] px-3.5 py-3">
            <span className={`text-[22px] font-semibold leading-tight tabular-nums ${late ? toneText[late] : "text-board-text"}`}>{displayedTime}</span>
            <span className="text-xs text-[var(--sa-ink-2)]">{displayedTimeLabel}</span>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** Sidebar's pattern for building an org-relative typed link target. */
function orgLink(slug: string, path: string) {
  return `/${slug}/${path}` as unknown as Parameters<typeof Link>[0]["to"];
}

export const HEALTH_TONE: Record<Health, Tone> = { ok: "ok", warn: "warn", fail: "danger" };
export const HEALTH_ICON: Record<Health, React.ElementType> = { ok: CircleCheck, warn: TriangleAlert, fail: CircleAlert };

function HealthIcon({ status, className = "" }: { status: Health; className?: string }) {
  const Icon = HEALTH_ICON[status];
  return <Icon aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${toneText[HEALTH_TONE[status]]} ${className}`} strokeWidth={1.75} />;
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-[13px] text-[var(--sa-ink-2)]">{children}</p>;
}

function Count({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-[var(--sa-surface-2)] px-1.5 text-xs font-medium tabular-nums text-[var(--sa-ink-2)]">{children}</span>;
}

/** A small bordered link-button for a row or panel action. */
function ActionLink({ to, children, label }: { to: Parameters<typeof Link>[0]["to"]; children: React.ReactNode; label?: string }) {
  return <Link to={to} aria-label={label} className={`${tmSecondary} shrink-0`}>{children}</Link>;
}

function initialsOf(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";
}

function timeOfDay(ms: number | null): string {
  if (ms === null) return "--:--";
  return new Date(ms).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

function longDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

// ─── Attention queue ─────────────────────────────────────────

const SOURCE_TAG: Record<AttentionItem["source"], string> = {
  incident: "incident", equipment: "equipment", rundown: "rundown", checklist: "checklist", stream: "stream", notification: "notice", crew: "crew",
};

function AttentionRow({ item, slug }: { item: AttentionItem; slug: string }) {
  const critical = item.severity === "critical";
  const Icon = critical ? CircleAlert : item.severity === "warning" ? TriangleAlert : CircleCheck;
  return (
    <li className={`flex min-w-0 items-center gap-3 border-t border-[var(--sa-border)] py-2.5 pr-4 ${critical ? "border-l-2 border-l-[var(--sa-danger)] bg-[var(--sa-danger)]/[0.04] pl-[14px]" : "pl-4"}`}>
      <Icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${critical ? "text-[var(--sa-danger)]" : item.severity === "warning" ? "text-[var(--sa-warn)]" : "text-[var(--sa-ink-3)]"}`} strokeWidth={1.75} />
      <span className="sr-only">{critical ? "Critical:" : item.severity === "warning" ? "Warning:" : "Info:"}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium leading-snug text-board-text">{item.title}</p>
        <p className="truncate text-xs leading-snug text-[var(--sa-ink-2)]">{item.detail}</p>
      </div>
      <span className="shrink-0 font-mono text-[11px] text-[var(--sa-ink-3)] max-sm:hidden">{SOURCE_TAG[item.source]}</span>
      {item.actionPath && <ActionLink to={orgLink(slug, item.actionPath)}>{item.actionLabel}</ActionLink>}
    </li>
  );
}

const attentionWidget: PmWidget = {
  id: "attention",
  title: "Needs attention",
  phases: "all",
  region: "main",
  render: ({ terms: workspaceTerms, model, slug }) => (
    <TmPanel label="Needs attention" icon={TriangleAlert} title="Needs attention" subtitle={<span className="inline-flex items-center gap-2"><Count>{model.attention.length}</Count>{model.attention.length ? (model.phase === "live" ? "Live" : "Most urgent first") : null}</span>}>
      {model.attention.length === 0 ? (
        <Empty>{workspaceCopy("Nothing outstanding. This service is clear.", workspaceTerms)}</Empty>
      ) : (
        <ul className="-mx-4 -mb-4 mt-1">
          {model.attention.slice(0, 8).map((item) => (
            <AttentionRow key={item.id} item={item} slug={slug} />
          ))}
        </ul>
      )}
    </TmPanel>
  ),
};

// ─── Rundown health ──────────────────────────────────────────

const rundownHealthWidget: PmWidget = {
  id: "rundown-health",
  title: "Rundown",
  phases: "all",
  region: "main",
  // With no rundown there is no health to report, and the plan-next
  // widget already makes the ask. One message, one place.
  isRelevant: ({ model }) => model.rundownHealth.itemCount > 0,
  render: ({ model, slug }) => {
    const health = model.rundownHealth;
    // The rundown durations are the source of truth for service length.
    // A separately configured window is only an optional comparison target.
    const judged = health.windowMs !== null && health.deltaMs !== null;
    const delta = health.deltaMs ?? 0;
    const over = judged && delta > 0;

    return (
      <TmPanel label="Rundown" icon={ListChecks} title="Rundown" action={<ActionLink to={orgLink(slug, "rundown")}>Open rundown</ActionLink>}>
        <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
          <div className="min-w-0">
            <p className="flex items-baseline gap-2">
              <span className={`text-[28px] font-semibold leading-none tabular-nums ${judged ? (over ? toneText.danger : toneText.ok) : "text-board-text"}`}>
                {judged ? `${over ? "+" : ""}${formatDuration(delta)}` : formatDuration(health.plannedMs, true)}
              </span>
              <span className="text-[13px] font-medium text-board-text">{judged ? (over ? "over window" : "under window") : "planned runtime"}</span>
            </p>
            <p className="mt-1.5 text-xs text-[var(--sa-ink-2)]">
              {judged
                ? `Planned ${formatDuration(health.plannedMs, true)} · window ${formatDuration(health.windowMs as number, true)}`
                : "Calculated automatically from rundown item durations"}
            </p>
          </div>
          <dl className="flex flex-wrap items-start gap-x-8 gap-y-3">
            <HealthStat label="No duration" value={health.missingDuration} tone="fail" />
            <HealthStat label="No owner" value={health.missingOwner} tone="warn" />
            <HealthStat label="Hard stops" value={health.hardStopConflicts} tone="fail" />
            <HealthStat label="Items" value={health.itemCount} tone="ok" neutral />
          </dl>
        </div>
      </TmPanel>
    );
  },
};

function HealthStat({
  label,
  value,
  tone,
  neutral = false,
}: {
  label: string;
  value: number;
  tone: "ok" | "warn" | "fail";
  neutral?: boolean;
}) {
  const highlight = !neutral && value > 0;
  return (
    <div className="flex flex-col-reverse">
      <dt className={`${tmEyebrow} mt-1`}>{label}</dt>
      <dd className={`text-lg font-semibold leading-none tabular-nums ${highlight ? toneText[HEALTH_TONE[tone]] : "text-board-text"}`}>{value}</dd>
    </div>
  );
}

// ─── Readiness ───────────────────────────────────────────────

const readinessWidget: PmWidget = {
  id: "readiness",
  title: "Readiness",
  phases: "all",
  region: "rail",
  render: ({ model }) => (
    <TmPanel label="Readiness" icon={ShieldCheck} title="Readiness" action={<HealthPill status={model.readiness.status}>{model.readiness.score}%</HealthPill>}
      footer={<p className="text-xs text-[var(--sa-ink-3)]">Factors that don't apply yet are left out of the score.</p>}>
      <ul className="space-y-2.5">
        {model.readiness.factors.map((factor) => (
          <li key={factor.id} className="grid grid-cols-[auto_96px_minmax(0,1fr)] items-baseline gap-x-2.5">
            <HealthIcon status={factor.status} className="translate-y-[2px]" />
            <span className="text-[13px] font-medium text-board-text">{factor.label}</span>
            <span className="text-[13px] text-[var(--sa-ink-2)]">{factor.detail}</span>
          </li>
        ))}
      </ul>
    </TmPanel>
  ),
};

export function HealthPill({ status, children }: { status: Health; children: React.ReactNode }) {
  const box = status === "ok" ? "border-[var(--sa-ok)]/35 bg-[var(--sa-ok)]/10" : status === "warn" ? "border-[var(--sa-warn)]/35 bg-[var(--sa-warn)]/10" : "border-[var(--sa-danger)]/35 bg-[var(--sa-danger)]/10";
  return <span className={`inline-flex h-6 items-center rounded-md border px-2 text-xs font-semibold tabular-nums ${box} ${toneText[HEALTH_TONE[status]]}`}>{children}</span>;
}

// ─── Department strip ────────────────────────────────────────

const departmentsWidget: PmWidget = {
  id: "departments",
  title: "Departments",
  phases: "all",
  region: "banner",
  render: ({ model }) => (
    <section aria-label="Departments" className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] px-4 py-3">
      <span className={tmEyebrow}>Departments</span>
      {model.departments.map((dept) => (
        <span key={dept.key} className="flex min-w-0 items-center gap-2">
          <HealthIcon status={dept.status} />
          <span className="text-[13px] font-semibold text-board-text">{dept.label}</span>
          <span className="max-w-[220px] truncate text-[13px] text-[var(--sa-ink-2)]">{dept.detail}</span>
        </span>
      ))}
    </section>
  ),
};

// ─── Arrivals ────────────────────────────────────────────────

// Only ever appears during call and live, and at call time it is the
// thing a PM watches hardest — the wide column, not the narrow rail.
const arrivalsWidget: PmWidget = {
  id: "arrivals",
  title: "Arrivals",
  phases: ["call", "live"],
  region: "main",
  isRelevant: ({ model }) => model.arrivals.total > 0,
  render: ({ terms: workspaceTerms, model, slug }) => (
    <TmPanel label="Arrivals" icon={UserCheck} title="Arrivals" subtitle={model.arrivals.expectedKnown ? "Checked in against who's scheduled" : undefined}
      action={<ActionLink to={orgLink(slug, "checkin")}>Check-in</ActionLink>}>
      <p className="flex items-baseline gap-2">
        <span className="text-[26px] font-semibold leading-none tabular-nums text-board-text">{model.arrivals.present}</span>
        <span className="text-[13px] text-[var(--sa-ink-2)]">{model.arrivals.expectedKnown ? `of ${model.arrivals.total} expected` : "on site"}</span>
      </p>
      {!model.arrivals.expectedKnown && (
        <p className="mt-1.5 text-xs text-[var(--sa-ink-2)]">
          {workspaceCopy("Nobody is scheduled for this service, so there is no expected list to compare against — this is just who has checked in.", workspaceTerms)}
        </p>
      )}
      <ul className="mt-3 grid grid-cols-1 gap-x-8 gap-y-2 sm:grid-cols-2">
        {model.arrivals.departments.map((dept) => {
          const status: Health = dept.alarm ? "fail" : dept.present < dept.total ? "warn" : "ok";
          return (
            <li key={dept.key} className="flex items-center gap-2 text-[13px]">
              <HealthIcon status={status} />
              <span className="min-w-0 flex-1 truncate text-board-text">{dept.label}</span>
              {dept.alarm && <span className="text-xs font-medium uppercase tracking-wide text-[var(--sa-danger)]">No-show</span>}
              <span className="tabular-nums text-[var(--sa-ink-2)]">{dept.present}/{dept.total}</span>
            </li>
          );
        })}
      </ul>
    </TmPanel>
  ),
};

// ─── Week ahead ──────────────────────────────────────────────

const weekAheadWidget: PmWidget = {
  id: "week-ahead",
  title: "Week ahead",
  phases: ["planning", "prep", "debrief"],
  region: "rail",
  isRelevant: ({ model }) => model.upcoming.length > 0,
  render: ({ model }) => (
    <TmPanel label="Week ahead" icon={CalendarDays} title="Week ahead" subtitle="Rundown completeness">
      <ul className="divide-y divide-[var(--sa-border)]">
        {model.upcoming.map((service) => (
          <li key={service.showId} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-board-text">
                {new Date(`${service.serviceDate}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}
              </p>
              <p className="truncate text-xs text-[var(--sa-ink-2)]">
                {service.name ? `${service.name} · ` : ""}
                {service.itemCount} {service.itemCount === 1 ? "item" : "items"}
                {service.scheduledStartTime ? "" : " · no start time"}
              </p>
            </div>
            <HealthPill status={service.status}>{service.readiness}%</HealthPill>
          </li>
        ))}
      </ul>
    </TmPanel>
  ),
};

// ─── Live strip ──────────────────────────────────────────────

const liveStripWidget: PmWidget = {
  id: "live-strip",
  title: "On air",
  phases: ["live"],
  region: "banner",
  render: ({ model, slug }) => {
    const health = model.rundownHealth;
    const behind = (health.driftMs ?? 0) > 0;
    return (
      <section aria-label="On air" className="flex flex-wrap items-center gap-x-10 gap-y-3 rounded-xl border border-[var(--sa-danger)]/40 bg-[var(--sa-danger)]/[0.05] px-4 py-3">
        <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[var(--sa-danger)]">
          <Radio aria-hidden="true" className="h-3.5 w-3.5" />On air
        </span>
        <div>
          <p className={tmEyebrow}>Drift</p>
          <p className={`mt-0.5 text-xl font-semibold leading-none tabular-nums ${behind ? toneText.danger : toneText.ok}`}>
            {health.driftMs === null ? "--:--" : `${behind ? "+" : ""}${formatDuration(health.driftMs)}`}
          </p>
        </div>
        <div>
          <p className={tmEyebrow}>Projected end</p>
          <p className="mt-0.5 text-xl font-semibold leading-none tabular-nums text-board-text">{timeOfDay(health.projectedEndMs)}</p>
        </div>
        <span className="ml-auto"><ActionLink to={orgLink(slug, "show")}>Open show</ActionLink></span>
      </section>
    );
  },
};

// ─── Debrief ─────────────────────────────────────────────────

const debriefWidget: PmWidget = {
  id: "debrief",
  title: "Debrief",
  phases: ["debrief"],
  region: "main",
  isRelevant: ({ model }) => model.debrief !== null,
  render: ({ model, slug }) => {
    const debrief = model.debrief;
    if (!debrief) return null;
    const over = (debrief.deltaMs ?? 0) > 0;
    return (
      <TmPanel label="Debrief" icon={History} title="Debrief" action={<ActionLink to={orgLink(slug, "production/incidents")}>Log an incident</ActionLink>}>
        <div className="flex flex-wrap gap-x-10 gap-y-3">
          <DebriefStat label="Planned duration" value={formatDuration(debrief.plannedMs, true)} />
          <DebriefStat label="Elapsed time" value={debrief.actualMs === null ? "--:--" : formatDuration(debrief.actualMs, true)} />
          <DebriefStat label="Over / under" value={debrief.deltaMs === null ? "--:--" : `${over ? "+" : ""}${formatDuration(debrief.deltaMs)}`} tone={over ? "fail" : "ok"} />
          <DebriefStat label="Incidents" value={`${debrief.incidentCount}`} />
        </div>
        {debrief.worstOverruns.length > 0 && (
          <ul className="mt-4 space-y-1.5 border-t border-[var(--sa-border)] pt-3">
            {debrief.worstOverruns.map((item) => (
              <li key={item.id} className="flex items-center justify-between text-[13px]">
                <span className="truncate text-board-text">{item.title}</span>
                <span className="ml-3 shrink-0 tabular-nums text-[var(--sa-danger)]">+{formatDuration(item.overrunMs)}</span>
              </li>
            ))}
          </ul>
        )}
      </TmPanel>
    );
  },
};

function DebriefStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "ok" | "fail";
}) {
  return (
    <div>
      <p className={tmEyebrow}>{label}</p>
      <p className={`mt-1 text-lg font-semibold leading-none tabular-nums ${tone ? toneText[HEALTH_TONE[tone]] : "text-board-text"}`}>{value}</p>
    </div>
  );
}

// ─── Plan next ───────────────────────────────────────────────

const planNextWidget: PmWidget = {
  id: "plan-next",
  title: "Plan the next service",
  phases: ["planning", "prep"],
  region: "main",
  isRelevant: ({ model }) => model.planNext,
  render: (widgetModel) => <PlanNextCard {...widgetModel} />,
};

/**
 * The planning-day job is "make Sunday exist". A link to an empty
 * rundown editor is not that — cloning last service is, because church
 * rotas repeat and nobody wants to retype the same nine items weekly.
 */
function PlanNextCard({ model, slug, orgId, userId }: PmWidgetModel) {
  const workspaceTerms = useWorkspaceTerms();
  const router = useRouter();
  const work = useShowCreation(
    { orgId, userId, entry: `dashboard-next:${model.serviceDate}` },
    { copyFrom: model.lastServiceDate },
    {
      onCreated: async (_result, signal) => {
        await router.invalidate();
        signal.throwIfAborted();
        if (router.state.matches.some((match) => match.status === "error"))
          throw new Error(
            "The show was created, but the dashboard could not refresh.",
          );
      },
    },
  );
  const canClone = work.draft.copyFrom !== null;
  const clone = () => {
    if (work.draft.copyFrom)
      work.submit({
        orgId,
        serviceDate: model.serviceDate,
        copyFrom: work.draft.copyFrom,
      });
  };

  return (
    <TmPanel label="Plan the next service" icon={CalendarDays} title={workspaceCopy("Plan the next service", workspaceTerms)}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[15px] font-medium text-board-text">No rundown items for {longDate(model.serviceDate)}</p>
          <p className="mt-1 text-[13px] text-[var(--sa-ink-2)]">
            {canClone
              ? `Last ${workspaceTerms.event} was ${longDate(model.lastServiceDate as string)}. Copy its rundown to start from where you left off.`
              : "Build a rundown to get the dashboard working for you."}
          </p>
          <CreationRecovery work={work} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {canClone && !work.attempt && (
            <button type="button" onClick={() => void clone()} disabled={work.locked} className={tmSecondary}>
              <Copy className="h-3.5 w-3.5" />
              {workspaceCopy("Copy last service", workspaceTerms)}
            </button>
          )}
          <Link to={orgLink(slug, "rundown")} className={tmSecondary}>
            <Clapperboard className="h-3.5 w-3.5" />
            Start blank
          </Link>
        </div>
      </div>
    </TmPanel>
  );
}

// ─── On the floor ────────────────────────────────────────────

/**
 * Who is physically in the building. A PM glancing up mid-prep wants
 * faces, not a number — recognising that audio has arrived is faster
 * than reading "7 of 12". Most recent arrival sits at the front, so the
 * strip visibly changes as people trickle in.
 */
const onFloorWidget: PmWidget = {
  id: "on-floor",
  title: "On the floor",
  phases: "all",
  region: "banner",
  isRelevant: ({ model }) => model.onFloor.total > 0,
  render: ({ model, slug }) => {
    const { members, total, overflow } = model.onFloor;
    return (
      <section aria-label="On the floor" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] px-4 py-2.5">
        <span className={tmEyebrow}>On the floor</span>
        <div className="flex items-center -space-x-1.5">
          {members.map((member) => (
            <span
              key={member.id}
              title={`${member.name} — ${member.role}${member.sinceMinutes === null ? "" : ` · in ${member.sinceMinutes}m`}`}
              className="relative h-7 w-7 shrink-0 overflow-hidden rounded-full bg-[var(--sa-surface-3)] ring-2 ring-[var(--sa-surface)]"
            >
              {member.photoUrl ? (
                <img src={member.photoUrl} alt={member.name} loading="lazy" decoding="async" className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-[10px] font-semibold text-[var(--sa-ink-2)]">{member.initials}</span>
              )}
            </span>
          ))}
          {overflow > 0 && (
            <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--sa-surface-3)] text-[10px] font-semibold tabular-nums text-[var(--sa-ink-2)] ring-2 ring-[var(--sa-surface)]">+{overflow}</span>
          )}
        </div>
        <span className="text-[13px] text-[var(--sa-ink-2)]"><span className="font-semibold tabular-nums text-board-text">{total}</span> checked in</span>
        <span className="ml-auto"><ActionLink to={orgLink(slug, "checkin")}>Check-in</ActionLink></span>
      </section>
    );
  },
};

// ─── Crew board ──────────────────────────────────────────────

const CREW_STATUS: Record<
  CrewPosition["status"],
  { label: string; dot: Health; className: string }
> = {
  confirmed: { label: "Confirmed", dot: "ok", className: "text-[var(--sa-ok)]" },
  assigned: { label: "Awaiting", dot: "warn", className: "text-[var(--sa-warn)]" },
  declined: { label: "Declined", dot: "fail", className: "text-[var(--sa-danger)]" },
  open: { label: "Open", dot: "fail", className: "text-[var(--sa-danger)]" },
};
const CREW_DOT: Record<Health, string> = { ok: "bg-[var(--sa-ok)]", warn: "bg-[var(--sa-warn)]", fail: "bg-[var(--sa-danger)]" };

const crewWidget: PmWidget = {
  id: "crew",
  title: "Service assignments",
  phases: ["planning", "prep", "call", "live"],
  region: "main",
  render: ({ model, slug }) => <CrewAssignments model={model} slug={slug} />,
};

function CrewAssignments({
  model,
  slug,
}: {
  model: PmDashboardModel;
  slug: string;
}) {
  const workspaceTerms = useWorkspaceTerms();
  const [expanded, setExpanded] = useState(model.crew.positions.length <= 6);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const crew = model.crew;
  const visiblePositions = expanded ? crew.positions : crew.positions.slice(0, 4);
  const pending = [crew.unconfirmed ? `${crew.unconfirmed} ${crew.unconfirmed === 1 ? "person hasn't" : "people haven't"} replied yet` : null, crew.declined ? `${crew.declined} declined` : null, crew.open ? `${crew.open} ${crew.open === 1 ? "position" : "positions"} still open` : null].filter(Boolean).join(" · ");
  const scheduleLink = { to: "/$slug/schedule" as const, params: { slug }, search: { date: model.serviceDate, assignment: undefined } };
  const stats: { label: string; value: string | number; tone: Tone }[] = [
    { label: "Confirmed", value: `${crew.confirmed}/${crew.total}`, tone: crew.total && crew.confirmed === crew.total ? "ok" : crew.confirmed ? "ok" : "muted" },
    { label: "Awaiting", value: crew.unconfirmed, tone: crew.unconfirmed ? "warn" : "muted" },
    { label: "Open", value: crew.open, tone: crew.open ? "danger" : "muted" },
    { label: "Declined", value: crew.declined, tone: crew.declined ? "danger" : "muted" },
  ];
  return (
    <>
      <TmPanel
        label="Service assignments"
        icon={Users}
        title={workspaceCopy("Service assignments", workspaceTerms)}
        subtitle={pending || undefined}
        action={
          <>
            <button type="button" onClick={() => setDetailsOpen(true)} className="inline-flex min-h-8 items-center gap-1.5 px-1.5 text-[13px] font-medium text-[var(--sa-ink-2)] hover:text-board-text max-lg:min-h-11">
              <Expand className="h-3.5 w-3.5" /> View details
            </button>
            <Link {...scheduleLink} className={tmSecondary}>Open schedule</Link>
          </>
        }
      >
        <dl className="mb-1 grid grid-cols-2 overflow-hidden rounded-lg border border-[var(--sa-border)] sm:grid-cols-4">
          {stats.map((stat, index) => (
            <div key={stat.label} className={`flex flex-col-reverse px-4 py-3 ${index ? "border-[var(--sa-border)] sm:border-l" : ""} ${index === 1 ? "border-l max-sm:border-l" : ""} ${index >= 2 ? "max-sm:border-t" : ""} ${index === 3 ? "max-sm:border-l" : ""}`}>
              <dd className={`mt-1 text-[22px] font-semibold leading-tight tabular-nums ${toneText[stat.tone]}`}>{stat.value}</dd>
              <dt className={tmEyebrow}>{stat.label}</dt>
            </div>
          ))}
        </dl>

        {crew.positions.length === 0 ? (
          <div className="pt-3"><Empty>No one is assigned yet. Open the schedule to add positions or assign crew.</Empty></div>
        ) : (
          <ul className="-mx-4 mt-3 border-t border-[var(--sa-border)]">
            {visiblePositions.map((position) => {
              const config = CREW_STATUS[position.status];
              const open = !position.name;
              return (
                <li key={position.id} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-[var(--sa-border)] px-4 py-2.5 sm:grid-cols-[auto_minmax(0,1.3fr)_minmax(0,1fr)_120px]">
                  {open ? (
                    <span aria-hidden="true" className="h-7 w-7 shrink-0 rounded-full border border-dashed border-[var(--sa-border-strong)]" />
                  ) : (
                    <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--sa-surface-3)] text-[10px] font-semibold text-[var(--sa-ink-2)]">{initialsOf(position.name as string)}</span>
                  )}
                  <div className="min-w-0">
                    <p className={`truncate text-[13px] ${open ? "text-[var(--sa-ink-2)]" : "font-semibold text-board-text"}`}>{position.name ?? "Open — nobody assigned"}</p>
                    <p className="truncate text-xs text-[var(--sa-ink-2)] sm:hidden">{position.department} · {position.role}</p>
                  </div>
                  <p className="truncate text-[13px] text-[var(--sa-ink-2)] max-sm:hidden">{position.role}<span className="text-[var(--sa-ink-3)]"> · {position.department}</span></p>
                  {open ? (
                    <Link {...scheduleLink} className={`${tmSecondary} justify-self-start`} aria-label={`Assign ${position.role}`}>Assign</Link>
                  ) : (
                    <span className={`inline-flex items-center gap-1.5 text-[13px] ${config.className}`}>
                      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${CREW_DOT[config.dot]}`} />{config.label}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {crew.positions.length > 4 ? (
          <button type="button" onClick={() => setExpanded((value) => !value)} className="-mb-2 flex min-h-11 w-full items-center justify-center gap-1.5 text-[13px] font-medium text-[var(--sa-ink-2)] hover:text-board-text">
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            {expanded ? "Collapse assignments" : `Show all ${crew.positions.length} assignments`}
          </button>
        ) : null}
      </TmPanel>
      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent className="schedule-a max-h-[85vh] overflow-y-auto rounded-[14px] border-[var(--sa-border-strong)] bg-[var(--sa-surface)] sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="text-board-text">
              {workspaceCopy("Service assignments", workspaceTerms)}
            </DialogTitle>
            <DialogDescription>{longDate(model.serviceDate)} · response details and notes</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {crew.positions.map((position) => {
              const config = CREW_STATUS[position.status];
              return (
                <div key={position.id} className="rounded-lg border border-[var(--sa-border)] bg-board-bg p-3">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-[13px] font-semibold text-board-text">{position.name ?? "Open position"}</p>
                      <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${config.className}`}><span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${CREW_DOT[config.dot]}`} />{config.label}</span>
                    </div>
                      <p className="mt-1 text-xs text-board-muted">{position.department} · {position.role}</p>
                      {position.notes ? (
                        <p className="mt-2 text-xs text-board-text/80"><span className="text-board-muted">Instructions:</span> {position.notes}</p>
                      ) : null}
                      {position.responseNote ? (
                        <p className="mt-2 text-xs text-board-text/80"><span className="text-board-muted">Crew note:</span> {position.responseNote}</p>
                      ) : null}
                      {position.respondedAt ? (
                        <p className="mt-1 text-xs text-board-muted">Responded {new Date(position.respondedAt).toLocaleString()}</p>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="-mx-5 -mb-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--sa-border)] px-5 py-3.5">
            <Link to="/$slug/schedule" params={{ slug }} search={{ date: model.serviceDate, assignment: undefined }} className={tmLink}>Open full scheduling system</Link>
            <button type="button" onClick={() => setDetailsOpen(false)} className={tmSecondary}>Close</button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─── Open items carried forward ──────────────────────────────

const openItemsWidget: PmWidget = {
  id: "open-items",
  title: "Still open",
  phases: ["planning", "prep", "debrief"],
  region: "main",
  isRelevant: ({ model }) => model.openItems.length > 0,
  render: ({ terms: workspaceTerms, model, slug }) => (
    <TmPanel label="Still open" icon={History} title={workspaceCopy("Still open from earlier services", workspaceTerms)} subtitle={<Count>{model.openItems.length}</Count>}
      action={<ActionLink to={orgLink(slug, "production/incidents")}>All incidents</ActionLink>}>
      {model.openItemsTruncated ? <p className="mb-2 text-xs text-[var(--sa-ink-2)]">Showing six highest-priority incidents. Review the incident log for the rest.</p> : null}
      <ul className="-mx-4 -mb-4">
        {model.openItems.map((entry) => {
          const status: Health = entry.severity === "high" || entry.severity === "critical" ? "fail" : entry.severity === "medium" ? "warn" : "ok";
          return (
            <li key={entry.id} className="flex items-center gap-3 border-t border-[var(--sa-border)] px-4 py-2.5">
              <HealthIcon status={status} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium leading-snug text-board-text">{entry.description}</p>
                <p className="text-xs leading-snug text-[var(--sa-ink-2)]">{entry.severity} · {entry.category} · {entry.ageDays === 0 ? "today" : `${entry.ageDays}d ago`}</p>
              </div>
              <ActionLink to={orgLink(slug, "production/incidents")}>Resolve</ActionLink>
            </li>
          );
        })}
      </ul>
    </TmPanel>
  ),
};

// ─── Current service incidents ──────────────────────────────

const incidentsWidget: PmWidget = {
  id: "incidents",
  title: "Incidents",
  phases: "all",
  region: "main",
  isRelevant: ({ model }) => model.incidents.length > 0,
  render: ({ model, slug, showId }) => (
    <TmPanel label="Active incidents" icon={TriangleAlert} title="Active incidents" subtitle={<Count>{model.incidents.length}</Count>}
      action={
        <Link
          to="/$slug/production/incidents-history"
          params={{ slug }}
          search={{ query: "", status: "all", severity: "all", category: "", assignee: "", from: "", to: "", sort: "newest", page: 1 }}
          className="inline-flex min-h-8 items-center gap-1.5 px-1.5 text-[13px] font-medium text-[var(--sa-ink-2)] hover:text-board-text max-lg:min-h-11"
        >
          <History className="h-3.5 w-3.5" />History
        </Link>
      }
    >
      <ul className="-mx-4 -mb-4">
        {model.incidents.slice(0, 6).map((incident) => {
          const critical = incident.severity === "critical" || incident.severity === "high";
          const Icon = critical ? CircleAlert : incident.severity === "medium" ? TriangleAlert : CircleCheck;
          return (
            <li key={incident.id} className={`flex items-center gap-3 border-t border-[var(--sa-border)] py-2.5 pr-4 ${critical ? "border-l-2 border-l-[var(--sa-danger)] bg-[var(--sa-danger)]/[0.04] pl-[14px]" : "pl-4"}`}>
              <Icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${critical ? "text-[var(--sa-danger)]" : incident.severity === "medium" ? "text-[var(--sa-warn)]" : "text-[var(--sa-ink-3)]"}`} strokeWidth={1.75} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-board-text">{incident.description}</p>
                <p className="text-xs text-[var(--sa-ink-2)]">{incident.category} · reported by {incident.reportedBy || "unknown"}</p>
              </div>
              <span className="shrink-0 font-mono text-[11px] text-[var(--sa-ink-3)] max-sm:hidden">{incident.category}</span>
              <Link
                to="/$slug/production/incidents"
                params={{ slug }}
                search={{ incident: incident.id, date: model.serviceDate, show: showId ?? undefined, report: undefined }}
                className={`${tmSecondary} shrink-0`}
              >
                Open
              </Link>
            </li>
          );
        })}
      </ul>
    </TmPanel>
  ),
};

// ─── Recent services ─────────────────────────────────────────

const recentWidget: PmWidget = {
  id: "recent",
  title: "Recent services",
  phases: ["planning", "prep", "debrief"],
  region: "rail",
  isRelevant: ({ model }) => model.recent.length > 0,
  render: ({ terms: workspaceTerms, model }) => {
    // Actuals only exist once a service has been run with the timer.
    // Printing "not timed" against every row is four repetitions of the
    // same fact; say it once, at the bottom.
    const anyTimed = model.recent.some((s) => s.deltaMs !== null);
    return (
      <TmPanel label="Recent services" icon={History} title={workspaceCopy("Recent services", workspaceTerms)}
        footer={!anyTimed ? <p className="text-xs text-[var(--sa-ink-3)]">{workspaceCopy("Actual runtimes appear once you run a service with the timer.", workspaceTerms)}</p> : undefined}>
        <ul className="divide-y divide-[var(--sa-border)]">
          {model.recent.map((service) => {
            const over = (service.deltaMs ?? 0) > 0;
            const dateLabel = new Date(`${service.serviceDate}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
            const startLabel = service.scheduledStartTime
              ? new Date(service.scheduledStartTime).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
              : null;
            const facts = [
              service.name ? dateLabel : null,
              startLabel,
              service.plannedMs > 0 ? `${formatDuration(service.plannedMs, true)} planned` : null,
              service.incidentCount > 0 ? `${service.incidentCount} incident${service.incidentCount === 1 ? "" : "s"}` : null,
            ].filter(Boolean);
            return (
              <li key={service.showId} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-board-text">{service.name || dateLabel}</p>
                  <p className="truncate text-xs tabular-nums text-[var(--sa-ink-2)]">{facts.length > 0 ? facts.join(" · ") : "No rundown"}</p>
                </div>
                {service.deltaMs !== null && (
                  <span className={`shrink-0 text-xs tabular-nums ${over ? toneText.danger : toneText.ok}`}>
                    {over ? "+" : ""}{formatDuration(service.deltaMs)}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </TmPanel>
    );
  },
};

// ─── Duty officers ───────────────────────────────────────────

/**
 * Who is running the show this week. Both slots always render — an
 * unnamed technical manager on a Sunday is the useful signal, and a
 * missing row would hide it.
 */
const dutyWidget: PmWidget = {
  id: "duty",
  title: "On duty",
  phases: "all",
  region: "rail",
  render: (widgetModel) => <DutyCard {...widgetModel} />,
};

function DutyCard(props: PmWidgetModel) {
  return (
    <TmPanel label="On duty" icon={UserCheck} title="On duty" subtitle="This week's rota"
      footer={<p className="text-xs text-[var(--sa-ink-3)]">Week of {new Date(`${props.model.dutyWeekStart}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}, from the org roster.</p>}>
      {props.canManageDuty ? (
        <EditableDutyOfficers {...props} />
      ) : (
        <>
          <ul className="space-y-3">
            {props.model.duty.map((officer) => (
              <li key={officer.key} className="flex items-center gap-3">
                <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${officer.name ? "bg-[var(--sa-surface-3)] text-[var(--sa-ink-2)]" : "border border-dashed border-[var(--sa-border-strong)]"}`}>{officer.name ? initialsOf(officer.name) : null}</span>
                <div className="min-w-0">
                  <p className={`truncate text-[13px] ${officer.name ? "font-semibold text-board-text" : "text-[var(--sa-ink-2)]"}`}>{officer.name ?? "Not assigned"}</p>
                  <p className="text-xs text-[var(--sa-ink-2)]">
                    {officer.label}
                    {officer.name ? <span className={CREW_STATUS[officer.status].className}> · {CREW_STATUS[officer.status].label}</span> : null}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 flex items-start gap-1.5 text-xs text-[var(--sa-ink-3)]"><Lock aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0" />Read-only: changing the rota needs Owner, Admin or director access.</p>
        </>
      )}
    </TmPanel>
  );
}

export function EditableDutyOfficers({
  model,
  orgId,
  userId,
}: {
  model: Pick<PmDashboardModel, "duty" | "dutyWeekStart">;
  orgId: string;
  userId: string;
}) {
  const roster = useDutyRoster(orgId, userId, model.dutyWeekStart),
    snapshot = roster.read.data;
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [confirming, setConfirming] = useState(false);
  const tm = snapshot?.roles.find((role) => role.code.toLowerCase() === "tm");
  const locked =
    Boolean(roster.unfinished) ||
    confirming ||
    !snapshot ||
    roster.read.isError;
  async function assign(duty: "pm" | "tm", userId: string, previous: string) {
    if (locked || !snapshot || userId === previous) return;
    const command: DutyRosterCommand = {
      action: "set-officer",
      orgId,
      requestId: crypto.randomUUID(),
      weekStart: model.dutyWeekStart,
      rolesRevision: snapshot.rolesRevision,
      weekRevision: snapshot.weekRevision,
      duty,
      userId: userId || null,
    };
    if (previous) {
      setConfirming(true);
      const accepted = await confirm({
        title: "Change the duty officer?",
        description: `This replaces or clears the ${duty.toUpperCase()} assignment for ${model.dutyWeekStart}. Affected members receive an assignment notification.`,
        confirmLabel: "Change assignment",
        variant: "warning",
      });
      setConfirming(false);
      if (!accepted) return;
    }
    roster.send(command);
  }
  return (
    <div className="space-y-3">
      {ConfirmDialogEl}
      <DutyRosterFeedback roster={roster} />
      {!snapshot && !roster.read.isError ? (
        <QuietActivity label="Loading roster week…" />
      ) : null}
      {snapshot ? (
        <ul className="space-y-3">
          {model.duty.map((officer) => {
            const selected =
              officer.key === "pm"
                ? (snapshot.pmUserId ?? "")
                : tm
                  ? (snapshot.tech[tm.id] ?? "")
                  : "";
            const member = snapshot.members.find(
              (person) => person.id === selected,
            );
            const attendanceCurrent = selected && selected === officer.userId;
            return (
              <li key={officer.key} className="min-w-0 space-y-1">
                <label
                  className="block text-xs font-medium text-[var(--sa-ink-2)]"
                  htmlFor={`duty-${officer.key}`}
                >
                  {officer.label}
                </label>
                <select
                  id={`duty-${officer.key}`}
                  value={selected}
                  disabled={locked || (officer.key === "tm" && !tm)}
                  onChange={(event) =>
                    void assign(officer.key, event.target.value, selected)
                  }
                  className="h-9 w-full min-w-0 rounded-lg border border-[var(--sa-border-strong)] bg-board-bg px-2.5 text-[13px] text-board-text outline-none focus-visible:ring-2 focus-visible:ring-fire-500 disabled:opacity-50 max-lg:h-11"
                >
                  <option value="">Not assigned</option>
                  {selected && !member ? (
                    <option value={selected}>
                      Unavailable member — choose again
                    </option>
                  ) : null}
                  {snapshot.members.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name}
                    </option>
                  ))}
                </select>
                {officer.key === "tm" && !tm ? (
                  <p className="text-xs text-board-muted">
                    Add the TM role in Settings → Kiosk → On-Duty Roster.
                  </p>
                ) : null}
                {attendanceCurrent ? (
                  <span
                    className={`text-xs ${CREW_STATUS[officer.status].className}`}
                  >
                    {CREW_STATUS[officer.status].label}
                  </span>
                ) : selected ? (
                  <span className="text-xs text-board-muted">
                    {member
                      ? "Assigned"
                      : "This person is no longer a member."}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

// ─── Registry ────────────────────────────────────────────────

export const PM_WIDGETS: PmWidget[] = [
  liveStripWidget,
  onFloorWidget,
  controlPadWidget,
  departmentsWidget,
  planNextWidget,
  attentionWidget,
  rundownHealthWidget,
  crewWidget,
  incidentsWidget,
  openItemsWidget,
  debriefWidget,
  readinessWidget,
  recentWidget,
  dutyWidget,
  arrivalsWidget,
  weekAheadWidget,
];
