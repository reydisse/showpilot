import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, CircleAlert, Copy, Lock, Monitor, Tv, X } from "lucide-react";
import { DropdownMenuItem, DropdownMenuLabel } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { defaultLook, looksFor, type DisplayLook, type DisplayLooksDoc } from "@/lib/display-looks";

// Rundown ▸ ⋯: "Copy operator link" and "Copy stage link" (replacing "Copy
// 8-hour display link"). The operator link is a member pass; the stage link is
// the same kind of pass plus view=stage, which only ever lowers the mode.

export type DisplayLinkMode = "operator" | "stage";
type Notice =
  | { kind: "copied"; mode: DisplayLinkMode; expiresAt: number; lookLabel: string }
  | { kind: "create-failed"; mode: DisplayLinkMode }
  | { kind: "copy-failed"; mode: DisplayLinkMode; url: string };

const COPY: Record<DisplayLinkMode, { title: string; help: string; audience: string }> = {
  operator: {
    title: "Copy operator link",
    help: "For the people running the show. Shows Late by and run details.",
    audience: "For the people running the show",
  },
  stage: {
    title: "Copy stage link",
    help: "For stage and confidence screens. Time, item, next and messages only.",
    audience: "For stage and confidence screens",
  },
};

/** The link carries its look (look=), so the screen stays the same if the browser is cleared. */
export function displayLinkUrl(path: string, mode: DisplayLinkMode, origin: string, lookId?: string): string {
  const url = new URL(path, origin);
  if (mode === "stage") url.searchParams.set("view", "stage");
  if (lookId) url.searchParams.set("look", lookId);
  return url.href;
}

interface Picker { mode: DisplayLinkMode; looks: DisplayLook[]; defaultId: string; selected: string }

async function loadLooks(orgSlug: string): Promise<DisplayLooksDoc | null> {
  try {
    const { getDisplaySettingsBySlug } = await import("@/lib/settings");
    return (await getDisplaySettingsBySlug({ data: { orgSlug } })).looks ?? null;
  } catch {
    return null; // Without the list, the link has no look and uses the org default.
  }
}

/** Menu items plus their confirmation toast. Render inside a DropdownMenuContent. */
export function useDisplayLinkMenu(orgSlug: string) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const dismiss = useCallback(() => setNotice(null), []);
  const [picker, setPicker] = useState<Picker | null>(null);
  // Choosing a link opens the look picker, unless there is only the default look for that mode.
  const start = async (mode: DisplayLinkMode) => {
    const doc = await loadLooks(orgSlug);
    const looks = doc ? looksFor(doc, mode) : [];
    if (doc && looks.length > 1) {
      const id = defaultLook(doc, mode).id;
      setPicker({ mode, looks, defaultId: id, selected: id });
      return;
    }
    const fallback = doc ? defaultLook(doc, mode) : null;
    void copy(mode, null, `${fallback?.name ?? (mode === "operator" ? "Operator" : "Stage")} (default)`);
  };
  const copy = async (mode: DisplayLinkMode, lookId: string | null, lookLabel: string) => {
    let url: string;
    let expiresAt: number;
    try {
      const { createDisplayLink } = await import("@/lib/display-access");
      const link = await createDisplayLink({ data: { orgSlug, surface: "timer" } });
      url = displayLinkUrl(link.path, mode, window.location.origin, lookId ?? undefined);
      expiresAt = link.expiresAt;
    } catch {
      setNotice({ kind: "create-failed", mode });
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setNotice({ kind: "copied", mode, expiresAt, lookLabel });
    } catch {
      // The link exists; show it selected instead of throwing it away.
      setNotice({ kind: "copy-failed", mode, url });
    }
  };
  const items = (
    <>
      {(["operator", "stage"] as const).map((mode) => {
        const Icon = mode === "operator" ? Monitor : Tv;
        return (
          <DropdownMenuItem key={mode} onSelect={() => void start(mode)} className="items-start gap-2.5 py-2 max-lg:min-h-11">
            <Icon aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium">{COPY[mode].title}</span>
              <span className="block max-w-[260px] text-xs leading-[1.45] text-[var(--sa-ink-2)]">{COPY[mode].help}</span>
            </span>
            <Copy aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--sa-ink-3)]" />
          </DropdownMenuItem>
        );
      })}
      <DropdownMenuLabel className="flex max-w-[300px] items-start gap-2 text-xs font-normal leading-[1.45] text-[var(--sa-ink-3)]">
        <Lock aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0" />
        Each link works for 8 hours. Anyone who has it can open it.
      </DropdownMenuLabel>
    </>
  );
  const toast = (
    <>
      {notice ? <DisplayLinkToast notice={notice} onDismiss={dismiss} onRetry={(mode) => { setNotice(null); void start(mode); }} /> : null}
      <LookPicker
        picker={picker}
        onChange={(selected) => setPicker((current) => (current ? { ...current, selected } : current))}
        onCancel={() => setPicker(null)}
        onCopy={(current) => {
          setPicker(null);
          const look = current.looks.find((candidate) => candidate.id === current.selected) ?? current.looks[0];
          void copy(current.mode, look.id, look.id === current.defaultId ? `${look.name} (default)` : look.name);
        }}
      />
    </>
  );
  return { items, toast };
}

