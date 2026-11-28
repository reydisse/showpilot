import { plainFailure } from "@showpilot/shared/ui-feedback";
import { QuietActivity } from "@/components/ui/QuietActivity";
import { useOperatorRead } from "@/hooks/useOperatorRead";
import { ReadFailureNotice } from "@/components/layout/ReadFailureNotice";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Panel, SettingsHeader, inputA, primaryA } from "./settings-a";
import { CreatedTokenNotice } from "./CreatedTokenNotice";
import { useState, useEffect, useCallback } from "react";
import { KeyRound, Copy, Check, ChevronRight } from "lucide-react";
import {
  createCompanionToken,
  listCompanionTokens,
  revokeCompanionToken,
} from "@/lib/companion";

// ─────────────────────────────────────────────────────────────
// Companion / Stream Deck setup page.
//
// Generates org-scoped `cmp_` control tokens and prints ready-to-paste
// Bitfocus Companion "Generic HTTP" button recipes for every control action.
// This is what makes the integration usable without external docs.
// ─────────────────────────────────────────────────────────────

type CompanionTokenRow = {
  id: string;
  label: string;
  expiresAt: string | Date | null;
  createdAt: string | Date;
};

interface ActionRecipe {
  n: number;
  label: string;
  method: "POST" | "GET";
  path: string;
  body?: string;
}

const ACTION_GROUPS: { group: string; actions: ActionRecipe[] }[] = [
  {
    group: "Transport (1–6)",
    actions: [
      { n: 1, label: "Start / resume timer", method: "POST", path: "/api/v1/companion/timer/start", body: "{}" },
      { n: 2, label: "Stop timer", method: "POST", path: "/api/v1/companion/timer/stop", body: "{}" },
      { n: 3, label: "Next item", method: "POST", path: "/api/v1/companion/rundown/next", body: "{}" },
      { n: 4, label: "Previous item", method: "POST", path: "/api/v1/companion/rundown/previous", body: "{}" },
      { n: 5, label: "Add 1 min", method: "POST", path: "/api/v1/companion/timer/add", body: '{"seconds":60}' },
      { n: 6, label: "Subtract 1 min", method: "POST", path: "/api/v1/companion/timer/subtract", body: '{"seconds":60}' },
    ],
  },
  {
    group: "ProPresenter lyrics (7–8)",
    actions: [
      { n: 7, label: "Lyrics on", method: "POST", path: "/api/v1/companion/propresenter/lyrics", body: '{"enabled":true}' },
      { n: 8, label: "Lyrics off", method: "POST", path: "/api/v1/companion/propresenter/lyrics", body: '{"enabled":false}' },
    ],
  },
  {
    group: "Kiosk (9)",
    actions: [
      { n: 9, label: "Blank / restore displays", method: "POST", path: "/api/v1/companion/kiosk/blank", body: '{"blanked":true}' },
    ],
  },
  {
    group: "Stream (10)",
    actions: [
      { n: 10, label: "Go live (connect destinations)", method: "POST", path: "/api/v1/companion/stream/go-live", body: "{}" },
      { n: 10, label: "Disconnect all destinations", method: "POST", path: "/api/v1/companion/stream/stop", body: "{}" },
    ],
  },
  {
    group: "Lower thirds (11)",
    actions: [
      {
        n: 11,
        label: "Trigger lower third",
        method: "POST",
        path: "/api/v1/companion/lower-third/trigger",
        body: '{"payload":{"id":"lt1","type":"freetext","line1":"Pastor John","line2":"Senior Pastor","style":"default"}}',
      },
      { n: 11, label: "Clear lower third", method: "POST", path: "/api/v1/companion/lower-third/clear", body: "{}" },
    ],
  },
  {
    group: "Feedback (button state)",
    actions: [
      { n: 0, label: "Read live state (for button feedback)", method: "GET", path: "/api/v1/companion/state" },
    ],
  },
];

