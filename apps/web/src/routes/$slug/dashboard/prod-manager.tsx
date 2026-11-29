import { plainFailure } from "@showpilot/shared/ui-feedback";
import { QuietActivity } from "@/components/ui/QuietActivity";
import { hasPermission } from "@/lib/app-permissions";
import { RelaySyncNotice } from "@/components/RelaySyncNotice";
import { useTerms } from "@/components/workspace/WorkspaceProvider";
import {
  createFileRoute,
  Link,
  useNavigate,
} from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { getPmDashboard } from "@/lib/pm-dashboard";
import { formatCountdown } from "@/lib/pm-dashboard-derive";
import { phaseLabel, type ServicePhase } from "@/lib/service-phase";
import { ShowSwitcherMenu } from "@/components/show-switcher-menu";
import { useDeviceTimeZone } from "@/hooks/useDeviceTimeZone";
import {
  PM_WIDGETS,
  type PmWidgetModel,
} from "@/components/dashboard/pm-widgets";
import {
  PlanServiceButton,
  PlanServicePanel,
} from "@/components/dashboard/plan-service";
import { useOperatorRead } from "@/hooks/useOperatorRead";
import { ReadFailureNotice } from "@/components/layout/ReadFailureNotice";
import { runRouteLoad } from "@/lib/route-load-deadlines";
import {
  selectWidgets,
  useNow,
  widgetsInRegion,
} from "@/components/dashboard/widget";
import { useCueSheetSync } from "@/hooks/useCueSheetSync";
import { ArrowRight, CalendarDays, CircleAlert, CircleCheck, ClipboardList, Download, NotebookPen, Radio, RefreshCw, TriangleAlert, Users } from "lucide-react";
import { tmEyebrow, tmIconButton, tmSecondary, toneText, type Tone } from "@/components/dashboard/tm-a";
import { formatDuration } from "@/lib/rundown-timing";

const HEALTH_TONE = { ok: "ok", warn: "warn", fail: "danger" } as const satisfies Record<string, Tone>;

export const Route = createFileRoute("/$slug/dashboard/prod-manager")({
  validateSearch: (search: Record<string, unknown>) => ({
    date: typeof search.date === "string" ? search.date : undefined,
    show: typeof search.show === "string" ? search.show : undefined,
  }),
  loaderDeps: ({ search }) => ({ date: search.date, showId: search.show }),
  pendingMs: 800,
  pendingMinMs: 100,
  pendingComponent: () => <PageSkeleton />,
  loader: async ({ context, deps, abortController }) => {
    const { withPermission } = await import("@/lib/route-permissions");
    await withPermission(
      context.role,
      "dashboard:pm",
      context.slug,
      context.orgId,
    );
    return await getPmDashboard({
      data: { orgId: context.orgId, serviceDate: deps.date, showId: deps.showId }, signal: abortController.signal,
    });
  },
  component: ProdManagerPage,
});

