import type React from "react";
import { Check, Loader2 } from "lucide-react";

/**
 * Settings — A (Doop canvas aneicgaHqk, "Settings" frames): page header,
 * panels, fields, rows, toggles and tabs. Colours come from `.schedule-a`.
 */

export const inputA =
  "h-10 w-full min-w-0 rounded-lg border border-[var(--sa-border-strong)] bg-board-bg px-3 text-[13px] text-board-text outline-none transition-colors placeholder:text-[var(--sa-ink-3)] focus:border-board-text/60 disabled:opacity-60 max-lg:h-11";
export const readOnlyA =
  "flex min-h-10 w-full min-w-0 items-center rounded-lg border border-[var(--sa-border)] bg-[var(--sa-surface-2)] px-3 text-[13px] text-[var(--sa-ink-2)] max-lg:min-h-11";
export const buttonA =
  "inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--sa-border-strong)] bg-[var(--sa-surface-2)] px-3 text-[13px] font-medium text-board-text hover:bg-[var(--sa-surface-3)] disabled:opacity-40 max-lg:h-11";
export const primaryA =
  "inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-fire-500 px-3 text-[13px] font-semibold text-[#1a1300] hover:bg-fire-400 disabled:opacity-40 max-lg:h-11";
export const dangerA =
  "inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--sa-danger)]/30 bg-[var(--sa-danger)]/10 px-3 text-[13px] font-semibold text-[var(--sa-danger)] hover:bg-[var(--sa-danger)]/15 disabled:opacity-40 max-lg:h-11";
export const quietA =
  "inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[13px] font-medium text-[var(--sa-ink-2)] hover:bg-[var(--sa-surface-2)] hover:text-board-text disabled:opacity-40 max-lg:h-11";
export const linkA =
  "inline-flex min-h-8 items-center gap-1 text-[13px] font-medium text-board-text underline decoration-[var(--sa-border-strong)] underline-offset-[3px] hover:decoration-board-text max-lg:min-h-11";
export const eyebrowA = "text-xs font-medium uppercase tracking-[0.08em] text-[var(--sa-ink-3)]";

/** Page title, one-line description, and a save status or primary action on the right. */
export function SettingsHeader({ title, description, status, action }: {
  title: string;
  description?: React.ReactNode;
  status?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <header className="mb-7 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-board-text">{title}</h1>
        {description ? <p className="mt-1.5 max-w-[60ch] text-[13px] leading-[1.55] text-[var(--sa-ink-2)]">{description}</p> : null}
      </div>
      {status || action ? <div className="flex shrink-0 items-center gap-3 pt-1">{status}{action}</div> : null}
    </header>
  );
}

/** Quiet "Saved automatically" / "Saving…" status for autosaved pages. */
export function AutosaveStatus({ saving, label = "Saved automatically" }: { saving: boolean; label?: string }) {
  return saving
    ? <span role="status" className="inline-flex items-center gap-1.5 text-xs text-[var(--sa-ink-2)]"><Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />Saving…</span>
    : <span className="inline-flex items-center gap-1.5 text-xs text-[var(--sa-ink-2)]"><Check aria-hidden="true" className="h-3.5 w-3.5 text-[var(--sa-ok)]" />{label}</span>;
}

/** A rounded panel with a bold title, an optional description and a badge. */
export function Panel({ title, description, badge, action, children, className = "", tone, label }: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  badge?: React.ReactNode;
  action?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  tone?: "danger";
  label?: string;
}) {
  return (
    <section aria-label={label ?? (typeof title === "string" ? title : undefined)} className={`min-w-0 rounded-xl border bg-[var(--sa-surface)] px-5 py-5 ${tone === "danger" ? "border-[var(--sa-danger)]/35" : "border-[var(--sa-border)]"} ${className}`}>
      {title || badge || action ? (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            {title ? <h2 className={`text-[15px] font-semibold ${tone === "danger" ? "text-[var(--sa-danger)]" : "text-board-text"}`}>{title}</h2> : null}
            {description ? <p className="mt-1 max-w-[64ch] text-[13px] leading-[1.55] text-[var(--sa-ink-2)]">{description}</p> : null}
          </div>
          {badge || action ? <div className="flex shrink-0 items-center gap-2">{badge}{action}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Label above a control, with an optional hint below it. */
export function Field({ label, hint, htmlFor, children, className = "" }: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-board-text">{label}</label>
      {children}
      {hint ? <p className="text-xs leading-[1.5] text-[var(--sa-ink-3)]">{hint}</p> : null}
    </div>
  );
}

/** A setting line: title and description on the left, control on the right. Rows divide themselves. */
export function SettingRow({ title, description, control, children, warning }: {
  title: React.ReactNode;
  description?: React.ReactNode;
  control?: React.ReactNode;
  children?: React.ReactNode;
  warning?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 border-t border-[var(--sa-border)] py-3.5 first:border-t-0 first:pt-1 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-[16rem]">
          <p className="text-[13px] font-semibold text-board-text">{title}</p>
          {description ? <div className="mt-0.5 text-xs leading-[1.5] text-[var(--sa-ink-2)]">{description}</div> : null}
          {warning}
        </div>
        {control ? <div className="flex shrink-0 items-center gap-2">{control}</div> : null}
      </div>
      {children}
    </div>
  );
}

/** A compact switch. `tone="warn"` for switches that hand control to something else. */
export function ToggleA({ checked, onChange, label, disabled, tone = "ok" }: {
  checked: boolean;
  onChange(next: boolean): void;
  label: string;
  disabled?: boolean;
  tone?: "ok" | "warn";
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group relative inline-flex h-8 w-11 shrink-0 items-center justify-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-fire-500 disabled:opacity-40 max-lg:h-11"
    >
      <span aria-hidden="true" className={`h-5 w-9 rounded-full transition-colors ${checked ? (tone === "warn" ? "bg-[var(--sa-warn)]" : "bg-[var(--sa-ok)]") : "bg-[var(--sa-surface-3)] shadow-[inset_0_0_0_1px_var(--sa-border-strong)]"}`} />
      <span aria-hidden="true" className={`absolute left-[5px] top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-white shadow-sm transition-transform ${checked ? "translate-x-4" : ""}`} />
    </button>
  );
}

/** Underlined tabs used inside a settings page (Members / Invitations / Teams). */
export function TabsA<T extends string>({ tabs, value, onChange, label }: {
  tabs: { id: T; label: React.ReactNode }[];
  value: T;
  onChange(next: T): void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="mb-6 flex gap-1 overflow-x-auto border-b border-[var(--sa-border)]">
      {tabs.map((tab) => (
        <button key={tab.id} type="button" role="tab" aria-selected={tab.id === value} onClick={() => onChange(tab.id)}
          className={`-mb-px inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-[13px] max-lg:min-h-11 ${tab.id === value ? "border-board-text font-semibold text-board-text" : "border-transparent text-[var(--sa-ink-2)] hover:text-board-text"}`}>
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/** Small bordered status chip. */
export function ChipA({ tone = "muted", children }: { tone?: "ok" | "warn" | "danger" | "muted"; children: React.ReactNode }) {
  const cls = tone === "ok" ? "border-[var(--sa-ok)]/40 text-[var(--sa-ok)]" : tone === "warn" ? "border-[var(--sa-warn)]/40 text-[var(--sa-warn)]" : tone === "danger" ? "border-[var(--sa-danger)]/40 text-[var(--sa-danger)]" : "border-[var(--sa-border-strong)] text-[var(--sa-ink-2)]";
  return <span className={`inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full border px-2 text-xs font-medium ${cls}`}>{children}</span>;
}