function LookPicker({ picker, onChange, onCancel, onCopy }: { picker: Picker | null; onChange: (id: string) => void; onCancel: () => void; onCopy: (picker: Picker) => void }) {
  const mode = picker?.mode ?? "operator";
  return (
    <Dialog open={picker !== null} onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent className="schedule-a rounded-[14px] border-[var(--sa-border-strong)] bg-[var(--sa-surface)] text-board-text sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>{COPY[mode].title}</DialogTitle>
          <DialogDescription>{COPY[mode].audience}. The link carries this look, so the screen stays the same if the browser is cleared.</DialogDescription>
        </DialogHeader>
        {picker ? (
          <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); onCopy(picker); }}>
            <label className="grid gap-1.5 text-[13px] font-medium">
              Look
              <select
                className="h-10 w-full rounded-lg border border-[var(--sa-border-strong)] bg-board-bg px-3 text-[13px] text-board-text max-lg:h-11"
                value={picker.selected}
                onChange={(event) => onChange(event.target.value)}
              >
                {picker.looks.map((look) => (
                  <option key={look.id} value={look.id}>{look.name}{look.builtIn ? " (built in)" : ""}{look.id === picker.defaultId ? " · Default" : ""}</option>
                ))}
              </select>
            </label>
            <p className="text-xs text-[var(--sa-ink-2)]">A link without a look, and every older link, uses the org default.</p>
            <DialogFooter>
              <button type="button" onClick={onCancel} className="inline-flex h-8 items-center rounded-lg border border-[var(--sa-border-strong)] bg-[var(--sa-surface-2)] px-3 text-[13px] font-medium max-lg:h-11">Cancel</button>
              <button type="submit" className="inline-flex h-8 items-center rounded-lg bg-fire-500 px-3 text-[13px] font-semibold text-[#1a1300] hover:bg-fire-400 max-lg:h-11">Copy link</button>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function DisplayLinkToast({ notice, onDismiss, onRetry }: { notice: Notice; onDismiss: () => void; onRetry: (mode: DisplayLinkMode) => void }) {
  const [paused, setPaused] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  // A confirmation lasts 5 s (paused while hovered or focused); failures stay until dismissed.
  useEffect(() => {
    if (notice.kind !== "copied" || paused) return;
    const timer = setTimeout(onDismiss, 5_000);
    return () => clearTimeout(timer);
  }, [notice, paused, onDismiss]);
  useEffect(() => { if (notice.kind === "copy-failed") field.current?.select(); }, [notice]);
  if (typeof document === "undefined") return null;
  const failed = notice.kind !== "copied";
  const name = notice.mode === "operator" ? "operator" : "stage";
  return createPortal(
    <div
      role={failed ? "alert" : "status"}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={`schedule-a fixed bottom-6 left-1/2 z-[100] flex w-[min(560px,calc(100vw-32px))] -translate-x-1/2 items-start gap-3 rounded-xl border bg-[var(--sa-surface)] px-4 py-3 text-board-text shadow-[0_12px_40px_rgba(0,0,0,0.45)] ${failed ? "border-[var(--sa-danger)]/50" : "border-[var(--sa-border-strong)]"}`}
    >
      {failed
        ? <CircleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sa-danger)]" />
        : <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sa-ok)]" />}
      <div className="min-w-0 flex-1">
        {notice.kind === "copied" ? (
          <>
            <p className="text-[13px] font-semibold">{name === "operator" ? "Operator" : "Stage"} link copied</p>
            <p className="text-xs text-[var(--sa-ink-2)]">
              {notice.lookLabel} · works until{" "}
              <time dateTime={new Date(notice.expiresAt).toISOString()}>{new Date(notice.expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time>
            </p>
          </>
        ) : notice.kind === "create-failed" ? (
          <>
            <p className="text-[13px] font-semibold">Couldn't create the {name} link</p>
            <p className="text-xs text-[var(--sa-ink-2)]">Check your connection and try again.</p>
          </>
        ) : (
          <>
            <p className="text-[13px] font-semibold">Couldn't copy automatically</p>
            <p className="text-xs text-[var(--sa-ink-2)]">The link is ready. Select it and copy.</p>
            <input
              ref={field}
              readOnly
              value={notice.url}
              aria-label={`${name === "operator" ? "Operator" : "Stage"} link`}
              onFocus={(event) => event.currentTarget.select()}
              className="mt-2 h-9 w-full rounded-md border border-[var(--sa-border-strong)] bg-board-bg px-2.5 font-mono text-xs text-board-text outline-none focus-visible:ring-2 focus-visible:ring-fire-500 max-lg:h-11"
            />
          </>
        )}
      </div>
      {notice.kind === "create-failed" ? (
        <button type="button" onClick={() => onRetry(notice.mode)} className="inline-flex h-8 shrink-0 items-center rounded-md border border-[var(--sa-border-strong)] bg-[var(--sa-surface-2)] px-2.5 text-xs font-medium hover:bg-[var(--sa-surface-3)] max-lg:h-11">
          Try again
        </button>
      ) : null}
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--sa-ink-3)] hover:bg-[var(--sa-surface-2)] hover:text-board-text max-lg:h-11 max-lg:w-11">
        <X aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
    </div>,
    document.body,
  );
}