function ProdManagerPage() {
  const initial = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  return <ProdManagerWorkspace key={`${user.id}:${initial.orgId}:${initial.showId}`} initial={initial} />;
}
function ProdManagerWorkspace({ initial }: { initial: Awaited<ReturnType<typeof getPmDashboard>> }) {
  const search = Route.useSearch();
  const load = useCallback((signal: AbortSignal) => getPmDashboard({ data: { orgId: initial.orgId, serviceDate: search.date, showId: search.show }, signal }), [initial.orgId, search.date, search.show]);
  const read = useOperatorRead({ key: JSON.stringify(initial), initialValue: initial, read: load, intervalMs: 20_000, errorMessage: "Production dashboard could not refresh. Last confirmed values are shown. Retry to check readiness." });
  const { model, rundownState, shows, showId, orgId, orgTimezone } = read.value;
  const deviceTimeZone = useDeviceTimeZone();
  const timeZone = orgTimezone || deviceTimeZone;
  const { slug } = Route.useParams();
  const navigate = useNavigate({ from: Route.fullPath });
  const [planOpen, setPlanOpen] = useState(false);
  const { syncError, syncErrorAt, status: syncStatus, retrySync } = useCueSheetSync({
    orgId,
    scope: showId ?? "",
    onNote: () => {},
    onRefresh: async () => { await read.refresh(); },
    onIncident: read.invalidate,
  });

  const {user,role} = Route.useRouteContext();
  const widgetModel: PmWidgetModel = {
    userId: user.id,
    canManageDuty: hasPermission(role,"settings:members"),
    terms: useTerms(),
    model,
    rundownState,
    slug,
    orgId,
    showId,
  };
  const widgets = selectWidgets(PM_WIDGETS, model.phase, widgetModel);
  const banners = widgetsInRegion(widgets, "banner");
  const main = widgetsInRegion(widgets, "main");
  const rail = widgetsInRegion(widgets, "rail");

  const readyTone = toneText[HEALTH_TONE[model.readiness.status]];

  return (
    <div className="schedule-a h-full overflow-auto overscroll-y-none bg-board-bg">
      <RelaySyncNotice error={syncError} occurredAt={syncErrorAt} status={syncStatus} onRetry={retrySync} />
      <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-5 px-4 pb-12 pt-6 md:px-7 min-[1800px]:max-w-[1680px] min-[1800px]:px-10">
        <header className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div className="flex min-w-0 items-center gap-3.5">
              <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[var(--sa-border-strong)] bg-[var(--sa-surface)] text-[var(--sa-ink-2)]"><ClipboardList className="h-4 w-4" strokeWidth={1.75} /></span>
              <div className="min-w-0">
                <h1 className="text-[22px] font-semibold leading-[1.15] tracking-[-0.02em] text-board-text">Production Manager</h1>
                <p className="mt-0.5 text-[13px] text-[var(--sa-ink-2)]">Crew, rundown and readiness for the selected service</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <PlanServiceButton open={planOpen} onToggle={() => setPlanOpen((v) => !v)} />
              <ShowReportButton key={showId ?? model.serviceDate} orgId={orgId} serviceDate={model.serviceDate} showId={showId} />
              <button type="button" aria-label="Refresh dashboard" disabled={read.refreshing} onClick={read.retry} className={`${tmIconButton} h-9 w-9 border border-[var(--sa-border-strong)]`}>
                <RefreshCw className={`h-3.5 w-3.5 ${read.refreshing ? "animate-spin motion-reduce:animate-none" : ""}`} />
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
              <ShowSwitcherMenu variant="a" today={serviceDateToday(timeZone)} selectedId={showId} shows={shows} timeZone={timeZone}
                onSelect={(selected) => void navigate({ search: { date: selected.serviceDate, show: selected.id } })} />
              {model.timing.scheduledStartMs !== null && (
                <span className="whitespace-nowrap text-[13px] tabular-nums text-[var(--sa-ink-2)]">
                  call {formatClock(model.timing.callTimeMs, timeZone)} · start {formatClock(model.timing.scheduledStartMs, timeZone)}
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-5">
              {/* A countdown with nothing to count toward is dead space in
              the most prominent slot on the page. Offer the fix. */}
              {model.countdown.targetMs === null && model.countdown.remainingMs === null ? (
                <Link to={`/${slug}/rundown` as unknown as Parameters<typeof Link>[0]["to"]} className={`${tmSecondary} h-9`}>Set a start time</Link>
              ) : (
                <LiveCountdown countdown={model.countdown} />
              )}
              <span className="h-9 w-px bg-[var(--sa-border)]" aria-hidden="true" />
              <div className="text-right">
                <p className={`text-[24px] font-semibold leading-none tabular-nums ${readyTone}`}>{model.readiness.score}%</p>
                <p className="mt-1 text-xs text-[var(--sa-ink-2)]">ready</p>
              </div>
            </div>
          </div>
          {planOpen && (
            <PlanServicePanel
              orgId={orgId}
              userId={user.id}
              shows={shows}
              onClose={() => setPlanOpen(false)}
              onPlanned={(plannedShowId, plannedDate) => navigate({ search: { date: plannedDate, show: plannedShowId } })}
            />
          )}
        </header>

        <ReadFailureNotice error={read.error} refreshing={read.refreshing} retry={read.retry} label="Retry dashboard" />
        {read.refreshing && !read.error ? <QuietActivity /> : null}

        <section aria-label="System overview" className="flex flex-col gap-2">
          <h2 className={tmEyebrow}>System overview</h2>
          <SystemOverview model={model} slug={slug} timeZone={timeZone} />
        </section>

        {banners.map((widget) => (
          <div key={widget.id}>{widget.render(widgetModel)}</div>
        ))}

        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px] min-[1800px]:grid-cols-[minmax(0,1fr)_400px]">
          <div className="flex min-w-0 flex-col gap-4">
            {main.map((widget) => (
              <div key={widget.id}>{widget.render(widgetModel)}</div>
            ))}
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            {rail.map((widget) => (
              <div key={widget.id}>{widget.render(widgetModel)}</div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function serviceDateToday(timeZone?: string) {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
  catch { return new Date().toISOString().slice(0, 10); }
}

// ─── System overview ─────────────────────────────────────────

const PHASES: ServicePhase[] = ["planning", "prep", "call", "live", "debrief"];
const PHASE_META: Record<ServicePhase, { icon: React.ElementType; detail: string; pill: string }> = {
  planning: { icon: CalendarDays, detail: "More than 48 hours before start", pill: "border-[var(--sa-border-strong)] text-board-text" },
  prep: { icon: ClipboardList, detail: "Within 48 hours of start", pill: "border-[var(--sa-border-strong)] text-board-text" },
  call: { icon: Users, detail: "Crew call — the team is on site", pill: "border-fire-500/40 bg-fire-500/10 text-fire-400" },
  live: { icon: Radio, detail: "Rundown running", pill: "border-[var(--sa-ok)]/40 bg-[var(--sa-ok)]/10 text-[var(--sa-ok)]" },
  debrief: { icon: NotebookPen, detail: "Show finished — notes and follow-ups", pill: "border-[var(--sa-border-strong)] text-board-text" },
};

type PmModel = PmWidgetModel["model"];

function SystemOverview({ model, slug, timeZone }: { model: PmModel; slug: string; timeZone: string }) {
  const meta = PHASE_META[model.phase], PhaseIcon = meta.icon;
  const times: Partial<Record<ServicePhase, string | null>> = {
    call: model.timing.callTimeMs === null ? null : formatClock(model.timing.callTimeMs, timeZone),
    live: model.timing.scheduledStartMs === null ? null : formatClock(model.timing.scheduledStartMs, timeZone),
    debrief: model.timing.expectedEndMs === null ? null : formatClock(model.timing.expectedEndMs, timeZone),
  };
  const status = model.readiness.status;
  const ReadyIcon = status === "ok" ? CircleCheck : status === "warn" ? TriangleAlert : CircleAlert;
  const readyLabel = status === "ok" ? "Ready" : status === "warn" ? "Review" : "Needs attention";
  const reasons = model.attention.filter((item) => item.actionPath).slice(0, 3);
  const crew = model.crew;
  const late = model.phase === "call" || model.phase === "live";
  const critical = model.attention.filter((item) => item.severity === "critical").length;
  const bySource = Object.entries(model.attention.reduce<Record<string, number>>((acc, item) => ({ ...acc, [item.source]: (acc[item.source] ?? 0) + 1 }), {}))
    .map(([source, count]) => `${count} ${source}`).join(" · ");
  const shortDept = model.arrivals.departments.find((dept) => dept.present < dept.total);
  const stats: { label: string; value: string | number; caption: string; tone: Tone | "plain" }[] = [
    {
      label: "Crew confirmed",
      value: `${crew.confirmed}/${crew.total}`,
      caption: crew.total ? [`${crew.unconfirmed} awaiting`, `${crew.open} open`, `${crew.declined} declined`].join(" · ") : "Nobody scheduled yet",
      tone: !crew.total ? "muted" : crew.confirmed === crew.total ? "ok" : "warn",
    },
    late && model.arrivals.total > 0
      ? {
          label: "Arrived",
          value: model.arrivals.expectedKnown ? `${model.arrivals.present}/${model.arrivals.total}` : model.arrivals.present,
          caption: !model.arrivals.expectedKnown ? "On site" : shortDept ? `${shortDept.label} ${shortDept.present} of ${shortDept.total} checked in` : "Everyone checked in",
          tone: model.arrivals.expectedKnown && model.arrivals.present < model.arrivals.total ? "warn" : "ok",
        }
      : {
          label: "Planned runtime",
          value: model.rundownHealth.itemCount ? formatDuration(model.rundownHealth.plannedMs, true) : "--:--",
          caption: model.rundownHealth.itemCount ? `${model.rundownHealth.itemCount} ${model.rundownHealth.itemCount === 1 ? "item" : "items"} · from rundown durations` : "No rundown yet",
          tone: "plain",
        },
    {
      label: "Needs attention",
      value: model.attention.length,
      caption: !model.attention.length ? "Nothing outstanding" : critical ? `${critical} critical` : bySource,
      tone: critical ? "danger" : model.attention.length ? "warn" : "ok",
    },
  ];
  return (
    <div className="rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)]">
      <div className="mx-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-[var(--sa-border)] py-4">
        <div className="flex items-center gap-3">
          <span className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold uppercase tracking-[0.06em] ${meta.pill}`}>
            <PhaseIcon aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />{phaseLabel(model.phase)}
          </span>
          <span className="text-[13px] text-[var(--sa-ink-2)]">{meta.detail}</span>
        </div>
        <ol aria-label="Show phases" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
          {PHASES.map((phase, index) => (
            <li key={phase} className="flex items-center gap-2">
              {index ? <span aria-hidden="true" className="h-px w-3.5 bg-[var(--sa-border-strong)]" /> : null}
              <span aria-current={phase === model.phase ? "step" : undefined} className={phase === model.phase ? "font-semibold text-board-text" : "text-[var(--sa-ink-2)]"}>{phaseLabel(phase)}</span>
              {times[phase] ? <span className="tabular-nums text-[var(--sa-ink-3)]">{times[phase]}</span> : null}
            </li>
          ))}
        </ol>
      </div>
      <div className="grid grid-cols-1 gap-y-4 px-5 py-5 sm:grid-cols-3 xl:grid-cols-[minmax(0,1.55fr)_repeat(3,minmax(0,1fr))]">
        <div className="flex min-w-0 items-start gap-3 sm:col-span-3 xl:col-span-1 xl:pr-5">
          <ReadyIcon aria-hidden="true" className={`mt-4 h-4 w-4 shrink-0 ${toneText[HEALTH_TONE[status]]}`} strokeWidth={1.75} />
          <div className="min-w-0">
            <p className={tmEyebrow}>Readiness</p>
            <p className={`text-[17px] font-semibold tabular-nums ${toneText[HEALTH_TONE[status]]}`}>{readyLabel} · {model.readiness.score}%</p>
            {reasons.length ? (
              <ul aria-label="Why" className="mt-2.5 flex flex-wrap gap-1.5">
                {reasons.map((reason) => (
                  <li key={reason.id}>
                    <Link to={`/${slug}/${reason.actionPath}` as never} className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-[var(--sa-border-strong)] px-2.5 text-xs text-board-text hover:bg-[var(--sa-surface-2)] max-lg:min-h-11">
                      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${reason.severity === "critical" ? "bg-[var(--sa-danger)]" : "bg-[var(--sa-warn)]"}`} />
                      {reason.title}
                      <ArrowRight aria-hidden="true" className="h-3 w-3 text-[var(--sa-ink-3)]" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
        {stats.map((stat, index) => (
          <div key={stat.label} className={`min-w-0 border-[var(--sa-border)] sm:border-l sm:px-5 ${index === 0 ? "sm:border-l-0 sm:pl-0 xl:border-l xl:pl-5" : ""}`}>
            <p className={tmEyebrow}>{stat.label}</p>
            <p className={`mt-1 text-[22px] font-semibold leading-tight tabular-nums ${stat.tone === "plain" ? "text-board-text" : toneText[stat.tone]}`}>{stat.value}</p>
            <p className="mt-0.5 text-xs text-[var(--sa-ink-2)]">{stat.caption}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function LiveCountdown({
  countdown,
}: {
  countdown: PmWidgetModel["model"]["countdown"];
}) {
  const now = useNow(1000);
  const displayMs = now === null || countdown.targetMs === null
    ? countdown.remainingMs
    : countdown.direction === "up"
      ? now - countdown.targetMs
      : countdown.targetMs - now;
  return (
    <div className="text-right">
      <p className="text-[24px] font-semibold leading-none tabular-nums text-board-text">{formatCountdown(displayMs ?? 0)}</p>
      <p className="mt-1 text-xs text-[var(--sa-ink-2)]">{countdown.label}</p>
    </div>
  );
}

function ShowReportButton({
  orgId,
  serviceDate,
  showId,
}: {
  orgId: string;
  serviceDate: string;
  showId: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { active.current?.abort(); active.current = null; }, []);
  async function generate() {
    if (active.current) return;
    const owner = new AbortController(); active.current = owner;
    setBusy(true); setError(null);
    try {
      await runRouteLoad(async controller => {
        const [{ exportShowReport }, { exportRundownPdf }] = await Promise.all([import("@/lib/report"), import("@/lib/rundown-export")]);
        controller.signal.throwIfAborted();
        const report = await exportShowReport({ data: { orgId, serviceDate, showId: showId ?? undefined }, signal: controller.signal });
        controller.signal.throwIfAborted();
        await exportRundownPdf(report, controller.signal);
      }, owner.signal, 15_000);
    } catch {
      if (active.current === owner) setError("Report could not be generated. Retry to download the current show report.");
    } finally {
      owner.abort();
      if (active.current === owner) { active.current = null; setBusy(false); }
    }
  }
  return (
    <div className="flex flex-wrap min-w-0 items-center gap-2">
      <button
        type="button"
        onClick={() => void generate()}
        disabled={busy}
        className={`${tmSecondary} h-9`}
      >
        <Download className="h-3.5 w-3.5" />
        {busy ? "Generating…" : error ? "Retry report" : "Show report"}
      </button>
      {error ? (
        <span
          role="alert"
          className="max-w-sm text-[13px] text-[var(--sa-danger)]"
        >
          {plainFailure(error)}
        </span>
      ) : null}
    </div>
  );
}

function formatClock(ms: number | null, timeZone: string): string {
  if (ms === null) return "--:--";
  return new Date(ms).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  });
}
