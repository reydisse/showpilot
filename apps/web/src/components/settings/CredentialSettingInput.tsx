import { plainFailure } from "@showpilot/shared/ui-feedback";
import { QuietActivity } from "@/components/ui/QuietActivity";
import { useId, useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { CredentialChange } from "@/lib/credential-fields";

export function CredentialSettingInput({ label, configured, placeholder, save }: {
  label: string;
  configured: boolean;
  placeholder?: string;
  save: (change: CredentialChange) => Promise<void>;
}) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  async function submit(change: CredentialChange) {
    if (busy) return;
    setBusy(true); setError(null);
    try { await save(change); setDraft(""); setConfirmClear(false); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The credential could not be saved."); }
    finally { setBusy(false); }
  }
  return <div role="group" aria-label={`${label} credential`} className="flex min-w-0 flex-col gap-1.5">
    <div className="flex flex-wrap gap-2">
      <input aria-label={label} aria-describedby={`${id}-status`} type="password" autoComplete="new-password" spellCheck={false}
        value={draft} onChange={event => setDraft(event.target.value)} disabled={busy}
        placeholder={configured ? "•••••••••••• (saved)" : placeholder}
        className="h-10 min-w-0 flex-1 basis-[12rem] rounded-lg border border-[var(--sa-border-strong)] bg-board-bg px-3 font-mono text-[13px] text-board-text outline-none placeholder:text-[var(--sa-ink-3)] focus:border-board-text/60 max-lg:h-11" />
      <button type="button" disabled={busy || !draft} onClick={() => { void submit({ action: "replace", value: draft }); }}
        className="inline-flex h-10 items-center rounded-lg border border-[var(--sa-border-strong)] bg-[var(--sa-surface-2)] px-3 text-[13px] font-medium text-board-text hover:bg-[var(--sa-surface-3)] disabled:opacity-40 max-lg:h-11" aria-label={busy ? "Saving…" : configured ? "Save replacement" : "Save credential"}>{busy ? <QuietActivity label="Saving…" /> : configured ? "Replace" : "Save credential"}</button>
      {configured && <button type="button" disabled={busy} onClick={() => setConfirmClear(true)}
        className="inline-flex h-10 items-center rounded-lg px-3 text-[13px] font-medium text-[var(--sa-ink-2)] hover:bg-[var(--sa-danger)]/10 hover:text-[var(--sa-danger)] disabled:opacity-40 max-lg:h-11">Clear credential</button>}
    </div>
    <p id={`${id}-status`} className="text-xs leading-[1.5] text-[var(--sa-ink-3)]">{configured ? "Credential saved. Leave this blank to keep it." : "No credential saved."}</p>
    {error && <p role="alert" className="text-[13px] text-[var(--sa-danger)]">{plainFailure(error)}</p>}
    <ConfirmDialog open={confirmClear} onOpenChange={open => { if (!busy) setConfirmClear(open); }}
      title={`Clear ${label}?`} description="This connection may stop working until a new credential is saved."
      confirmLabel="Clear credential" loading={busy} onConfirm={() => { void submit({ action: "clear" }); }} />
  </div>;
}
