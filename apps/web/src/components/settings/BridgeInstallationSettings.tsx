import { plainFailure } from "@showpilot/shared/ui-feedback";
import { QuietActivity } from "@/components/ui/QuietActivity";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronRight, Copy, KeyRound, Monitor, RefreshCw } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { getBridgeSelection, takeBridgeControl } from "@/lib/bridge-selection";
import { createBridgeInstallation, getBridgeInstallations, revokeBridgeInstallationKey, rotateBridgeInstallationKey } from "@/lib/bridge-installations";
import type { BridgeInstallationSummary } from "@/lib/bridge-credentials.server";

export function BridgeInstallationSettings({ orgId }: { orgId: string }) {
  return <InstallationSettings key={orgId} orgId={orgId} />;
}

function InstallationSettings({ orgId }: { orgId: string }) {
  const [installations, setInstallations] = useState<BridgeInstallationSummary[]>([]);
  const [selection, setSelection] = useState<Awaited<ReturnType<typeof getBridgeSelection>>>({ activeInstallation: null, connections: [] });
  const [takeover, setTakeover] = useState<BridgeInstallationSummary | null>(null);
  const [label, setLabel] = useState("");
  const [issued, setIssued] = useState<{ key: string; previousKeysExpireAt?: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const activeOrg = useRef<string | null>(orgId);
  useEffect(() => {
    activeOrg.current = orgId;
    setIssued(null); setInstallations([]); setError(null); setNotice(null); setLoading(true); setBusy(false);
    void Promise.all([getBridgeInstallations({ data: { orgId } }), getBridgeSelection({ data: { orgId } })])
      .then(([items, selected]) => { if (activeOrg.current === orgId) { setInstallations(items); setSelection(selected); } })
      .catch((cause) => { if (activeOrg.current === orgId) setError(cause instanceof Error ? cause.message : "Could not load Bridge installations."); })
      .finally(() => { if (activeOrg.current === orgId) setLoading(false); });
    return () => { activeOrg.current = null; };
  }, [orgId]);

  async function change(action: "create" | "rotate" | "revoke", installationId?: string) {
    if (busy || (action === "create" && !label.trim())) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      if (action === "create") {
        const created = await createBridgeInstallation({ data: { orgId, label: label.trim() } });
        if (activeOrg.current !== orgId) return;
        setIssued(created); setLabel("");
      } else if (installationId) {
        if (action === "rotate") {
          const rotated = await rotateBridgeInstallationKey({ data: { orgId, installationId } });
          if (activeOrg.current !== orgId) return;
          setIssued(rotated);
          if (!rotated.connectionUpdated) setNotice("Key rotated. Connection status will refresh when the Bridge next communicates.");
        } else {
          const revoked = await revokeBridgeInstallationKey({ data: { orgId, installationId } });
          if (activeOrg.current !== orgId) return;
          setIssued(null);
          setNotice(revoked.connectionUpdated ? "Installation revoked and disconnected." : "Installation revoked. Further commands are blocked; connection status will refresh on its next message.");
        }
      }
      const [items, selected] = await Promise.all([getBridgeInstallations({ data: { orgId } }), getBridgeSelection({ data: { orgId } })]);
      if (activeOrg.current === orgId) { setInstallations(items); setSelection(selected); }
    } catch (cause) {
      if (activeOrg.current === orgId) setError(cause instanceof Error ? cause.message : "Bridge credential change failed.");
    } finally { if (activeOrg.current === orgId) setBusy(false); }
  }

  async function refreshSelection() {
    setBusy(true); setError(null);
    try {
      const selected = await getBridgeSelection({ data: { orgId } });
      if (activeOrg.current === orgId) setSelection(selected);
    } catch (cause) { if (activeOrg.current === orgId) setError(cause instanceof Error ? cause.message : "Could not refresh Bridge status."); }
    finally { if (activeOrg.current === orgId) setBusy(false); }
  }

  async function confirmTakeover() {
    if (!takeover || busy) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const selected = await takeBridgeControl({ data: { orgId, installationId: takeover.id, expectedActiveInstallationId: selection.activeInstallation?.installationId ?? null, confirmed: true } });
      if (activeOrg.current === orgId) { setSelection(selected); setNotice(`${takeover.label} now controls venue devices.`); }
    } catch (cause) { if (activeOrg.current === orgId) setError(cause instanceof Error ? cause.message : "This change needs attention."); }
    finally { if (activeOrg.current === orgId) { setBusy(false); setTakeover(null); } }
  }

  const roleOf = (installation: BridgeInstallationSummary) => selection.connections.find(connection => connection.installationId === installation.id)?.role ?? null;
  const live = installations.filter(installation => installation.revokedAt === null);
  const revoked = installations.filter(installation => installation.revokedAt !== null);
  const activeConnected = selection.connections.some(connection => connection.role === "active");
  return <section aria-label="Bridge installations" className="schedule-a flex flex-col gap-4 rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] px-5 py-5">
    <div><h2 className="text-[15px] font-semibold text-board-text">Bridge installations</h2><p className="mt-1 text-[13px] leading-[1.55] text-[var(--sa-ink-2)]">Give each computer its own key. Only the active Bridge controls venue devices. A standby never takes over automatically.</p></div>
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--sa-border)] bg-board-bg/40 px-3.5 py-2.5">
      <p role="status" className={`inline-flex items-center gap-2 text-[13px] font-medium ${selection.activeInstallation && activeConnected ? "text-[var(--sa-ok)]" : "text-[var(--sa-warn)]"}`}>
        {selection.activeInstallation && activeConnected ? <CheckCircle2 aria-hidden="true" className="h-4 w-4" /> : <AlertTriangle aria-hidden="true" className="h-4 w-4" />}
        {selection.activeInstallation
          ? `Active: ${selection.activeInstallation.label}${activeConnected ? " · Connected" : " · Offline. Choose a connected standby to take control."}`
          : selection.connections.length > 0
            ? "No active Bridge. Choose a connected standby to take control."
            : "No active Bridge. The first installation to connect becomes active."}</p>
      <button type="button" disabled={busy} onClick={() => { void refreshSelection(); }} className={quiet}><RefreshCw className="h-3.5 w-3.5" />Refresh status</button>
    </div>
    {error && <p role="alert" className="text-[13px] text-[var(--sa-danger)]">{plainFailure(error)}</p>}
    {notice && <p role="status" className="text-[13px] text-[var(--sa-warn)]">{notice}</p>}
    {issued && <div className="flex flex-col gap-3 rounded-xl border border-[var(--sa-border-strong)] bg-board-bg/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="inline-flex items-center gap-2 text-[13px] font-semibold text-board-text"><KeyRound aria-hidden="true" className="h-4 w-4" />New Bridge key</p><span className="inline-flex h-6 items-center rounded-full border border-[var(--sa-warn)]/40 px-2 text-xs font-medium text-[var(--sa-warn)]">Shown once</span></div>
      <p className="text-[13px] text-[var(--sa-ink-2)]">Copy this key into the Bridge now. It is shown only here and cannot be retrieved later.</p>
      <div className="flex min-w-0 items-center gap-2 rounded-lg border border-[var(--sa-border-strong)] bg-board-bg px-3 py-1.5">
        <code className="min-w-0 flex-1 break-all font-mono text-[13px] text-board-text">{issued.key}</code>
        <button type="button" aria-label="Copy key" onClick={() => { void navigator.clipboard.writeText(issued.key).then(() => setNotice("Bridge key copied.")).catch(() => setError("Copy failed. Select and copy the key above.")); }} className={iconBtn}><Copy className="h-3.5 w-3.5" /></button>
      </div>
      {issued.previousKeysExpireAt && <p className="text-xs text-[var(--sa-ink-3)]">Previous keys remain valid for up to 10 minutes so you can update the Bridge without interrupting it.</p>}
      <div className="flex justify-end"><button type="button" aria-label="Dismiss key" onClick={() => setIssued(null)} className={quiet}>I saved it · Dismiss</button></div>
    </div>}
    {loading ? <QuietActivity label="Loading installations…" /> : live.length === 0 ? <p className="text-[13px] text-[var(--sa-ink-2)]">No Bridge installations yet.</p> : <ul className="flex flex-col border-t border-[var(--sa-border)]">
      {live.map((installation) => {
        const role = roleOf(installation);
        return <li key={installation.id} className="flex flex-wrap items-center gap-3 border-b border-[var(--sa-border)] py-3">
          <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--sa-border-strong)] text-[var(--sa-ink-2)]"><Monitor className="h-4 w-4" /></span>
          <div className="min-w-0 flex-1 basis-[10rem]"><p className="break-words text-[13px] font-semibold text-board-text">{installation.label}</p><p className="text-xs text-[var(--sa-ink-2)]">{installation.lastUsedAt !== null ? `Last used ${new Date(installation.lastUsedAt).toLocaleString()}` : "Not connected yet"}</p><p className="sr-only">{role === "active" ? "Active · Connected" : role === "standby" ? "Standby · Connected" : "Offline"}</p></div>
          {role ? <span className={`inline-flex h-6 items-center rounded-md px-2 text-xs font-semibold tracking-[0.04em] ${role === "active" ? "bg-[var(--sa-ok)]/10 text-[var(--sa-ok)]" : "bg-[var(--sa-surface-3)] text-[var(--sa-ink-2)]"}`}>{role === "active" ? "ACTIVE" : "STANDBY"}</span> : null}
          <span className={`inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs font-medium ${role ? "border-[var(--sa-ok)]/40 text-[var(--sa-ok)]" : "border-[var(--sa-border-strong)] text-[var(--sa-ink-2)]"}`}>{role ? <><CheckCircle2 aria-hidden="true" className="h-3 w-3" />Connected</> : "Offline"}</span>
          <div className="flex gap-1">
            {role === "standby" && <button type="button" disabled={busy} onClick={() => setTakeover(installation)} className={secondary}>Take control</button>}
            <button type="button" disabled={busy} onClick={() => { void change("rotate", installation.id); }} className={secondary}><RefreshCw className="h-3.5 w-3.5" />Rotate key</button>
            <button type="button" disabled={busy} onClick={() => { void change("revoke", installation.id); }} className={quiet}>Revoke</button>
          </div>
        </li>;
      })}
    </ul>}
    {revoked.length ? <details className="group rounded-lg border border-[var(--sa-border)] px-3.5 py-2.5">
      <summary className="flex min-h-7 cursor-pointer list-none items-center gap-2 text-[13px] text-board-text"><ChevronRight aria-hidden="true" className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />Revoked installations<span className="ml-auto truncate text-xs text-[var(--sa-ink-3)]">{revoked.map(item => item.label).join(" · ")}</span></summary>
      <ul className="mt-2 flex flex-col gap-1">{revoked.map(item => <li key={item.id} className="flex gap-2 text-xs text-[var(--sa-ink-2)]"><span>{item.label}</span><span>Revoked</span></li>)}</ul>
    </details> : null}
    <form onSubmit={(event) => { event.preventDefault(); void change("create"); }} className="flex flex-wrap items-center gap-2">
      <label className="min-w-0 flex-1 basis-[14rem]"><span className="sr-only">Installation name</span><input required maxLength={80} value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Installation name, e.g. Main room computer" aria-label="Installation name" className="h-10 w-full rounded-lg border border-[var(--sa-border-strong)] bg-board-bg px-3 text-[13px] text-board-text outline-none placeholder:text-[var(--sa-ink-3)] focus:border-board-text/60 max-lg:h-11" /></label>
      <button disabled={busy || !label.trim()} className={`${secondary} h-10`}><KeyRound className="h-3.5 w-3.5" />Create key</button>
    </form>
    <ConfirmDialog open={takeover !== null} onOpenChange={open => { if (!open && !busy) setTakeover(null); }} title={`Use ${takeover?.label ?? "this Bridge"} for venue devices?`}
      description={`This stops device output on ${selection.activeInstallation?.label ?? "the previous Bridge"} before activating the selected computer. Check any in-flight device commands before retrying them.`}
      confirmLabel="Take control" variant="warning" loading={busy} onConfirm={() => { void confirmTakeover(); }} />
  </section>;
}

const secondary = "inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--sa-border-strong)] bg-[var(--sa-surface-2)] px-3 text-[13px] font-medium text-board-text hover:bg-[var(--sa-surface-3)] disabled:opacity-40 max-lg:h-11";
const quiet = "inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[13px] font-medium text-[var(--sa-ink-2)] hover:bg-[var(--sa-surface-2)] hover:text-board-text disabled:opacity-40 max-lg:h-11";
const iconBtn = "flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--sa-ink-2)] hover:bg-[var(--sa-surface-2)] hover:text-board-text max-lg:h-11 max-lg:w-11";
