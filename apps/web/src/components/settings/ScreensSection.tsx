import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CircleAlert, Lock, Monitor, MoreHorizontal, RefreshCw, Video } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ChipA, SettingsHeader, ToggleA, buttonA, inputA, quietA } from "@/components/settings/settings-a";
import { LookPreview } from "@/components/settings/LookPreview";
import { isDesktopRuntime } from "@/lib/desktop-runtime";
import { getConfidenceOutputs, identifyConfidenceMonitor, preferredDeckLinkMode, type OutputInventory, type OutputStatus, type OutputTarget } from "@/lib/confidence-output";
import { getScreenOutputStatuses, outputKey, startScreenOutput, stopScreenOutput, supportsScreens } from "@/lib/screen-outputs";
import { BUILTIN_LOOKS, EMPTY_LOOKS_DOC, defaultLook, findLook, looksFor, type DisplayLooksDoc } from "@/lib/display-looks";

// Settings › Screens (canvas "Screens · desktop outputs"): every connected display
// and every DeckLink channel on this computer is a screen. Each shows one look,
// operator or stage, and several can run at once. Assignments stay on this computer.

type Assignment = { look: string; mode?: number };
type Assignments = Record<string, Assignment>;
const storageKey = (slug: string) => `showpilot:screens:${slug}`;

function readAssignments(slug: string): Assignments {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey(slug)) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Assignments) : {};
  } catch {
    return {};
  }
}
function writeAssignments(slug: string, assignments: Assignments) {
  try { localStorage.setItem(storageKey(slug), JSON.stringify(assignments)); } catch { /* A private window keeps them for this session only. */ }
}

interface Row {
  key: string;
  name: string;
  detail: string;
  kind: "monitor" | "decklink";
  target: (mode?: number) => OutputTarget | null;
  modes?: OutputInventory["decklink"]["devices"][number]["modes"];
}

/** Badge and row message from the desktop's own status words (handoff: status mapping). */
export function screenStatusView(status: OutputStatus | undefined): { badge: string; tone: "ok" | "muted" | "warn" | "danger"; message?: string; retry: boolean; dropped?: string } {
  if (!status || (status.state === "stopped" && status.message === "Output disabled")) return { badge: "Off", tone: "muted", retry: false };
  const dropped = status.droppedFrames && status.droppedFrames > 0
    ? `${status.droppedFrames} late or dropped frames. Check output performance before using this format live.`
    : undefined;
  if (status.state === "starting") return { badge: "Starting…", tone: "muted", message: status.message, retry: false };
  if (status.state === "running") return { badge: "On", tone: "ok", retry: false, dropped };
  if (status.state === "stopped" && status.message === "The assigned display was disconnected.") {
    return { badge: "Disconnected", tone: "danger", message: `${status.message} Reconnect it, then turn the output on again.`, retry: false };
  }
  if (status.state === "stopped" && status.message === "The output window was closed.") {
    return { badge: "Window closed", tone: "muted", message: `${status.message} Turn the output on to open it again.`, retry: false };
  }
  if (status.state === "stopped") return { badge: "Off", tone: "muted", message: status.message, retry: false };
  return { badge: "Stopped", tone: "danger", message: status.message, retry: !/macOS 14/.test(status.message), dropped };
}

