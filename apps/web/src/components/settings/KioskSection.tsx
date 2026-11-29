import { plainFailure } from "@showpilot/shared/ui-feedback";
import { QuietActivity } from "@/components/ui/QuietActivity";
import { useOperatorRead } from "@/hooks/useOperatorRead";
import { ReadFailureNotice } from "@/components/layout/ReadFailureNotice";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CreatedTokenNotice } from "./CreatedTokenNotice";
import { useState, useCallback } from "react";
import { ChevronRight, KeyRound } from "lucide-react";
import { Panel, SettingRow, SettingsHeader, buttonA, inputA, linkA } from "./settings-a";
import {
  createKioskToken,
  listKioskTokens,
  revokeKioskToken,
} from "@/lib/kiosk";
import { KioskDutyRoster } from "./KioskDutyRoster";
import { KioskDisplayControl } from "./KioskDisplayControl";


// ─── Section entry point (rendered inside the Settings page) ──

export function KioskSection({
  orgId,
  slug,
  members: rawMembers,
  userId,
}: {
  orgId: string;
  slug: string;
  userId: string;
  members: Array<{ user: { id: string; name: string; image: string | null } }>;
}) {
  void rawMembers;
  const [rosterOpen, setRosterOpen] = useState(false);
  return (
    <div>
      <SettingsHeader title="Kiosk Displays" description="Lobby and booth screens that show your org chart and on-duty roster." />
      <div className="flex flex-col gap-5">
        <KioskDisplayControl key={`${orgId}:${userId}`} orgId={orgId} userId={userId} />
        <Panel title="What kiosks show">
          <SettingRow title="Org chart" description="Teams and leads, managed in Team & Roles."
            control={<a href={`/${slug}/settings?section=team`} className={linkA}>Edit in Team &amp; Roles <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" /></a>} />
          <SettingRow title="On-duty roster" description="Weekly roster roles and who is on duty."
            control={<button type="button" aria-expanded={rosterOpen} onClick={() => setRosterOpen((open) => !open)} className={linkA}>{rosterOpen ? "Hide roster" : "Open roster"} <ChevronRight aria-hidden="true" className={`h-3.5 w-3.5 transition-transform ${rosterOpen ? "rotate-90" : ""}`} /></button>} />
        </Panel>
        {rosterOpen ? <KioskDutyRoster key={`${orgId}:${userId}`} orgId={orgId} userId={userId} /> : null}
        <Panel title="Access tokens" description="One token per screen. Shown once, revoke any time.">
          <AccessTokensTab key={orgId} orgId={orgId} slug={slug} />
        </Panel>
      </div>
    </div>
  );
}

type KioskTokenRow = {
  id: string;
  label: string;
  expiresAt: string | Date | null;
  createdAt: string | Date;
  view: string;
};

function AccessTokensTab({ orgId, slug }: { orgId: string; slug: string }) {
  const [label, setLabel] = useState("");
  const [expiresInDays, setExpiresInDays] = useState<number | null>(90);
  const [purpose, setPurpose] = useState<"board" | "timer" | "overlay">(
    "board",
  );
  const [busy, setBusy] = useState(false);
  const [issuedToken, setIssuedToken] = useState<{
    id: string;
    label: string;
    token: string;
    displayUrl?: string;
  } | null>(null);
  const [removal, setRemoval] = useState<KioskTokenRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  const readTokens = useCallback(
    (signal: AbortSignal) => listKioskTokens({ data: { orgId }, signal }),
    [orgId],
  );
  const tokenRead = useOperatorRead<KioskTokenRow[] | null>({
    key: orgId,
    initialValue: null,
    read: readTokens,
    errorMessage:
      "Display links could not be loaded.",
  });
  const tokens = tokenRead.value ?? [];
  const loading = tokenRead.value === null && !tokenRead.error;

  const generate = async () => {
    if (!label.trim() || busy || issuedToken) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createKioskToken({
        data: {
          orgId,
          label: label.trim(),
          view: purpose,
          expiresInDays,
        },
      });
      setLabel("");
      const displayUrl =
        created.view === "timer" || created.view === "overlay"
          ? new URL(
              `/${created.view}/${encodeURIComponent(slug)}?${new URLSearchParams({ kioskToken: created.token })}`,
              window.location.origin,
            ).href
          : undefined;
      setIssuedToken({ ...created, displayUrl });
      tokenRead.invalidate();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not create token.",
      );
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (!removal || busy) return;
    setBusy(true);
    setError(null);
    try {
      await revokeKioskToken({ data: { tokenId: removal.id } });
      if (issuedToken?.id === removal.id) setIssuedToken(null);
      tokenRead.invalidate();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not revoke token.",
      );
    } finally {
      setBusy(false);
      setRemoval(null);
    }
  };

  const purposeLabel = (view: string) => view === "timer" ? "Stage / confidence display" : view === "overlay" ? "Lower-thirds overlay" : "Lobby app / data API";
  return (
    <div className="flex flex-col gap-4">
      {error && <p role="alert" className="text-[13px] text-[var(--sa-danger)]">{plainFailure(error)}</p>}
      {issuedToken && (
        <CreatedTokenNotice key={issuedToken.id} label={issuedToken.label} token={issuedToken.token} displayUrl={issuedToken.displayUrl} onDismiss={() => setIssuedToken(null)} />
      )}
      <ConfirmDialog
        open={removal !== null}
        onOpenChange={(open) => { if (!open && !busy) setRemoval(null); }}
        title={`Revoke ${removal?.label ?? "this token"}?`}
        description="Devices using this token will lose access. Generate a replacement before revoking a token still in use."
        confirmLabel="Revoke token"
        loading={busy}
        onConfirm={() => { void revoke(); }}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-[13px] font-medium text-board-text">
          Token purpose
          <select value={purpose} disabled={busy || issuedToken !== null}
            onChange={(event) => { const value = event.target.value; if (value === "board" || value === "timer" || value === "overlay") setPurpose(value); }}
            className={inputA}>
            <option value="board">Lobby app / data API</option>
            <option value="timer">Stage / confidence display</option>
            <option value="overlay">Lower-thirds overlay</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] font-medium text-board-text">
          Token expiry
          <select value={expiresInDays ?? "never"} disabled={busy || issuedToken !== null}
            onChange={(event) => setExpiresInDays(event.target.value === "never" ? null : Number(event.target.value))}
            className={inputA}>
            <option value="30">30 days</option>
            <option value="90">90 days</option>
            <option value="365">365 days</option>
            <option value="never">Never expires</option>
          </select>
        </label>
      </div>
      {expiresInDays === null && <p role="alert" className="text-[13px] text-[var(--sa-warn)]">This link never expires. Anyone who has it can open this display until you revoke the link.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <input value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && generate()}
          aria-label="Token label" placeholder="Token label (e.g. Lobby rotator)" className={`${inputA} flex-1 basis-[14rem]`} />
        <button onClick={generate} disabled={busy || !label.trim() || issuedToken !== null} className={`${buttonA} h-10`}>
          <KeyRound className="h-3.5 w-3.5" /> Generate token
        </button>
      </div>
      <p className="text-xs leading-[1.5] text-[var(--sa-ink-3)]">
        Stage tokens open the stage screen: time, item, next item and messages. Overlay tokens include a browser display link. Lobby app tokens connect the lobby display software. Expiry is 30, 90 or 365 days, or never, and is chosen at creation.
      </p>
      <ReadFailureNotice error={tokenRead.error} refreshing={tokenRead.refreshing} retry={tokenRead.retry} label="Retry kiosk tokens" />
      {loading ? (
        <QuietActivity label="Loading…" />
      ) : tokenRead.value === null ? null : tokens.length === 0 ? (
        <p className="py-4 text-center text-[13px] text-[var(--sa-ink-2)]">No tokens yet — generate one above for your kiosk displays.</p>
      ) : (
        <ul className="flex flex-col border-t border-[var(--sa-border)]">
          {tokens.map((row) => (
            <li key={row.id} className="flex items-center gap-3 border-b border-[var(--sa-border)] py-3">
              <KeyRound aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--sa-ink-3)]" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-board-text">{row.label}</p>
                <p className="text-xs text-[var(--sa-ink-2)]">{purposeLabel(row.view)}</p>
                <p className="text-xs text-[var(--sa-ink-3)]">Token saved. Its value cannot be shown again.</p>
              </div>
              <button onClick={() => setRemoval(row)} disabled={busy} title="Revoke token" aria-label={`Revoke ${row.label}`}
                className="inline-flex h-8 items-center rounded-lg px-2.5 text-[13px] font-medium text-[var(--sa-ink-2)] hover:bg-[var(--sa-danger)]/10 hover:text-[var(--sa-danger)] disabled:opacity-40 max-lg:h-11">
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs leading-[1.5] text-[var(--sa-ink-3)]">
        Send as <code className="font-mono">Authorization: Bearer &lt;token&gt;</code> to <code className="font-mono">/api/v1/kiosk/*</code> for <span className="font-mono">{slug}</span>. Copy a new token now — it is shown once.
      </p>
    </div>
  );
}
