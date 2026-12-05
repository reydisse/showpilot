import { useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Lock, MoreHorizontal, Plus, Users, Tv } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ChipA, Panel, SettingsHeader, ToggleA, buttonA, dangerA, inputA, primaryA, quietA } from "@/components/settings/settings-a";
import { LookPreview, type PreviewState } from "@/components/settings/LookPreview";
import {
  BUILTIN_LOOKS, DISPLAY_LOOKS_KEY, FOOTER_BLOCKS, HEADER_RIGHT_BLOCKS, LOCKED_BLOCKS, LOOK_BLOCKS,
  deleteLook, describeLook, duplicateLook, findLook, lookShowsOwners, looksFor, newLookId, normalizeLook, readDisplayLooks, serializeDisplayLooks, upsertLook,
  type DisplayLook, type DisplayLooksDoc, type LookAudience, type LookBlockId, type LookRegion,
} from "@/lib/display-looks";

// Settings › Looks (canvas page "Looks, Screens & Timecode"): what each screen shows.
// Changes stay a draft until applied, because they change live screens.

type SaveLooks = (next: DisplayLooksDoc, expected: string | null) => Promise<{ ok: true; value: string } | { ok: false; conflict: boolean }>;

const AUDIENCE_LABEL: Record<LookAudience, string> = { operator: "Operator", stage: "Stage" };
const REGIONS: { id: LookRegion; label: string; hint: (audience: LookAudience) => string }[] = [
  { id: "header", label: "Header", hint: () => "Order of the right side" },
  { id: "band", label: "Top band", hint: (audience) => (audience === "operator" ? "Alerts always sit above cues" : "") },
  { id: "main", label: "Main", hint: () => "Fixed order" },
  { id: "footer", label: "Footer", hint: () => "Order" },
  { id: "preshow", label: "Before the show", hint: () => "Countdown screen" },
];