export function ScreensSection({ slug, canEdit }: { slug: string; canEdit: boolean }) {
  const [desktop, setDesktop] = useState<boolean | null>(null);
  const [inventory, setInventory] = useState<OutputInventory | null>(null);
  const [statuses, setStatuses] = useState<Record<string, OutputStatus>>({});
  const [assignments, setAssignments] = useState<Assignments>({});
  const [looks, setLooks] = useState<DisplayLooksDoc>(EMPTY_LOOKS_DOC);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const lastAnnounced = useRef("");
  const [announce, setAnnounce] = useState("Looking for outputs…");

  const refresh = useCallback(async () => {
    try {
      const next = await getConfidenceOutputs();
      setInventory(next);
      setError(null);
      if (supportsScreens(next)) setStatuses(await getScreenOutputStatuses());
    } catch {
      setError("Could not read outputs. Make sure this computer has the latest ShowPilot Desktop build.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const native = isDesktopRuntime();
    setDesktop(native);
    setAssignments(readAssignments(slug));
    void (async () => {
      try {
        const { getDisplayLooksBySlug } = await import("@/lib/display-looks-read");
        setLooks(await getDisplayLooksBySlug({ data: { orgSlug: slug } }));
      } catch { /* The built-in looks are always available. */ }
    })();
    if (!native) { setLoading(false); return; }
    void refresh();
  }, [slug, refresh]);

  // Status every 2 s, as the code polls today.
  useEffect(() => {
    if (!desktop || !supportsScreens(inventory)) return;
    let active = true;
    const timer = setInterval(async () => {
      try {
        const next = await getScreenOutputStatuses();
        if (active) setStatuses(next);
      } catch {
        if (active) setError("Lost contact with the local output engine. Refresh outputs to reconnect.");
      }
    }, 2_000);
    return () => { active = false; clearInterval(timer); };
  }, [desktop, inventory]);

  const rows: Row[] = useMemo(() => {
    if (!inventory) return [];
    const displays: Row[] = inventory.monitors.map((monitor) => ({
      key: `monitor:${monitor.id}`,
      name: monitor.name || "Display",
      detail: `Display · ${monitor.width} × ${monitor.height}`,
      kind: "monitor",
      target: () => ({ kind: "monitor", id: monitor.id }),
    }));
    const channels: Row[] = inventory.decklink.devices.map((device) => ({
      key: `decklink:${device.id}`,
      name: device.name,
      detail: "DeckLink",
      kind: "decklink",
      modes: device.modes,
      target: (mode?: number) => {
        const chosen = device.modes.find((candidate) => candidate.id === mode) ?? preferredDeckLinkMode(device.modes);
        return chosen ? { kind: "decklink", id: device.id, mode: chosen.id } : null;
      },
    }));
    return [...displays, ...channels];
  }, [inventory]);

  useEffect(() => {
    if (loading) return;
    const text = rows.length ? `${rows.length} output${rows.length === 1 ? "" : "s"} found` : "No other displays or DeckLink channels found";
    if (text !== lastAnnounced.current) { lastAnnounced.current = text; setAnnounce(text); }
  }, [loading, rows.length]);

  const assignmentFor = (row: Row): Assignment => assignments[row.key] ?? { look: defaultLook(looks, "stage").id };
  const assign = (row: Row, change: Partial<Assignment>) => {
    const next = { ...assignments, [row.key]: { ...assignmentFor(row), ...change } };
    setAssignments(next);
    writeAssignments(slug, next);
    return next[row.key];
  };
  const isOn = (row: Row) => { const state = statuses[row.key]?.state; return state === "running" || state === "starting"; };
  const start = async (row: Row, assignment: Assignment) => {
    const target = row.target(assignment.mode);
    if (!target) return;
    setBusy((value) => ({ ...value, [row.key]: true }));
    try {
      const look = findLook(looks, assignment.look) ?? BUILTIN_LOOKS.stage;
      await startScreenOutput(slug, target, look.id);
      setStatuses(await getScreenOutputStatuses());
    } catch (cause) {
      setStatuses((value) => ({ ...value, [row.key]: { state: "error", message: cause instanceof Error ? cause.message : String(cause) } }));
    } finally {
      setBusy((value) => ({ ...value, [row.key]: false }));
    }
  };
  const stop = async (row: Row) => {
    setBusy((value) => ({ ...value, [row.key]: true }));
    try { await stopScreenOutput(row.key); setStatuses(await getScreenOutputStatuses()); }
    finally { setBusy((value) => ({ ...value, [row.key]: false })); }
  };

  const header = (
    <SettingsHeader
      title="Screens"
      description="Outputs on this computer. Each one shows a look — operator or stage — full screen on a display or out a DeckLink channel."
      action={desktop && supportsScreens(inventory) ? <button type="button" className={buttonA} onClick={() => void refresh()}><RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />Refresh outputs</button> : null}
    />
  );

  if (desktop === false) {
    return (
      <div>
        {header}
        <div className="rounded-xl border border-[var(--sa-border)] p-5">
          <p className="text-[13px] font-semibold text-board-text">Screens are set up in ShowPilot Desktop</p>
          <p className="mt-1 text-[13px] text-[var(--sa-ink-2)]">Display and DeckLink assignments are available in ShowPilot Desktop on the output computer.</p>
        </div>
      </div>
    );
  }
  if (inventory && !supportsScreens(inventory)) {
    return (
      <div>
        {header}
        <div className="rounded-xl border border-[var(--sa-border)] p-5">
          <p className="text-[13px] font-semibold text-board-text">Update ShowPilot Desktop to run several screens</p>
          <p className="mt-1 text-[13px] text-[var(--sa-ink-2)]">This Desktop build runs one confidence output at a time. It is still available in Production Defaults › Confidence output.</p>
        </div>
      </div>
    );
  }

  const grouped = (kind: Row["kind"]) => rows.filter((row) => row.kind === kind);
  const lookOptions = (
    <>
      <optgroup label="Operator looks">{looksFor(looks, "operator").map((look) => <option key={look.id} value={look.id}>{look.name}</option>)}</optgroup>
      <optgroup label="Stage looks">{looksFor(looks, "stage").map((look) => <option key={look.id} value={look.id}>{look.name}</option>)}</optgroup>
    </>
  );

  return (
    <div>
      {header}
      <p className="sr-only" role="status" aria-live="polite">{loading ? "Looking for outputs…" : announce}</p>
      {!canEdit ? <p className="mb-5 flex items-start gap-2 text-[13px] text-[var(--sa-ink-2)]"><Lock aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />View only. Changing screens needs Device access; ask an admin or technical manager.</p> : null}
      {error ? <p role="alert" className="mb-4 rounded-lg border border-[var(--sa-danger)]/40 bg-[var(--sa-danger)]/10 px-3 py-2 text-[13px] text-board-text">{error}</p> : null}
      {!loading && !error && rows.length === 0 ? (
        <div className="rounded-xl border border-[var(--sa-border)] p-5">
          <p className="text-[13px] font-semibold text-board-text">No other displays or DeckLink channels found</p>
          <p className="mt-1 text-[13px] text-[var(--sa-ink-2)]">Connect a display or a DeckLink card, then refresh.</p>
          {inventory?.decklink.error ? <p className="mt-2 text-xs text-[var(--sa-ink-3)]">DeckLink: {inventory.decklink.error}</p> : null}
        </div>
      ) : null}
      {rows.length > 0 && Object.keys(assignments).length === 0 && canEdit ? (
        <p className="mb-4 text-[13px] text-[var(--sa-ink-2)]">Pick a look, then turn a screen on. A display shows it full screen; a DeckLink channel sends it out as video.</p>
      ) : null}
      {(["monitor", "decklink"] as const).map((kind) => grouped(kind).length ? (
        <section key={kind} aria-label={kind === "monitor" ? "Connected displays" : "DeckLink channels"} className="mb-5 overflow-hidden rounded-xl border border-[var(--sa-border)]">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 border-b border-[var(--sa-border)] px-4 py-2.5 text-xs font-medium uppercase tracking-[0.08em] text-[var(--sa-ink-3)] lg:grid-cols-[minmax(0,1fr)_200px_110px_72px]">
            <span>{kind === "monitor" ? "Connected displays" : "DeckLink channels"}</span>
            <span className="max-lg:hidden">Look</span>
            <span className="max-lg:hidden">Status</span>
            <span />
          </div>
          {grouped(kind).map((row) => {
            const assignment = assignmentFor(row);
            const look = findLook(looks, assignment.look) ?? defaultLook(looks, "stage");
            const view = screenStatusView(statuses[row.key]);
            const on = isOn(row);
            const target = row.target(assignment.mode);
            const mode = target?.kind === "decklink" ? row.modes?.find((candidate) => candidate.id === target.mode) : undefined;
            const detail = row.kind === "decklink" ? `DeckLink · ${mode ? `${mode.name} · ${mode.width} × ${mode.height}` : "No formats"}` : row.detail;
            return (
              <div key={row.key} className="border-b border-[var(--sa-border)] px-4 py-3 last:border-b-0">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 lg:grid-cols-[minmax(0,1fr)_200px_110px_72px]">
                  <div className="flex min-w-0 items-center gap-4">
                    <span className="hidden w-[112px] shrink-0 sm:block">
                      {on ? <LookPreview look={look} width={112} /> : <span className="flex aspect-video w-[112px] items-center justify-center rounded-lg border border-[var(--sa-border-strong)] bg-board-bg text-xs text-[var(--sa-ink-3)]">Off</span>}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-board-text">{row.name}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--sa-ink-2)]">{row.kind === "monitor" ? <Monitor aria-hidden="true" className="h-3.5 w-3.5" /> : <Video aria-hidden="true" className="h-3.5 w-3.5" />}{detail}</span>
                    </span>
                  </div>
                  <label className="max-lg:col-span-2 max-lg:row-start-2">
                    <span className="sr-only">Look for {row.name}</span>
                    {canEdit ? (
                      <select className={inputA} value={look.id} disabled={busy[row.key]} onChange={(event) => { const next = assign(row, { look: event.target.value }); if (on) void start(row, next); }}>
                        {lookOptions}
                      </select>
                    ) : <span className="text-[13px] text-board-text">{look.name}</span>}
                  </label>
                  <span className="max-lg:hidden"><ChipA tone={view.tone}>{view.badge}</ChipA></span>
                  <span className="flex items-center justify-end gap-1">
                    {canEdit ? <ToggleA checked={on} label={`${row.name} output`} disabled={busy[row.key] || (row.kind === "decklink" && !mode)} onChange={(next) => void (next ? start(row, assignment) : stop(row))} /> : <span className="text-xs text-[var(--sa-ink-2)]">{view.badge}</span>}
                    {canEdit ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger className={quietA} aria-label={`Actions for ${row.name}`}><MoreHorizontal aria-hidden="true" className="h-4 w-4" /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {row.kind === "monitor" ? <DropdownMenuItem onSelect={() => void identifyConfidenceMonitor(row.key.slice("monitor:".length))}>Identify display</DropdownMenuItem> : null}
                          {row.modes?.length ? (
                            <>
                              <DropdownMenuLabel>Video format</DropdownMenuLabel>
                              <DropdownMenuRadioGroup value={String(mode?.id ?? "")} onValueChange={(value) => { const next = assign(row, { mode: Number(value) }); if (on) void start(row, next); }}>
                                {row.modes.map((candidate) => <DropdownMenuRadioItem key={candidate.id} value={String(candidate.id)}>{candidate.name} · {candidate.width} × {candidate.height}</DropdownMenuRadioItem>)}
                              </DropdownMenuRadioGroup>
                              <DropdownMenuSeparator />
                            </>
                          ) : null}
                          <DropdownMenuItem onSelect={() => window.open(`/timer/${encodeURIComponent(slug)}?look=${encodeURIComponent(look.id)}${look.audience === "stage" ? "&view=stage" : ""}`, "_blank", "noopener")}>Open preview</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </span>
                </div>
                {view.dropped ? (
                  <p className="mt-3 flex items-start gap-2 rounded-lg border border-[var(--sa-warn)]/40 bg-[var(--sa-warn)]/10 px-3 py-2 text-[13px] text-board-text"><AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--sa-warn)]" />{view.dropped}</p>
                ) : null}
                {view.message && view.tone !== "ok" ? (
                  <div className={`mt-3 flex flex-wrap items-start gap-2 rounded-lg border px-3 py-2 text-[13px] ${view.tone === "danger" ? "border-[var(--sa-danger)]/40 bg-[var(--sa-danger)]/10" : "border-[var(--sa-border)] bg-[var(--sa-surface-2)]"}`} role={view.tone === "danger" ? "alert" : undefined}>
                    <CircleAlert aria-hidden="true" className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${view.tone === "danger" ? "text-[var(--sa-danger)]" : "text-[var(--sa-ink-3)]"}`} />
                    <span className="min-w-0 flex-1 text-board-text">{view.message}</span>
                    {view.retry && canEdit ? <button type="button" className={buttonA} onClick={() => void start(row, assignment)}><RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />Try again</button> : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </section>
      ) : null)}
      <p className="text-xs text-[var(--sa-ink-3)]">Screens on this computer only. Looks are shared with your team in Settings › Looks.</p>
    </div>
  );
}

export { outputKey };