export function CompanionSection(props: { orgId: string; slug: string }) {
  return <CompanionSettings key={props.orgId} {...props} />;
}
function CompanionSettings({ orgId, slug }: { orgId: string; slug: string }) {
  const [label, setLabel] = useState("");
  const [expiresInDays, setExpiresInDays] = useState<number | null>(90);
  const [busy, setBusy] = useState(false);
  const [issuedToken, setIssuedToken] = useState<{ id: string; label: string; token: string } | null>(null);
  const [removal, setRemoval] = useState<CompanionTokenRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedRecipe, setCopiedRecipe] = useState<string | null>(null);
  const [activeTokenId, setActiveTokenId] = useState<string | null>(null);

  const [baseUrl, setBaseUrl] = useState<string | null>(null);
  useEffect(() => { setBaseUrl(window.location.origin); }, []);

  const readTokens = useCallback((signal: AbortSignal) => listCompanionTokens({ data: { orgId }, signal }), [orgId]);
  const tokenRead = useOperatorRead<CompanionTokenRow[] | null>({
    key: orgId, initialValue: null, read: readTokens,
    errorMessage: "Companion tokens could not be loaded.",
  });
  const tokens = tokenRead.value ?? [];
  const loading = tokenRead.value === null && !tokenRead.error;
  const selectedTokenId = activeTokenId ?? tokens[0]?.id ?? null;

  const generate = async () => {
    if (!label.trim() || busy || issuedToken) return;
    setBusy(true); setError(null);
    try {
      const created = await createCompanionToken({
        data: { orgId, label: label.trim(), expiresInDays },
      });
      setLabel("");
      setIssuedToken(created);
      setActiveTokenId(created.id);
      tokenRead.invalidate();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not create token."); }
    finally { setBusy(false); }
  };

  const revoke = async () => {
    if (!removal || busy) return;
    setBusy(true); setError(null);
    try {
      await revokeCompanionToken({ data: { tokenId: removal.id } });
      if (issuedToken?.id === removal.id) setIssuedToken(null);
      tokenRead.invalidate();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not revoke token."); }
    finally { setBusy(false); setRemoval(null); }
  };

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRecipe(key);
      setTimeout(() => setCopiedRecipe(current => current === key ? null : current), 1500);
    } catch { setError("Could not copy the recipe. Select and copy its text instead."); }
  };
  const activeToken = tokens.find(token => token.id === selectedTokenId);
  const tokenForExamples = issuedToken?.id === selectedTokenId ? issuedToken.token : "<your-token>";

  return (
    <div>
      <SettingsHeader title="Companion / Stream Deck" description="Drive ShowPilot from a Stream Deck with Bitfocus Companion's Generic HTTP module. No custom module needed." />
      <ConfirmDialog open={removal !== null} onOpenChange={open => { if (!open && !busy) setRemoval(null); }} title={`Revoke ${removal?.label ?? "this token"}?`} description="Devices using this token will lose access. Generate a replacement before revoking a token still in use." confirmLabel="Revoke token" loading={busy} onConfirm={() => { void revoke(); }} />
      <div className="flex flex-col gap-5">
        <Panel title="Connection">
          <p className="mb-1.5 text-[13px] font-medium text-board-text">Base URL</p>
          <div className="flex min-w-0 items-center gap-2 rounded-lg border border-[var(--sa-border-strong)] bg-board-bg py-1.5 pl-3 pr-1.5">
            <code className="min-w-0 flex-1 break-all font-mono text-[13px] text-board-text">{baseUrl ?? <QuietActivity label="Preparing connection URL…" />}</code>
            <button type="button" disabled={baseUrl === null} onClick={() => { if (baseUrl) void copy(baseUrl, "base-url"); }} className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] text-[var(--sa-ink-2)] hover:text-board-text disabled:opacity-40 max-lg:h-11">
              {copiedRecipe === "base-url" ? <Check className="h-3.5 w-3.5 text-[var(--sa-ok)]" /> : <Copy className="h-3.5 w-3.5" />}Copy
            </button>
          </div>
          <p className="mt-2.5 text-xs leading-[1.5] text-[var(--sa-ink-2)]">
            Every request authenticates with <code className="font-mono">Authorization: Bearer &lt;cmp_token&gt;</code>. The org (<span className="font-mono">{slug}</span>) is resolved from the token, so no org id goes in the URL.
          </p>
        </Panel>

        <Panel title="Tokens" description="Shown once. Revoke any time.">
          <div className="flex flex-col gap-3">
            {error && <p role="alert" className="text-[13px] text-[var(--sa-danger)]">{plainFailure(error)}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <input value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && generate()}
                aria-label="Token label" placeholder="Token label (e.g. Booth Stream Deck)" className={`${inputA} flex-1 basis-[14rem]`} />
              <label className="sr-only" htmlFor="companion-expiry">Token expiry</label>
              <select id="companion-expiry" aria-label="Token expiry" value={expiresInDays ?? "never"} disabled={busy || issuedToken !== null}
                onChange={(event) => setExpiresInDays(event.target.value === "never" ? null : Number(event.target.value))}
                className={`${inputA.replace("w-full ", "")} w-[140px]`}>
                <option value="30">30 days</option>
                <option value="90">90 days</option>
                <option value="365">365 days</option>
                <option value="never">Never expires</option>
              </select>
              <button onClick={generate} disabled={busy || !label.trim() || issuedToken !== null} className={`${primaryA} h-10`}>
                <KeyRound className="h-3.5 w-3.5" /> Generate token
              </button>
            </div>
            {expiresInDays === null && <p role="alert" className="text-[13px] text-[var(--sa-warn)]">This link never expires. Anyone who has it can use this companion link until you revoke the link.</p>}
            {issuedToken && <CreatedTokenNotice key={issuedToken.id} label={issuedToken.label} token={issuedToken.token} onDismiss={() => setIssuedToken(null)} />}
            <ReadFailureNotice error={tokenRead.error} refreshing={tokenRead.refreshing} retry={tokenRead.retry} label="Retry Companion tokens" />
            {loading ? (
              <QuietActivity label="Loading…" />
            ) : tokenRead.value === null ? null : tokens.length === 0 ? (
              <p className="py-3 text-center text-[13px] text-[var(--sa-ink-2)]">No tokens yet — generate one above for your Stream Deck.</p>
            ) : (
              <ul className="flex flex-col border-t border-[var(--sa-border)]">
                {tokens.map((row) => {
                  const isActive = row.id === selectedTokenId;
                  return (
                    <li key={row.id} className="flex items-center gap-3 border-b border-[var(--sa-border)] py-3">
                      <button onClick={() => setActiveTokenId(row.id)} title="Use this token in the examples below" aria-pressed={isActive}
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg max-lg:h-11 max-lg:w-11 ${isActive ? "text-fire-400" : "text-[var(--sa-ink-3)] hover:text-board-text"}`}>
                        <KeyRound className="h-4 w-4" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-board-text">{row.label}</p>
                        <p className="text-xs text-[var(--sa-ink-3)]">Token saved. Its value cannot be shown again.</p>
                      </div>
                      <button onClick={() => setRemoval(row)} disabled={busy} title="Revoke token" aria-label={`Revoke ${row.label}`}
                        className="inline-flex h-8 items-center rounded-lg px-2.5 text-[13px] font-medium text-[var(--sa-ink-2)] hover:bg-[var(--sa-danger)]/10 hover:text-[var(--sa-danger)] disabled:opacity-40 max-lg:h-11">Revoke</button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Panel>

        <Panel title="Button recipes" description={<>In Companion: add a button, choose Generic HTTP, then paste the method, URL, header and body.{activeToken ? <> Using <span className="font-mono text-board-text">{activeToken.label}</span>{issuedToken?.id !== activeToken.id ? " (paste your saved token into the recipe)" : ""}.</> : null}</>}>
          <div className="flex flex-col border-t border-[var(--sa-border)]">
            {ACTION_GROUPS.map((g, groupIndex) => {
              const numbers = g.actions.map((a) => a.n).filter((n) => n > 0);
              const range = numbers.length ? (numbers.length > 1 ? `${Math.min(...numbers)}–${Math.max(...numbers)}` : String(numbers[0])) : g.actions[0]?.method ?? "";
              return (
                <details key={g.group} open={groupIndex === 0} className="group border-b border-[var(--sa-border)]">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 text-[13px] font-medium text-board-text">
                    <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 text-[var(--sa-ink-3)] transition-transform group-open:rotate-90" />{g.group.replace(/\s*\([^)]*\)\s*$/, "")}<span className="ml-auto text-xs tabular-nums text-[var(--sa-ink-3)]">{range}</span>
                  </summary>
                  <ul className="mb-2">
                    {g.actions.map((a, i) => {
                      const url = `${baseUrl ?? ""}${a.path}`;
                      const recipeKey = `${g.group}-${i}`;
                      const curl = [
                        `curl -X ${a.method} '${url}'`,
                        `  -H 'Authorization: Bearer ${tokenForExamples}'`,
                        ...(a.body ? [`  -H 'Content-Type: application/json'`, `  -d '${a.body}'`] : []),
                      ].join(" \\\n");
                      return (
                        <li key={recipeKey} className="flex items-center gap-3 border-t border-[var(--sa-border)] py-3 pl-1">
                          <span className="w-5 shrink-0 text-center text-xs tabular-nums text-[var(--sa-ink-3)]">{a.n > 0 ? a.n : "·"}</span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-semibold text-board-text">{a.label}</p>
                            <code className="block break-all font-mono text-xs text-[var(--sa-ink-2)]">{a.path}{a.body && a.body !== "{}" ? <span className="text-[var(--sa-ink-3)]"> · {a.body}</span> : null}</code>
                          </div>
                          <span className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${a.method === "GET" ? "bg-[var(--sa-surface-3)] text-[var(--sa-ink-2)]" : "bg-[var(--sa-ok)]/10 text-[var(--sa-ok)]"}`}>{a.method}</span>
                          <button disabled={baseUrl === null} onClick={() => { if (baseUrl) void copy(curl, recipeKey); }} title="Copy as curl" aria-label={`Copy ${a.label} as curl`}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--sa-ink-3)] hover:bg-[var(--sa-surface-2)] hover:text-board-text disabled:opacity-40 max-lg:h-11 max-lg:w-11">
                            {copiedRecipe === recipeKey ? <Check className="h-3.5 w-3.5 text-[var(--sa-ok)]" /> : <Copy className="h-3.5 w-3.5" />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-[var(--sa-ink-3)]">Lower thirds require Cloud Graphics enabled for this org.</p>
        </Panel>
      </div>
    </div>
  );
}