export function LooksSection({ raw, canEdit, userName, save }: { raw: string | undefined; canEdit: boolean; userName: string; save: SaveLooks }) {
  const [stored, setStored] = useState<string | null>(raw ?? null);
  const doc = useMemo(() => readDisplayLooks(stored), [stored]);
  const [editing, setEditing] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<DisplayLook | null>(null);
  const [renaming, setRenaming] = useState<DisplayLook | null>(null);
  const [creating, setCreating] = useState(false);

  const commit = async (next: DisplayLooksDoc, done?: string) => {
    setError(null);
    const result = await save(next, stored);
    if (result.ok) {
      setStored(result.value);
      setNotice(done ?? null);
      return true;
    }
    setError(result.conflict
      ? "Someone else changed looks while you were working. Reload Settings to see their changes; yours are kept here."
      : "Couldn't save looks. Check your connection and try again. Screens still show the last applied look.");
    return false;
  };

  const stamp = (look: DisplayLook): DisplayLook => ({ ...look, updatedAt: Date.now(), updatedBy: userName.slice(0, 80) });
  const createFrom = async (base: DisplayLook, name?: string) => {
    const copy = stamp(duplicateLook(base, newLookId(), name));
    if (await commit(upsertLook(doc, copy))) setEditing(copy.id);
  };

  const editingLook = editing ? findLook(doc, editing) : null;
  if (editingLook) {
    return (
      <LookEditor
        key={editingLook.id}
        look={editingLook}
        canEdit={canEdit && !editingLook.builtIn}
        error={error}
        onBack={() => { setEditing(null); setError(null); }}
        onApply={async (draft) => commit(upsertLook(doc, stamp(draft)), `Applied “${draft.name}”`)}
        onDuplicate={() => void createFrom(editingLook)}
      />
    );
  }

  return (
    <div>
      <SettingsHeader
        title="Looks"
        description="Choose what each screen shows. A look turns blocks on or off and orders them inside a fixed layout. Each display link and each Desktop output picks one look."
        action={canEdit ? <button type="button" className={primaryA} onClick={() => setCreating(true)}><Plus aria-hidden="true" className="h-3.5 w-3.5" />New look</button> : null}
      />
      {!canEdit ? (
        <p className="mb-5 flex items-start gap-2 text-[13px] text-[var(--sa-ink-2)]"><Lock aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />View only. You can see every look and where it is used. Changing looks needs Production Defaults access.</p>
      ) : null}
      {doc.looks.length === 0 && canEdit ? (
        <p className="mb-5 max-w-[72ch] text-[13px] leading-[1.55] text-[var(--sa-ink-2)]">
          Start from a built-in look. Operator and Stage match what screens show today, and they start as the default for each mode. Duplicate one from its row menu, or press New look, then turn blocks on or off.
        </p>
      ) : null}
      <div role="status" aria-live="polite" className="empty:hidden mb-4">
        {error ? <p className="rounded-lg border border-[var(--sa-danger)]/40 bg-[var(--sa-danger)]/10 px-3 py-2 text-[13px] text-board-text">{error}</p> : notice ? <p className="text-[13px] text-[var(--sa-ok)]">{notice}</p> : null}
      </div>

      <Panel title="Default looks" description="A link without a look, and every older link, uses that mode's default. Desktop outputs pick a look in Screens.">
        <div className="grid gap-3">
          {(["operator", "stage"] as const).map((audience) => (
            <label key={audience} className="grid items-center gap-2 sm:grid-cols-[120px_minmax(0,360px)]">
              <span className="text-[13px] text-[var(--sa-ink-2)]">{AUDIENCE_LABEL[audience]}</span>
              <select
                className={inputA}
                disabled={!canEdit}
                value={doc.defaults[audience]}
                onChange={(event) => void commit({ ...doc, defaults: { ...doc.defaults, [audience]: event.target.value } }, "Default look changed. Links without a look use it now.")}
              >
                {looksFor(doc, audience).map((look) => <option key={look.id} value={look.id}>{look.name}{look.builtIn ? " (built in)" : ""}</option>)}
              </select>
            </label>
          ))}
        </div>
      </Panel>

      {(["operator", "stage"] as const).map((audience) => (
        <section key={audience} aria-label={`${AUDIENCE_LABEL[audience]} looks`} className="mt-5 overflow-hidden rounded-xl border border-[var(--sa-border)]">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 border-b border-[var(--sa-border)] px-4 py-2.5 text-xs font-medium uppercase tracking-[0.08em] text-[var(--sa-ink-3)] lg:grid-cols-[minmax(0,1fr)_140px_140px_32px]">
            <span>{AUDIENCE_LABEL[audience]} looks</span>
            <span className="max-lg:hidden">Used by</span>
            <span className="max-lg:hidden">Last changed</span>
            <span />
          </div>
          {looksFor(doc, audience).map((look) => {
            const isDefault = doc.defaults[audience] === look.id;
            return (
              <div key={look.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b border-[var(--sa-border)] px-4 py-3 last:border-b-0 lg:grid-cols-[minmax(0,1fr)_140px_140px_32px]">
                <button type="button" onClick={() => setEditing(look.id)} className="flex min-w-0 items-center gap-4 text-left">
                  <span className="hidden w-[88px] shrink-0 sm:block"><LookPreview look={look} width={88} /></span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-board-text">
                      {look.name}
                      {look.builtIn ? <span className="text-xs font-normal text-[var(--sa-ink-3)]">Built in</span> : null}
                      {isDefault ? <ChipA>Default</ChipA> : null}
                    </span>
                    <span className="mt-0.5 block text-xs text-[var(--sa-ink-2)]">{describeLook(look)}</span>
                  </span>
                </button>
                <span className="text-xs max-lg:hidden">
                  {isDefault ? <><b className="block font-semibold text-board-text">Default look</b><span className="text-[var(--sa-ink-2)]">Links without a look</span></> : <span className="text-[var(--sa-ink-2)]">Links and screens that pick it</span>}
                </span>
                {/* The date is formatted in the viewer's locale and zone; the server's may differ. */}
                <span className="text-xs text-[var(--sa-ink-2)] max-lg:hidden" suppressHydrationWarning>
                  {look.builtIn ? "Built in · duplicate to change" : [look.updatedBy, look.updatedAt ? new Date(look.updatedAt).toLocaleDateString([], { month: "short", day: "numeric" }) : null].filter(Boolean).join(" · ")}
                </span>
                {canEdit ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger className={quietA} aria-label={`Actions for ${look.name}`}><MoreHorizontal aria-hidden="true" className="h-4 w-4" /></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {!look.builtIn ? <DropdownMenuItem onSelect={() => setEditing(look.id)}>Edit</DropdownMenuItem> : null}
                      <DropdownMenuItem onSelect={() => void createFrom(look)}>Duplicate</DropdownMenuItem>
                      {!look.builtIn ? <DropdownMenuItem onSelect={() => setRenaming(look)}>Rename</DropdownMenuItem> : null}
                      {!isDefault ? <DropdownMenuItem onSelect={() => void commit({ ...doc, defaults: { ...doc.defaults, [audience]: look.id } }, `“${look.name}” is now the default ${audience} look.`)}>Set as default</DropdownMenuItem> : null}
                      {!look.builtIn ? <><DropdownMenuSeparator /><DropdownMenuItem className="text-[var(--sa-danger)]" onSelect={() => setDeleting(look)}>Delete</DropdownMenuItem></> : null}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : <span />}
              </div>
            );
          })}
        </section>
      ))}

      <NewLookDialog open={creating} onClose={() => setCreating(false)} onCreate={(audience, name) => { setCreating(false); void createFrom(BUILTIN_LOOKS[audience], name); }} />
      <RenameDialog look={renaming} onClose={() => setRenaming(null)} onRename={(look, name) => { setRenaming(null); void commit(upsertLook(doc, stamp({ ...look, name })), `Renamed to “${name}”`); }} />
      <Dialog open={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null); }}>
        <DialogContent className="schedule-a rounded-[14px] border-[var(--sa-border-strong)] bg-[var(--sa-surface)] text-board-text">
          <DialogHeader>
            <DialogTitle>Delete “{deleting?.name}”?</DialogTitle>
            <DialogDescription>
              Screens and links using this look switch to {deleting ? BUILTIN_LOOKS[deleting.audience].name : ""} (built in) right away{deleting && doc.defaults[deleting.audience] === deleting.id ? ", and it becomes the default again" : ""}.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button type="button" className={buttonA} onClick={() => setDeleting(null)}>Cancel</button>
            <button type="button" className={dangerA} onClick={() => { const look = deleting; setDeleting(null); if (look) void commit(deleteLook(doc, look.id), `Deleted “${look.name}”`); }}>Delete look</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function NewLookDialog({ open, onClose, onCreate }: { open: boolean; onClose: () => void; onCreate: (audience: LookAudience, name: string) => void }) {
  const [audience, setAudience] = useState<LookAudience>("operator");
  const [name, setName] = useState("");
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="schedule-a rounded-[14px] border-[var(--sa-border-strong)] bg-[var(--sa-surface)] text-board-text">
        <DialogHeader>
          <DialogTitle>New look</DialogTitle>
          <DialogDescription>A look is for one kind of screen. It starts as a copy of the built-in look for that kind.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); onCreate(audience, name.trim() || `${AUDIENCE_LABEL[audience]} copy`); setName(""); }}>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-[13px] font-medium">For</legend>
            {(["operator", "stage"] as const).map((value) => (
              <label key={value} className="flex min-h-10 items-start gap-2.5 rounded-lg border border-[var(--sa-border)] px-3 py-2">
                <input type="radio" name="audience" checked={audience === value} onChange={() => setAudience(value)} className="mt-1" />
                <span>
                  <span className="flex items-center gap-1.5 text-[13px] font-medium">{value === "operator" ? <Users aria-hidden="true" className="h-3.5 w-3.5" /> : <Tv aria-hidden="true" className="h-3.5 w-3.5" />}{AUDIENCE_LABEL[value]} screens</span>
                  <span className="block text-xs text-[var(--sa-ink-2)]">{value === "operator" ? "The people running the show. Can show chat cues and alerts, Late by and elapsed." : "Stage and confidence screens. Never shows chat, Late by or elapsed."}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="grid gap-1.5 text-[13px] font-medium">Name<input className={inputA} value={name} maxLength={60} onChange={(event) => setName(event.target.value)} placeholder={`${AUDIENCE_LABEL[audience]} copy`} /></label>
          <DialogFooter>
            <button type="button" className={buttonA} onClick={onClose}>Cancel</button>
            <button type="submit" className={primaryA}>Create look</button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RenameDialog({ look, onClose, onRename }: { look: DisplayLook | null; onClose: () => void; onRename: (look: DisplayLook, name: string) => void }) {
  const [name, setName] = useState("");
  return (
    <Dialog open={look !== null} onOpenChange={(next) => { if (!next) onClose(); else setName(look?.name ?? ""); }}>
      <DialogContent className="schedule-a rounded-[14px] border-[var(--sa-border-strong)] bg-[var(--sa-surface)] text-board-text" onOpenAutoFocus={() => setName(look?.name ?? "")}>
        <DialogHeader><DialogTitle>Rename look</DialogTitle></DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); if (look && name.trim()) onRename(look, name.trim()); }}>
          <label className="grid gap-1.5 text-[13px] font-medium">Name<input className={inputA} value={name} maxLength={60} onChange={(event) => setName(event.target.value)} /></label>
          <DialogFooter>
            <button type="button" className={buttonA} onClick={onClose}>Cancel</button>
            <button type="submit" className={primaryA} disabled={!name.trim()}>Rename</button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function LookEditor({ look, canEdit, error, onBack, onApply, onDuplicate }: {
  look: DisplayLook; canEdit: boolean; error: string | null;
  onBack: () => void; onApply: (draft: DisplayLook) => Promise<boolean>; onDuplicate: () => void;
}) {
  const [draft, setDraft] = useState<DisplayLook>(look);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);
  const [preview, setPreview] = useState<PreviewState>("live");
  const heading = useRef<HTMLInputElement>(null);
  // Compare what the screen draws, not who changed it last.
  const content = ({ updatedAt: _at, updatedBy: _by, builtIn: _builtIn, ...rest }: DisplayLook) => JSON.stringify(normalizeLook(rest));
  const dirty = content(draft) !== content(look);
  const set = (next: DisplayLook) => { setApplied(false); setDraft(normalizeLook(next)); };
  const toggle = (id: LookBlockId, on: boolean) => set({ ...draft, blocks: { ...draft.blocks, [id]: on } });
  const move = <T extends string>(order: T[], id: T, delta: -1 | 1): T[] => {
    const index = order.indexOf(id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= order.length) return order;
    const next = [...order];
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  };
  const offered = LOOK_BLOCKS.filter((block) => block.audiences.includes(draft.audience));
  const ordered = (region: LookRegion) => {
    const blocks = offered.filter((block) => block.region === region);
    if (region === "header") {
      const right = draft.headerOrder.filter((id) => blocks.some((block) => block.id === id));
      return [...blocks.filter((block) => !(HEADER_RIGHT_BLOCKS as readonly string[]).includes(block.id)), ...right.map((id) => blocks.find((block) => block.id === id)!)];
    }
    if (region === "footer") return draft.footerOrder.filter((id) => blocks.some((block) => block.id === id)).map((id) => blocks.find((block) => block.id === id)!);
    return blocks;
  };
  const changeSummary = () => {
    const changed = LOOK_BLOCKS.filter((block) => draft.blocks[block.id] !== look.blocks[block.id]).map((block) => `${block.label} turned ${draft.blocks[block.id] ? "on" : "off"}`);
    if (draft.nextOwner !== look.nextOwner) changed.push(`Owner on Next turned ${draft.nextOwner ? "on" : "off"}`);
    if (draft.nextCount !== look.nextCount) changed.push(`Next shows ${draft.nextCount} ${draft.nextCount === 1 ? "item" : "items"}`);
    if (draft.clockSeconds !== look.clockSeconds) changed.push(`Clock seconds turned ${draft.clockSeconds ? "on" : "off"}`);
    if (draft.clockFormat !== look.clockFormat) changed.push(`Clock format: ${CLOCK_FORMAT_LABEL[draft.clockFormat]}`);
    if (draft.timerSize !== look.timerSize) changed.push(`Timer size: ${draft.timerSize === "large" ? "Large" : "Standard"}`);
    if (draft.name !== look.name) changed.unshift("Renamed");
    if (JSON.stringify(draft.headerOrder) !== JSON.stringify(look.headerOrder) || JSON.stringify(draft.footerOrder) !== JSON.stringify(look.footerOrder)) changed.push("Order changed");
    return changed.join(". ");
  };

  return (
    <div>
      <nav aria-label="Breadcrumb" className="mb-3 flex items-center gap-1.5 text-[13px] text-[var(--sa-ink-2)]">
        <button type="button" onClick={onBack} className="hover:text-board-text">Looks</button>
        <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
        <span className="text-board-text">{look.name}</span>
      </nav>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        {canEdit ? (
          <input ref={heading} aria-label="Look name" className={`${inputA} h-11 max-w-[420px] text-lg font-semibold`} value={draft.name} maxLength={60} onChange={(event) => set({ ...draft, name: event.target.value })} />
        ) : <h1 className="text-[22px] font-semibold text-board-text">{look.name}</h1>}
        <ChipA>{AUDIENCE_LABEL[draft.audience]} look</ChipA>
        {look.builtIn ? <button type="button" className={buttonA} onClick={onDuplicate}>Duplicate to change</button> : null}
      </div>
      {!canEdit ? (
        <p className="mb-5 flex items-start gap-2 text-[13px] text-[var(--sa-ink-2)]"><Lock aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />{look.builtIn ? "Built-in looks match what screens show today and cannot be changed. Duplicate it to change it." : "View only. Changing looks needs Production Defaults access."}</p>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        <div className="order-2 grid content-start gap-4 xl:order-1">
          {REGIONS.map((region) => {
            const rows = ordered(region.id);
            const locked = LOCKED_BLOCKS.filter((block) => block.region === region.id);
            if (!rows.length && !locked.length) return null;
            return (
              <section key={region.id} aria-label={region.label} className="overflow-hidden rounded-xl border border-[var(--sa-border)]">
                <div className="flex items-center justify-between border-b border-[var(--sa-border)] px-4 py-2.5">
                  <span className="text-xs font-medium uppercase tracking-[0.08em] text-[var(--sa-ink-3)]">{region.label}</span>
                  <span className="text-xs text-[var(--sa-ink-3)]">{region.hint(draft.audience)}</span>
                </div>
                {rows.map((block) => {
                  const order = region.id === "header" ? draft.headerOrder : region.id === "footer" ? draft.footerOrder : null;
                  const reorderable = order !== null && (order as string[]).includes(block.id);
                  const visible = (order ?? []).filter((id) => offered.some((candidate) => candidate.id === id)) as string[];
                  const index = visible.indexOf(block.id);
                  return (
                    <div key={block.id} className="border-b border-[var(--sa-border)] last:border-b-0">
                      <div className="flex min-h-11 items-center gap-2 px-4 py-2">
                        {reorderable && canEdit ? (
                          <span className="flex flex-col">
                            <button type="button" aria-label={`Move ${block.label} earlier`} disabled={index <= 0} className="text-[var(--sa-ink-3)] hover:text-board-text disabled:opacity-30" onClick={() => set(region.id === "header" ? { ...draft, headerOrder: move(draft.headerOrder, block.id as typeof HEADER_RIGHT_BLOCKS[number], -1) } : { ...draft, footerOrder: move(draft.footerOrder, block.id as typeof FOOTER_BLOCKS[number], -1) })}><ArrowUp aria-hidden="true" className="h-3.5 w-3.5" /></button>
                            <button type="button" aria-label={`Move ${block.label} later`} disabled={index < 0 || index >= visible.length - 1} className="text-[var(--sa-ink-3)] hover:text-board-text disabled:opacity-30" onClick={() => set(region.id === "header" ? { ...draft, headerOrder: move(draft.headerOrder, block.id as typeof HEADER_RIGHT_BLOCKS[number], 1) } : { ...draft, footerOrder: move(draft.footerOrder, block.id as typeof FOOTER_BLOCKS[number], 1) })}><ArrowDown aria-hidden="true" className="h-3.5 w-3.5" /></button>
                          </span>
                        ) : <span className="w-3.5" />}
                        <span className="min-w-0 flex-1 text-[13px] text-board-text">
                          {block.label}
                          {block.id === "timecode" || block.addedLater ? <ChipA>New</ChipA> : null}
                          {block.hint ? <span className="ml-1.5 text-xs text-[var(--sa-ink-3)]">{block.hint}</span> : null}
                        </span>
                        {canEdit ? <ToggleA checked={draft.blocks[block.id]} label={block.label} onChange={(on) => toggle(block.id, on)} /> : <span className="text-xs text-[var(--sa-ink-2)]">{draft.blocks[block.id] ? "On" : "Off"}</span>}
                      </div>
                      {block.id === "timecode" && draft.audience === "operator" && draft.blocks.timecode ? (
                        <label className="flex items-start gap-2.5 bg-[var(--sa-surface-2)] px-4 py-2.5 pl-10 text-[13px]">
                          <input type="checkbox" className="mt-0.5" disabled={!canEdit} checked={draft.timecodeSourceLine} onChange={(event) => set({ ...draft, timecodeSourceLine: event.target.checked })} />
                          <span>Show source and state<span className="block text-xs text-[var(--sa-ink-2)]">“MTC · Locked”, “Signal lost · held”. Off shows the digits only, like stage.</span></span>
                        </label>
                      ) : null}
                      {block.id === "next" && draft.blocks.next ? (
                        <label className="flex items-start gap-2.5 bg-[var(--sa-surface-2)] px-4 py-2.5 pl-10 text-[13px]">
                          <input type="checkbox" className="mt-0.5" disabled={!canEdit} checked={draft.nextOwner} onChange={(event) => set({ ...draft, nextOwner: event.target.checked })} />
                          <span>Show owner<span className="block text-xs text-[var(--sa-ink-2)]">Names who has the next item, and who is first up before the show.</span></span>
                        </label>
                      ) : null}
                      {block.id === "next" && draft.blocks.next ? (
                        <OptionRow label="Items" hint="How many upcoming items Next lists.">
                          <Segmented label="Items on Next" disabled={!canEdit} value={String(draft.nextCount)} options={[["1", "1"], ["2", "2"], ["3", "3"]]} onChange={(value) => set({ ...draft, nextCount: Number(value) as 1 | 2 | 3 })} />
                        </OptionRow>
                      ) : null}
                      {block.id === "clock" && draft.blocks.clock ? (
                        <>
                          <label className="flex items-start gap-2.5 bg-[var(--sa-surface-2)] px-4 py-2.5 pl-10 text-[13px]">
                            <input type="checkbox" className="mt-0.5" disabled={!canEdit} checked={draft.clockSeconds} onChange={(event) => set({ ...draft, clockSeconds: event.target.checked })} />
                            <span>Show seconds</span>
                          </label>
                          <OptionRow label="Format" hint="Org default follows Settings › Production.">
                            <Segmented label="Clock format" disabled={!canEdit} value={draft.clockFormat} options={[["org", CLOCK_FORMAT_LABEL.org], ["12hr", CLOCK_FORMAT_LABEL["12hr"]], ["24hr", CLOCK_FORMAT_LABEL["24hr"]]]} onChange={(value) => set({ ...draft, clockFormat: value as DisplayLook["clockFormat"] })} />
                          </OptionRow>
                        </>
                      ) : null}
                    </div>
                  );
                })}
                {locked.map((block) => (
                  <div key={block.label} className="flex min-h-11 items-center gap-2 border-t border-[var(--sa-border)] px-4 py-2 first:border-t-0">
                    <span className="w-3.5" />
                    <span className="flex-1 text-[13px] text-board-text">{block.label}</span>
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--sa-ink-3)]"><Lock aria-hidden="true" className="h-3 w-3" />Always on</span>
                  </div>
                ))}
                {region.id === "main" ? (
                  <OptionRow label="Timer size" hint="Large is for screens read from far away.">
                    <Segmented label="Timer size" disabled={!canEdit} value={draft.timerSize} options={[["standard", "Standard"], ["large", "Large"]]} onChange={(value) => set({ ...draft, timerSize: value as DisplayLook["timerSize"] })} />
                  </OptionRow>
                ) : null}
              </section>
            );
          })}
          {lookShowsOwners(draft) ? (
            <p className="text-xs leading-[1.5] text-[var(--sa-ink-2)]">Owners come from each rundown item's Assignee. Screens using this look show those names; other screens never receive them.</p>
          ) : null}
          {draft.audience === "stage" ? (
            <p className="text-xs leading-[1.5] text-[var(--sa-ink-2)]">Chat alerts, chat cues, Late by, the status badge and elapsed time are for operator screens. Stage screens never receive them, so they are not offered here.</p>
          ) : null}
        </div>
        <div className="order-1 xl:order-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-board-text">Preview</h2>
            <div role="tablist" aria-label="Preview state" className="inline-flex rounded-lg border border-[var(--sa-border-strong)] p-0.5">
              {(["live", "pre-show", ...(draft.blocks.timecode ? ["no-signal" as const] : [])] as const).map((state) => (
                <button key={state} type="button" role="tab" aria-selected={preview === state} onClick={() => setPreview(state)} className={`h-7 rounded-md px-3 text-[13px] max-lg:h-11 ${preview === state ? "bg-[var(--sa-surface-3)] text-board-text" : "text-[var(--sa-ink-2)]"}`}>{state === "live" ? "Live" : state === "pre-show" ? "Pre-show" : "No signal"}</button>
              ))}
            </div>
          </div>
          <LookPreview look={draft} state={preview === "no-signal" && !draft.blocks.timecode ? "live" : preview} />
          <p className="mt-2 text-xs text-[var(--sa-ink-2)]">Example data. The preview draws the real screen at 1920 × 1080 with a sample show and cue. It does not touch any live screen.</p>
        </div>
      </div>

      {canEdit && (dirty || applied || error) ? (
        <div className="sticky bottom-4 z-20 mt-6 rounded-xl border border-[var(--sa-border-strong)] bg-[var(--sa-surface)]/95 px-4 py-3 backdrop-blur">
          <div className="flex flex-wrap items-center gap-3">
            <div role="status" className="min-w-0 flex-1 text-[13px]">
              {error ? <><b className="block text-board-text">Couldn't apply your changes</b><span className="text-[var(--sa-ink-2)]">They are kept here. Screens still show the last applied look.</span></>
                : applied && !dirty ? <b className="text-[var(--sa-ok)]">Applied to screens using this look</b>
                : <><b className="block text-board-text">Unsaved changes</b><span className="text-[var(--sa-ink-2)]">{changeSummary() || "Changes"}. Screens using this look update when you apply.</span></>}
            </div>
            {dirty ? <button type="button" className={buttonA} onClick={() => { setDraft(look); setApplied(false); }}>Discard</button> : null}
            {dirty ? (
              <button type="button" className={primaryA} disabled={applying || !draft.name.trim()} onClick={async () => { setApplying(true); const ok = await onApply(draft); setApplying(false); setApplied(ok); }}>
                {applying ? "Applying…" : "Apply to screens"}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

const CLOCK_FORMAT_LABEL: Record<DisplayLook["clockFormat"], string> = { org: "Org default", "12hr": "12-hour", "24hr": "24-hour" };

function OptionRow({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--sa-surface-2)] px-4 py-2.5 pl-10 text-[13px]">
      <span>{label}<span className="block text-xs text-[var(--sa-ink-2)]">{hint}</span></span>
      {children}
    </div>
  );
}

function Segmented({ label, value, options, onChange, disabled }: {
  label: string; value: string; options: [string, string][]; onChange: (value: string) => void; disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-[var(--sa-border-strong)] p-0.5">
      {options.map(([option, text]) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={value === option}
          disabled={disabled}
          onClick={() => onChange(option)}
          className={`h-7 min-w-9 rounded-md px-2.5 text-[13px] max-lg:h-11 disabled:opacity-60 ${value === option ? "bg-[var(--sa-surface-3)] text-board-text" : "text-[var(--sa-ink-2)]"}`}
        >{text}</button>
      ))}
    </div>
  );
}

export { DISPLAY_LOOKS_KEY, serializeDisplayLooks };
