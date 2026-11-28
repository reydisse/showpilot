import { plainFailure } from "@showpilot/shared/ui-feedback";
import { QuietActivity } from "@/components/ui/QuietActivity";
import { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { approveBridgeDestination, getBridgeTargetPolicy, removeBridgeDestination } from "@/lib/bridge-target-settings";
import { BRIDGE_TARGET_PROTOCOLS } from "@showpilot/shared/bridge-target";
import type { ApprovedBridgeTarget } from "@/lib/bridge-targets.server";
import type { BridgeDeviceProtocol } from "@/lib/device-modules/types";

const protocolNames: Record<BridgeDeviceProtocol, string> = {
  atem: "ATEM", "dmx-artnet": "Art-Net", "dmx-sacn": "sACN", "http-command": "HTTP / HTTPS",
  obs: "OBS", osc: "OSC", pjlink: "PJLink", propresenter: "ProPresenter", "tcp-command": "TCP",
  udp: "UDP", "visca-ip": "VISCA over IP", wol: "Wake-on-LAN",
};
const fieldClass = "mt-1.5 block h-10 w-full min-w-0 rounded-lg border border-[var(--sa-border-strong)] bg-board-bg px-3 text-[13px] font-normal text-board-text outline-none placeholder:text-[var(--sa-ink-3)] focus:border-board-text/60 max-lg:h-11";
const labelClass = "min-w-0 text-[13px] font-medium text-board-text";

export function BridgeTargetSettings({ orgId }: { orgId: string }) {
  return <Targets key={orgId} orgId={orgId} />;
}
function Targets({ orgId }: { orgId: string }) {
  const [targets, setTargets] = useState<ApprovedBridgeTarget[]>([]);
  const [label, setLabel] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("");
  const [protocol, setProtocol] = useState<BridgeDeviceProtocol>("obs");
  const [removal, setRemoval] = useState<ApprovedBridgeTarget | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = useRef(true);
  useEffect(() => {
    current.current = true;
    void getBridgeTargetPolicy({ data: { orgId } })
      .then(items => { if (current.current) setTargets(items); })
      .catch(cause => { if (current.current) setError(cause instanceof Error ? cause.message : "Could not load approved destinations."); })
      .finally(() => { if (current.current) setLoading(false); });
    return () => { current.current = false; };
  }, [orgId]);

  async function change(action: "approve" | "remove") {
    if (busy || (action === "remove" && !removal)) return;
    setBusy(true); setError(null);
    try {
      const result = action === "approve"
        ? await approveBridgeDestination({ data: { orgId, label, host, port, protocol } })
        : await removeBridgeDestination({ data: { orgId, id: removal!.id, confirmed: true } });
      if (!current.current) return;
      setTargets(result.targets);
      setError(result.warning);
      if (action === "approve") { setLabel(""); setHost(""); setPort(""); }
    } catch (cause) { if (current.current) setError(cause instanceof Error ? cause.message : "Could not change destination approval."); }
    finally { if (current.current) { setBusy(false); setRemoval(null); } }
  }
  return <section aria-label="Approved destinations" className="schedule-a flex flex-col gap-4 rounded-xl border border-[var(--sa-border)] bg-[var(--sa-surface)] px-5 py-5">
    <div><h2 className="text-[15px] font-semibold text-board-text">Approved destinations</h2>
      <p className="mt-1 text-[13px] leading-[1.55] text-[var(--sa-ink-2)]">Approve the host, port and protocol for each venue device. Bridge commands to anything else are blocked.</p></div>
    {error && <p role="alert" className="text-[13px] text-[var(--sa-danger)]">{plainFailure(error, "This destination needs attention.")}</p>}
    <form className="grid min-w-0 grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_88px_minmax(0,1fr)_auto]" onSubmit={event => { event.preventDefault(); void change("approve"); }}>
      <label className={labelClass}>Destination name<input required maxLength={80} value={label} onChange={event => setLabel(event.target.value)} placeholder="Main room OBS" className={fieldClass} /></label>
      <label className={labelClass}>Host or IP address<input required maxLength={253} value={host} onChange={event => setHost(event.target.value)} placeholder="192.168.1.20" className={`${fieldClass} font-mono`} /></label>
      <label className={labelClass}>Port<input required type="number" min={1} max={65535} step={1} value={port} onChange={event => setPort(event.target.value)} placeholder="4455" className={`${fieldClass} font-mono`} /></label>
      <label className={labelClass}>Protocol<select value={protocol} onChange={event => { const selected = BRIDGE_TARGET_PROTOCOLS.find(value => value === event.target.value); if (selected) setProtocol(selected); }} className={fieldClass}>
        {BRIDGE_TARGET_PROTOCOLS.map(value => <option key={value} value={value}>{protocolNames[value]}</option>)}
      </select></label>
      <button type="submit" aria-label="Approve destination" disabled={busy || loading} className="inline-flex h-10 items-center justify-center rounded-lg border border-[var(--sa-border-strong)] bg-[var(--sa-surface-2)] px-3 text-[13px] font-medium text-board-text hover:bg-[var(--sa-surface-3)] disabled:opacity-40 max-lg:h-11">Approve</button>
      {protocol === "propresenter" && <p className="text-xs text-[var(--sa-ink-3)] sm:col-span-2 lg:col-span-5">Approve each configured port. ProPresenter commonly uses 50001 for stage display and 1025 for its API.</p>}
      {protocol === "wol" && <p className="text-xs text-[var(--sa-ink-3)] sm:col-span-2 lg:col-span-5">Wake-on-LAN sends to broadcast address 255.255.255.255 on port 9.</p>}
    </form>
    {loading ? <QuietActivity label="Loading approved destinations…" /> : targets.length === 0
      ? <p className="text-[13px] text-[var(--sa-ink-2)]">No Bridge destinations approved yet.</p>
      : <ul className="flex flex-col border-t border-[var(--sa-border)]">{targets.map(target => <li key={target.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--sa-border)] py-3">
        <div className="min-w-0"><p className="break-words text-[13px] font-semibold text-board-text">{target.label}</p><p className="break-all font-mono text-xs text-[var(--sa-ink-2)]">{target.host}:{target.port} · {protocolNames[target.protocol]}</p></div>
        <button type="button" aria-label={`Remove approval for ${target.label}`} disabled={busy} onClick={() => setRemoval(target)} className="inline-flex h-8 items-center rounded-lg px-2.5 text-[13px] font-medium text-[var(--sa-ink-2)] hover:bg-[var(--sa-danger)]/10 hover:text-[var(--sa-danger)] disabled:opacity-40 max-lg:h-11">Remove approval</button>
      </li>)}</ul>}
    <p className="text-xs leading-[1.5] text-[var(--sa-ink-3)]">Protocols: {BRIDGE_TARGET_PROTOCOLS.map(value => protocolNames[value]).join(", ")}.</p>
    <ConfirmDialog open={removal !== null} onOpenChange={open => { if (!open && !busy) setRemoval(null); }} title={`Remove approval for ${removal?.label ?? "this destination"}?`}
      description="Bridge commands to this destination will be blocked and its device connection will be stopped, including repeating lighting output. Confirm that the equipment is no longer needed before removing its approval."
      confirmLabel="Remove approval" loading={busy} onConfirm={() => { void change("remove"); }} />
  </section>;
}
