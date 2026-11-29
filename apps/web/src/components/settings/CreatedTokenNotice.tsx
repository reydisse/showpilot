import { plainFailure } from "@showpilot/shared/ui-feedback";
import { useState } from "react";

/** The creation response stays in component memory only until dismissed. */
export function CreatedTokenNotice({
  label,
  token,
  displayUrl,
  onDismiss,
}: {
  label: string;
  token: string;
  displayUrl?: string;
  onDismiss: () => void;
}) {
  const [copied, setCopied] = useState<"token" | "link" | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function copy(kind: "token" | "link") {
    const value = kind === "link" ? displayUrl : token;
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      setError(null);
    } catch {
      setError(
        `Copy failed. Select and copy the ${kind === "link" ? "display link" : "token"} before dismissing it.`,
      );
    }
  }
  return (
    <section
      aria-label="New access token"
      className="schedule-a min-w-0 space-y-3 rounded-xl border border-[var(--sa-border-strong)] bg-board-bg/40 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-board-text">
          Copy the token for {label} now
        </p>
        <span className="inline-flex h-6 items-center rounded-full border border-[var(--sa-warn)]/40 px-2 text-xs font-medium text-[var(--sa-warn)]">Shown once</span>
      </div>
      <p className="text-[13px] text-[var(--sa-ink-2)]">
        This is the only time it will be shown. Save it in your device before
        dismissing it or leaving this page.
      </p>
      <textarea
        aria-label="New token"
        readOnly
        value={token}
        className="min-h-16 w-full min-w-0 rounded-lg border border-[var(--sa-border-strong)] bg-board-bg p-3 font-mono text-[13px] text-board-text outline-none"
      />
      {displayUrl && (
        <div className="space-y-3">
          <p className="text-[13px] text-board-text">
            Open this link on the display computer. Check that it shows the
            expected output before sharing it.
          </p>
          <textarea
            aria-label="New display link"
            readOnly
            value={displayUrl}
            className="min-h-16 w-full min-w-0 rounded-lg border border-[var(--sa-border-strong)] bg-board-bg p-3 font-mono text-[13px] text-board-text outline-none focus-visible:ring-2 focus-visible:ring-fire-500"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                void copy("link");
              }}
              className="inline-flex h-8 items-center rounded-lg border border-[var(--sa-border-strong)] bg-[var(--sa-surface-2)] px-3 text-[13px] font-medium text-board-text hover:bg-[var(--sa-surface-3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fire-500 max-lg:h-11"
            >
              {copied === "link" ? "Display link copied" : "Copy display link"}
            </button>
            <a
              href={displayUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center rounded-lg px-3 text-[13px] font-medium text-board-text underline decoration-[var(--sa-border-strong)] underline-offset-[3px] max-lg:h-11"
            >
              Open display to check
            </a>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-[var(--sa-danger)]">
          {plainFailure(error)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            void copy("token");
          }}
          className="inline-flex h-8 items-center rounded-lg border border-[var(--sa-border-strong)] bg-[var(--sa-surface-2)] px-3 text-[13px] font-medium text-board-text hover:bg-[var(--sa-surface-3)] max-lg:h-11"
        >
          {copied === "token" ? "Copied" : "Copy new token"}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="inline-flex h-8 items-center rounded-lg border border-[var(--sa-border-strong)] bg-[var(--sa-surface-2)] px-3 text-[13px] font-medium text-board-text hover:bg-[var(--sa-surface-3)] max-lg:h-11"
        >
          Dismiss token
        </button>
      </div>
    </section>
  );
}
