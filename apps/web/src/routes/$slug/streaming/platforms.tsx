import { plainFailure } from "@showpilot/shared/ui-feedback";
import { QuietActivity } from "@/components/ui/QuietActivity";
import { workspaceCopy } from "@showpilot/shared";
import { useTerms as useWorkspaceTerms } from "@/components/workspace/WorkspaceProvider";
import { Link as RouterLink, createFileRoute, useBlocker } from "@tanstack/react-router";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { useState, useCallback, useEffect } from "react";
import { useOperatorRead } from "@/hooks/useOperatorRead";
import { ReadFailureNotice } from "@/components/layout/ReadFailureNotice";
import { RouteError } from "@/components/ui/RouteRecovery";
import {
  Radio,
  Plus,
  Pencil,
  Trash2,
  Zap,
  ZapOff,
  Loader2,
  X,
  Link,
  Activity,
  MoreHorizontal,
  Youtube,
  Facebook,
  Twitch,
  Server,
} from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ToggleA, buttonA as secondaryA, dangerA, eyebrowA, inputA, primaryA, quietA } from "@/components/settings/settings-a";
import {
  getStreamDestinations,
  addStreamDestination,
  updateStreamDestination,
  deleteStreamDestination,
  toggleStreamDestination,
  connectDestinationsToInput,
  disconnectAllDestinations,
  getOutputStatuses,
  type StreamOutputStatus,
} from "@/lib/stream-destinations";
import { getLiveInputs } from "@/lib/stream";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { ConfirmedWriteNotice } from "@/components/layout/ConfirmedWriteNotice";
import { useConfirmedWrite } from "@/hooks/useConfirmedWrite";
import { createBrowserId } from "@/lib/browser-id";

type Platform = "youtube" | "facebook" | "twitch" | "custom";

const PLATFORM_CONFIG: Record<
  Platform,
  { label: string; color: string; defaultRtmp: string }
> = {
  youtube: {
    label: "YouTube",
    color: "border-red-500/35 bg-red-500/10 text-red-300",
    defaultRtmp: "rtmp://a.rtmp.youtube.com/live2",
  },
  facebook: {
    label: "Facebook",
    color: "border-blue-500/35 bg-blue-500/10 text-blue-300",
    defaultRtmp: "rtmps://live-api-s.facebook.com:443/rtmp/",
  },
  twitch: {
    label: "Twitch",
    color: "border-purple-500/35 bg-purple-500/10 text-purple-300",
    defaultRtmp: "rtmp://live.twitch.tv/app",
  },
  custom: {
    label: "Custom RTMP",
    color: "border-[var(--sa-border-strong)] text-[var(--sa-ink-2)]",
    defaultRtmp: "",
  },
};

export const Route = createFileRoute("/$slug/streaming/platforms")({
  pendingComponent: () => <PageSkeleton />,
  errorComponent: RouteError,
  loader: async ({ context, abortController }) => {
    const { withPermission } = await import("@/lib/route-permissions");
    await withPermission(context.role, "streaming_suite:access", context.slug, context.orgId);
    const [destinations, inputs] = await Promise.all([
      getStreamDestinations({ data: { orgId: context.orgId }, signal: abortController.signal }),
      getLiveInputs({ data: { orgId: context.orgId }, signal: abortController.signal }),
    ]);
    return { destinations, inputs, orgId: context.orgId };
  },
  component: PlatformsPage,
});

type Destination = Awaited<ReturnType<typeof getStreamDestinations>>[number];
type PlatformInitial = { destinations: Destination[]; inputs: Awaited<ReturnType<typeof getLiveInputs>>; orgId: string };
type DestinationDraft = { name: string; platform: Platform; rtmpUrl: string; streamKey: string };
const PLATFORM_ICONS: Record<Platform, React.ElementType> = { youtube: Youtube, facebook: Facebook, twitch: Twitch, custom: Server };
function platformName(value: string): Platform {
  return value === "youtube" || value === "facebook" || value === "twitch" ? value : "custom";
}

function PlatformsPage() {
  const initial = Route.useLoaderData();
  const { slug } = Route.useParams();
  return <PlatformsWorkspace key={initial.orgId} initial={initial} slug={slug} />;
}
export function PlatformsWorkspace({ initial, slug = "" }: { initial: PlatformInitial; slug?: string }) {
  const { orgId } = initial;
  const readConfiguration = useCallback(async (signal: AbortSignal) => {
    const [destinations, inputs] = await Promise.all([
      getStreamDestinations({ data: { orgId }, signal }), getLiveInputs({ data: { orgId }, signal }),
    ]);
    return { destinations, inputs };
  }, [orgId]);
  const read = useOperatorRead({
    key: JSON.stringify([orgId, initial.destinations, initial.inputs]),
    initialValue: { destinations: initial.destinations, inputs: initial.inputs }, read: readConfiguration,
    errorMessage: "Destinations could not be refreshed. Previously confirmed values are shown. Retry before making changes.",
  });
  const { destinations, inputs } = read.value;
  const writes = useConfirmedWrite(orgId);
  const outputWrites = useConfirmedWrite(orgId);
  const outputLocked = outputWrites.state.status !== "idle";
  const stopping = outputWrites.state.status !== "idle" && outputWrites.state.label === "Disconnect all destinations";
  const locked = writes.state.status !== "idle", busy = writes.state.status === "saving";
  const controlsDisabled = locked || outputLocked || read.refreshing || !!read.error;
  const [editor, setEditor] = useState<{ key: string; existing: Destination | null; open: boolean } | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const dirty = locked || outputLocked || formDirty;
  const blocker = useBlocker({ shouldBlockFn: () => dirty, enableBeforeUnload: dirty, withResolver: true });
  useEffect(() => { if (!dirty && blocker.status === "blocked") blocker.proceed(); }, [dirty, blocker]);
  const openEditor = (existing: Destination | null) => {
    if (controlsDisabled) return;
    setFormDirty(false); setEditor({ key: createBrowserId(), existing, open: true });
  };
  const closeEditor = async () => {
    if (busy) return;
    if (locked) { setEditor(current => current ? { ...current, open: false } : null); return; }
    if (formDirty && !await confirm({ title: "Discard destination draft?", description: "Your unsaved destination fields will be discarded.", confirmLabel: "Discard draft" })) return;
    setEditor(null); setFormDirty(false);
  };
  const saveDraft = (draft: DestinationDraft) => {
    if (!editor || controlsDisabled) return;
    const existing = editor.existing;
    void writes.start({
      label: existing ? "Update destination" : "Add destination",
      write: (requestId, signal) => existing
        ? updateStreamDestination({ data: { orgId, id: existing.id, requestId, updates: draft }, signal })
        : addStreamDestination({ data: { orgId, requestId, ...draft }, signal }),
      apply: () => read.invalidate(),
      finish: async (_result, signal) => {
        const confirmed = await read.refresh(); signal.throwIfAborted();
        if (!confirmed) throw new Error("The destination was saved, but the list could not be refreshed. Retry refresh without repeating the save.");
        setEditor(null); setFormDirty(false);
      },
    });
  };
  const reviewStored = async () => {
    if (reviewing || writes.state.status !== "failed") return;
    if (!await confirm({ title: "Review stored destinations?", description: "The previous save may already have completed. Check the refreshed list before submitting another destination. Your draft will be kept.", confirmLabel: "Review destinations", variant: "warning" })) return;
    setReviewing(true);
    if (await read.refresh()) writes.discard();
    setReviewing(false);
  };
  const notice = <><ConfirmedWriteNotice collectionLabel="destinations" state={writes.state} retry={() => void writes.retry()} review={() => void reviewStored()} reviewing={reviewing} />{editor?.open && read.error && <p role="alert" className="text-sm text-amber-200">{plainFailure(read.error.message)}</p>}</>;
  const [reviewingOutputs, setReviewingOutputs] = useState(false);
  const activeCount = destinations.filter((d) => d.enabled).length;
  const connectedCount = destinations.filter((d) => d.cfOutputId).length;
  const readyInputs = inputs.filter(input => input.setupState === "ready");
  const hasInputs = readyInputs.length > 0;
  const outputKey = JSON.stringify([orgId, destinations.map(destination => [destination.id, destination.cfOutputId, destination.liveInputId])]);
  const readOutputs = useCallback((signal: AbortSignal) => getOutputStatuses({ data: { orgId }, signal }), [orgId]);
  const outputRead = useOperatorRead<Record<string, StreamOutputStatus>>({
    key: outputKey,
    initialValue: {},
    read: readOutputs,
    enabled: connectedCount > 0,
    intervalMs: 5_000,
    errorMessage: "Output status could not be refreshed. Last confirmed values are kept; verify the broadcast on each destination platform.",
  });
  const outputStatuses = outputRead.value;
  const unknownCount = Object.values(outputStatuses).filter(state => state.status === "unknown").length;
  const outputFailure = outputRead.error ?? (unknownCount && outputRead.confirmedAt !== null ? {
    message: `Could not confirm ${unknownCount} output${unknownCount === 1 ? "" : "s"}. Retry output status or check the destination platform.`,
    occurredAt: outputRead.confirmedAt,
  } : null);

  const finishOutput = async (_result: unknown, signal: AbortSignal) => {
    const confirmed = await read.refresh(); signal.throwIfAborted();
    if (!confirmed) throw new Error("The output command completed, but destinations could not be refreshed. Retry refresh without repeating the command.");
  };
  const requireSuccess = (results: { id: string; success: boolean; error?: string }[]) => {
    const failed = results.filter(result => !result.success);
    if (failed.length) throw new Error(failed.map(result => `${destinations.find(destination => destination.id === result.id)?.name ?? "Destination"}: ${result.error ?? "Outcome unconfirmed"}`).join("; "));
    return results;
  };
  const reviewOutputs = async () => {
    if (reviewingOutputs || outputWrites.state.status !== "failed") return;
    if (!await confirm({ title: "Review stored outputs?", description: "The previous command may still complete. Reviewing does not stop it. Use Disconnect all destinations to cancel an unconfirmed Go Live request.", confirmLabel: "Review outputs", variant: "warning" })) return;
    setReviewingOutputs(true);
    if (await read.refresh()) outputWrites.discard();
    setReviewingOutputs(false);
  };
  const handleToggle = async (destination: Destination) => {
    if (controlsDisabled) return;
    const enabled = !destination.enabled;
    if (!enabled && destination.cfOutputId && !await confirm({ title: `Disable ${destination.name}?`, description: "This will stop forwarding to this destination and remove it from the next Go Live selection.", confirmLabel: "Disable destination", variant: "warning" })) return;
    void outputWrites.start({
      label: `${enabled ? "Enable" : "Disable"} ${destination.name}`,
      write: (requestId, signal) => toggleStreamDestination({ data: { orgId, id: destination.id, enabled, requestId }, signal }),
      apply: () => read.invalidate(), finish: finishOutput,
    });
  };
  const handleDelete = async (destination: Destination) => {
    if (controlsDisabled || !await confirm({ title: `Delete ${destination.name}?`, description: "This stops any output for this destination and removes its saved configuration and stream key.", confirmLabel: "Delete destination" })) return;
    void outputWrites.start({
      label: `Delete ${destination.name}`,
      write: (requestId, signal) => deleteStreamDestination({ data: { orgId, id: destination.id, requestId }, signal }),
      apply: () => read.invalidate(), finish: finishOutput,
    });
  };
  const handleGoLive = async () => {
    if (!hasInputs || controlsDisabled) return;
    const selected = destinations.filter(destination => destination.enabled);
    const liveInput = readyInputs[0];
    const targets = selected.map(destination => ({ id: destination.id, version: destination.outputVersion }));
    if (!await confirm({ title: "Go live to these destinations?", description: `${liveInput.name} will forward to ${selected.map(destination => destination.name).join(", ")}. Check that your encoder is sending the intended program.`, confirmLabel: "Go Live", variant: "warning" })) return;
    void outputWrites.start({
      label: "Go Live",
      write: async (requestId, signal) => requireSuccess(await connectDestinationsToInput({ data: { orgId, liveInputId: liveInput.id, requestId, targets }, signal })),
      apply: () => read.invalidate(), finish: finishOutput,
    });
  };
  const handleStopAll = async () => {
    if (stopping) return;
    const selected = destinations.filter(destination => destination.enabled || destination.cfOutputId);
    const targets = selected.map(destination => ({ id: destination.id, version: destination.outputVersion }));
    if (!targets.length || !await confirm({ title: "Disconnect all destinations?", description: `Stop forwarding to ${selected.map(destination => destination.name).join(", ")} and cancel pending Go Live requests for them. Your encoder and live input stay running.`, confirmLabel: "Disconnect all destinations", variant: "warning" })) return;
    void outputWrites.replace({
      label: "Disconnect all destinations",
      write: async (requestId, signal) => requireSuccess(await disconnectAllDestinations({ data: { orgId, requestId, targets }, signal })),
      apply: () => read.invalidate(), finish: finishOutput,
    });
  };

  const outputChecked = Object.keys(outputStatuses).length > 0;
  const enabledOutputs = Object.values(outputStatuses).filter(state => state.status === "enabled").length;
  const liveInput = readyInputs[0] ?? null;
  const goLiveReason = !hasInputs ? "Create a live input on Stream first" : activeCount === 0 ? "Enable at least one destination" : undefined;
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const outputWord = (dest: Destination) => {
    const status = outputStatuses[dest.id]?.status;
    if (!dest.cfOutputId) return dest.enabled ? { tone: "muted" as const, filled: true, label: "Selected for Go Live" } : { tone: "muted" as const, filled: false, label: "Not selected" };
    if (status === "enabled") return { tone: "ok" as const, filled: true, label: "Output enabled" };
    if (status === "disabled") return { tone: "muted" as const, filled: false, label: "Output disabled" };
    if (status === "missing") return { tone: "danger" as const, filled: true, label: "Output missing at provider" };
    if (status === "unconfirmed") return { tone: "warn" as const, filled: true, label: "Connection unconfirmed" };
    return { tone: "warn" as const, filled: true, label: "Output details could not be loaded." };
  };
  const toneDot = { ok: "bg-[var(--sa-ok)]", warn: "bg-[var(--sa-warn)]", danger: "bg-[var(--sa-danger)]", muted: "bg-[var(--sa-ink-3)]" };

  return (
    <div className="schedule-a h-full min-w-0 overflow-auto bg-board-bg">
      {ConfirmDialogEl}
      <div className="mx-auto flex w-full max-w-[880px] flex-col gap-5 px-4 pb-12 pt-6 md:px-8 min-[1800px]:max-w-[1200px]">
        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-board-text">Multi-Platform</h1>
            <p className="mt-1.5 text-[13px] text-[var(--sa-ink-2)]">Simulcast to multiple streaming platforms</p>
          </div>
          {destinations.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={handleGoLive} disabled={controlsDisabled || !hasInputs || activeCount === 0} title={goLiveReason ?? ""}
                className={connectedCount > 0 ? secondaryA : primaryA}>
                <Zap className="h-3.5 w-3.5" />Go Live
              </button>
              <button onClick={handleStopAll} disabled={stopping || (activeCount === 0 && connectedCount === 0)} className={dangerA}>
                {stopping && outputWrites.state.status === "saving" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ZapOff className="h-3.5 w-3.5" />}Disconnect all destinations
              </button>
              <button onClick={() => openEditor(null)} disabled={controlsDisabled} className={connectedCount > 0 ? quietA : secondaryA}>
                <Plus className="h-3.5 w-3.5" />Add Destination
              </button>
            </div>
          )}
        </header>

        <ReadFailureNotice error={read.error} refreshing={read.refreshing} retry={read.retry} label="Retry destinations" />
        {!editor?.open && notice}
        <ConfirmedWriteNotice collectionLabel="outputs" state={outputWrites.state} retry={() => void outputWrites.retry()} review={() => void reviewOutputs()} reviewing={reviewingOutputs} />
        {editor && !editor.open && <button className={`${secondaryA} self-start`} onClick={() => setEditor({ ...editor, open: true })}>Review destination draft</button>}
        {read.refreshing && <QuietActivity />}
        <ReadFailureNotice error={outputFailure} refreshing={outputRead.refreshing} retry={outputRead.retry} label="Retry output status" />

        {!hasInputs && destinations.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--sa-warn)]/30 bg-[var(--sa-warn)]/[0.06] px-4 py-3">
            <Link aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--sa-warn)]" />
            <p className="min-w-0 flex-1 text-[13px] text-board-text">No live input configured. Create one on the Stream page to enable simulcasting.</p>
            <RouterLink to="/$slug/streaming/health" params={{ slug }} className={secondaryA}><Activity className="h-3.5 w-3.5" />Open Stream</RouterLink>
          </div>
        )}

        {destinations.length > 0 ? (
          <section aria-label="Summary" className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] px-4 py-3">
            {[
              { label: "Live input", value: liveInput ? <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-[var(--sa-ok)]" />{liveInput.name}{connectedCount === 0 ? <span className="text-[var(--sa-ink-2)]">Ready</span> : null}</span> : <span className="text-[var(--sa-warn)]">None ready</span> },
              { label: "Destinations", value: plural(destinations.length, "destination") },
              { label: "Enabled", value: `${activeCount} enabled` },
              ...(connectedCount > 0 ? [{ label: "Configured outputs", value: plural(connectedCount, "configured output") }] : []),
            ].map((stat, index) => (
              <div key={stat.label} className={`min-w-0 ${index ? "sm:border-l sm:border-[var(--sa-border)] sm:pl-6" : ""}`}>
                <p className={eyebrowA}>{stat.label}</p>
                <p className="mt-0.5 text-[13px] font-medium text-board-text">{stat.value}</p>
              </div>
            ))}
            {connectedCount === 0 ? <RouterLink to="/$slug/streaming/health" params={{ slug }} className={`${quietA} ml-auto`}><Activity className="h-3.5 w-3.5" />Open Stream</RouterLink> : null}
          </section>
        ) : null}

        {connectedCount > 0 && (
          <section aria-label="Output status" className="rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] px-4 py-3">
            <p className="text-[13px] font-medium text-board-text">{outputChecked ? `${plural(enabledOutputs, "output")} enabled${unknownCount ? ` · ${unknownCount} status${unknownCount === 1 ? "" : "es"} unavailable` : ""}` : outputRead.refreshing ? <QuietActivity label="" /> : "Output details could not be loaded."}</p>
            <p className="mt-0.5 text-xs text-[var(--sa-ink-2)]">Enabled means forwarding is configured. Verify the broadcast on each destination platform.</p>
          </section>
        )}

        {destinations.length === 0 ? (
          <>
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-[var(--sa-border-strong)] px-6 py-14 text-center">
              <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[var(--sa-surface-2)] text-[var(--sa-ink-2)]"><Radio className="h-4 w-4" /></span>
              <h2 className="text-[15px] font-semibold text-board-text">No streaming destinations</h2>
              <p className="max-w-[420px] text-[13px] leading-[1.6] text-[var(--sa-ink-2)]">Add YouTube, Facebook, Twitch, or custom RTMP destinations to simulcast your live input.</p>
              <button onClick={() => openEditor(null)} disabled={controlsDisabled} className={`${primaryA} mt-1`}><Plus className="h-3.5 w-3.5" />Add Destination</button>
            </div>
            <section aria-label="How it works" className="rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] px-5 py-4">
              <p className={eyebrowA}>How it works</p>
              <ol className="mt-2 list-decimal space-y-1 pl-4 text-[13px] text-[var(--sa-ink-2)]">
                <li>Add your streaming platform credentials (RTMP URL + stream key).</li>
                <li>Enable the destinations you want to stream to.</li>
                <li>Hit <strong className="text-board-text">Go Live</strong> to start simulcasting via Cloudflare Stream Connect.</li>
              </ol>
              <p className="mt-2 text-xs text-[var(--sa-ink-3)]">Make sure you have a live input configured on the Stream page and your encoder is sending to it.</p>
            </section>
          </>
        ) : (
          <section aria-label="Destinations" className="overflow-hidden rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)]">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-[var(--sa-border)] px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_200px_96px]">
              <span className={eyebrowA}>Destination</span>
              <span className={`${eyebrowA} max-sm:hidden`}>{connectedCount > 0 ? "Output" : "Before Go Live"}</span>
              <span className={eyebrowA}>Go Live</span>
            </div>
            <ul>
              {destinations.map((dest) => {
                const platform = platformName(dest.platform);
                const config = PLATFORM_CONFIG[platform] ?? PLATFORM_CONFIG.custom;
                const PlatformIcon = PLATFORM_ICONS[platform];
                const word = outputWord(dest);
                const status = outputStatuses[dest.id];
                const outputError = status?.status === "unknown" ? status.error : null;
                const providerError = status?.status === "missing" ? "The provider rejected this output request. Review its configuration before retrying." : null;
                return (
                  <li key={dest.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b border-[var(--sa-border)] px-4 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_200px_96px]">
                    <div className={`flex min-w-0 items-start gap-3 ${dest.enabled ? "" : "opacity-60"}`}>
                      <span aria-hidden="true" className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--sa-border-strong)] text-[var(--sa-ink-2)]"><PlatformIcon className="h-3.5 w-3.5" /></span>
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2"><span className={`rounded-md border px-1.5 py-0.5 text-xs font-medium ${config.color}`}>{config.label}</span><span className="break-words text-[13px] font-semibold text-board-text">{dest.name}</span></p>
                        {dest.rtmpUrl ? <p className="mt-0.5 truncate font-mono text-xs text-[var(--sa-ink-2)]">{dest.rtmpUrl}</p> : null}
                        {dest.hasStreamKey ? <p className="text-xs text-[var(--sa-ink-3)]">Stream key saved · enter a new key to replace it</p> : null}
                        {outputError ? <p className="mt-0.5 text-xs text-[var(--sa-warn)]">{plainFailure(outputError)}</p> : providerError ? <p className="mt-0.5 text-xs text-[var(--sa-warn)]">{providerError}</p> : null}
                        <p className="mt-1 flex items-center gap-2 text-[13px] text-board-text sm:hidden"><span aria-hidden="true" className={`h-2 w-2 rounded-full ${word.filled ? toneDot[word.tone] : "shadow-[inset_0_0_0_1.5px_var(--sa-ink-3)]"}`} />{word.label}</p>
                      </div>
                    </div>
                    <p className="flex items-center gap-2 text-[13px] text-board-text max-sm:hidden"><span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${word.filled ? toneDot[word.tone] : "shadow-[inset_0_0_0_1.5px_var(--sa-ink-3)]"}`} /><span className={word.tone === "muted" && !word.filled ? "text-[var(--sa-ink-3)]" : ""}>{word.label}</span></p>
                    <div className="flex items-center justify-end gap-1 sm:justify-between">
                      <ToggleA checked={dest.enabled} disabled={controlsDisabled} label={`${dest.enabled ? "Disable" : "Enable"} ${dest.name}`} onChange={() => void handleToggle(dest)} />
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button type="button" disabled={controlsDisabled} aria-label={`Actions for ${dest.name}`} className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--sa-ink-3)] hover:bg-[var(--sa-surface-2)] hover:text-board-text disabled:opacity-40 max-lg:h-11 max-lg:w-11"><MoreHorizontal className="h-4 w-4" /></button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="schedule-a w-[250px]">
                          <DropdownMenuItem aria-label={`Edit ${dest.name}`} onSelect={() => openEditor(dest)}><Pencil className="h-3.5 w-3.5" />Edit {dest.name}</DropdownMenuItem>
                          {dest.cfOutputId ? <DropdownMenuLabel className="text-xs font-normal leading-[1.45] text-[var(--sa-ink-3)]">Disable a connected destination before replacing its credentials.</DropdownMenuLabel> : null}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" aria-label={`Delete ${dest.name}`} onSelect={() => void handleDelete(dest)}><Trash2 className="h-3.5 w-3.5" />Delete {dest.name}</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {connectedCount > 0 && destinations.some((d) => d.platform === "youtube") && (
          <section aria-label="YouTube timing" className="rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] px-4 py-3">
            <p className="flex items-center gap-2 text-[13px] font-semibold text-board-text"><Youtube aria-hidden="true" className="h-3.5 w-3.5 text-[var(--sa-ink-3)]" />YouTube Timing</p>
            <p className="mt-1 text-[13px] leading-[1.55] text-[var(--sa-ink-2)]">An enabled output confirms the forwarding configuration. Check the incoming video and broadcast state in YouTube Studio before telling viewers the stream is live.</p>
          </section>
        )}

        {editor && <DestinationFormModal key={editor.key} existing={editor.existing} open={editor.open} locked={locked} busy={busy} controlsDisabled={controlsDisabled} onClose={() => void closeEditor()} onSave={saveDraft} onDirty={setFormDirty} notice={notice} />}
        <Dialog open={blocker.status === "blocked"} onOpenChange={open => { if (!open && blocker.status === "blocked") blocker.reset(); }}>
          <DialogContent aria-modal="true" showCloseButton={false} className="schedule-a rounded-[14px] border-[var(--sa-border-strong)] bg-[var(--sa-surface)] text-board-text"><DialogTitle>Leave Multi-Platform?</DialogTitle><DialogDescription>Unsaved drafts and retry controls will be discarded. An unconfirmed save or output command may still complete. Use Disconnect all destinations to cancel Go Live before leaving. Review stored destinations when you return.</DialogDescription><div className="flex flex-wrap justify-end gap-2"><button className={secondaryA} onClick={() => blocker.status === "blocked" && blocker.reset()}>Stay</button><button className={secondaryA} onClick={() => blocker.status === "blocked" && blocker.proceed()}>Leave Multi-Platform</button></div></DialogContent>
        </Dialog>
      </div>
    </div>
  );
}

function DestinationFormModal({ existing, open, locked, busy, controlsDisabled, onClose, onSave, onDirty, notice }: {
  existing: Destination | null; open: boolean; locked: boolean; busy: boolean; controlsDisabled: boolean;
  onClose: () => void; onSave: (draft: DestinationDraft) => void; onDirty: (dirty: boolean) => void; notice: React.ReactNode;
}) {
  const workspaceTerms = useWorkspaceTerms();
  const [name, setName] = useState(existing?.name ?? "");
  const [platform, setPlatform] = useState<Platform>(existing ? platformName(existing.platform) : "youtube");
  const [rtmpUrl, setRtmpUrl] = useState(existing?.rtmpUrl ?? PLATFORM_CONFIG.youtube.defaultRtmp);
  const [streamKey, setStreamKey] = useState("");
  const dirty = name !== (existing?.name ?? "") || platform !== (existing ? platformName(existing.platform) : "youtube") || rtmpUrl !== (existing?.rtmpUrl ?? PLATFORM_CONFIG.youtube.defaultRtmp) || !!streamKey;
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  const fieldClass = inputA;
  const changePlatform = (next: Platform) => {
    setPlatform(next);
    if (!existing) { setRtmpUrl(PLATFORM_CONFIG[next].defaultRtmp); if (!name) setName(PLATFORM_CONFIG[next].label); }
  };
  return <Dialog open={open} onOpenChange={next => { if (!next && !busy) onClose(); }}>
    <DialogContent aria-modal="true" showCloseButton={false} className="schedule-a flex max-h-[90dvh] flex-col gap-0 overflow-hidden rounded-[14px] border-[var(--sa-border-strong)] bg-[var(--sa-surface)] p-0 text-board-text sm:max-w-[480px]">
      <div className="flex shrink-0 items-start justify-between gap-3 px-5 pb-2 pt-5">
        <div className="space-y-1"><DialogTitle className="text-base font-semibold">{existing ? "Edit Destination" : "Add Destination"}</DialogTitle><DialogDescription className="text-[13px] text-[var(--sa-ink-2)]">Save the destination credentials. Enable it and use Go Live separately to start forwarding.</DialogDescription></div>
        <button type="button" disabled={busy} onClick={onClose} aria-label="Close destination editor" className="-mr-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--sa-ink-3)] hover:bg-[var(--sa-surface-2)] hover:text-board-text max-lg:h-11 max-lg:w-11"><X className="size-4" /></button>
      </div>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={event => { event.preventDefault(); if (!controlsDisabled) onSave({ name: name.trim(), platform, rtmpUrl: rtmpUrl.trim(), streamKey: streamKey.trim() }); }}>
        <div className="min-h-0 space-y-4 overflow-y-auto px-5 pb-5 pt-3">
          {notice}
          <fieldset disabled={locked} className="space-y-4">
            <fieldset><legend className="mb-1.5 text-[13px] font-medium">Platform</legend><div className="grid grid-cols-2 gap-2">{(["youtube", "facebook", "twitch", "custom"] satisfies Platform[]).map(value => { const Icon = PLATFORM_ICONS[value]; return <button type="button" key={value} aria-pressed={platform === value} onClick={() => changePlatform(value)} className={`flex h-11 items-center gap-2.5 rounded-lg border px-3 text-[13px] ${platform === value ? "border-board-text/60 bg-[var(--sa-surface-2)] font-medium text-board-text" : "border-[var(--sa-border-strong)] text-[var(--sa-ink-2)] hover:text-board-text"}`}><Icon aria-hidden="true" className="h-3.5 w-3.5" />{PLATFORM_CONFIG[value].label}</button>; })}</div></fieldset>
            <div className="space-y-1.5"><label htmlFor="destination-name" className="text-[13px] font-medium">Display Name</label><input id="destination-name" required maxLength={200} value={name} onChange={event => setName(event.target.value)} placeholder={workspaceCopy("e.g. Church YouTube", workspaceTerms)} className={fieldClass} /></div>
            <div className="space-y-1.5"><label htmlFor="destination-url" className="text-[13px] font-medium">RTMP URL</label><input id="destination-url" required maxLength={500} pattern="[rR][tT][mM][pP][sS]?://.*" value={rtmpUrl} onChange={event => setRtmpUrl(event.target.value)} placeholder="rtmps://…" className={`${fieldClass} font-mono`} /></div>
            <div className="space-y-1.5"><label htmlFor="destination-key" className="text-[13px] font-medium">{existing ? "New stream key" : "Stream key"}</label><input id="destination-key" type="password" autoComplete="new-password" required={!existing} maxLength={500} value={streamKey} onChange={event => setStreamKey(event.target.value)} aria-describedby="destination-key-help" className={`${fieldClass} font-mono`} /><p id="destination-key-help" className="text-xs text-[var(--sa-ink-3)]">{existing ? "Leave blank to keep the stored key. Disable a connected destination before replacing its credentials." : "Enter the stream key from your destination platform."}</p></div>
          </fieldset>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--sa-border)] bg-board-bg px-5 py-3.5"><button type="button" disabled={busy} onClick={onClose} className={quietA}>{locked ? "Close editor" : "Cancel"}</button><button type="submit" disabled={controlsDisabled || !name.trim() || !rtmpUrl.trim() || (!existing && !streamKey.trim())} className={primaryA} aria-label={busy ? "Saving…" : existing ? "Update destination" : "Add destination"}>{busy ? <QuietActivity label="Saving…" /> : existing ? "Update destination" : "Add destination"}</button></div>
      </form>
    </DialogContent>
  </Dialog>;
}
