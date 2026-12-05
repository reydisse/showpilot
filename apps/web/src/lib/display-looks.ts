import { z } from "zod";
import type { DisplayChatKind } from "./display-chat-events";

// Display Looks (canvas page "Looks, Screens & Timecode", handoff sGvYgFvUCH).
// A look is made for one audience and turns blocks on or off inside four fixed
// regions: Header, Top band, Main, Footer. Only the header's right side and the
// footer reorder. The built-in Operator and Stage looks equal today's screens,
// cannot be changed or deleted, and start as the defaults.
// Stored as one JSON setting so writes reuse the settings compare-and-set.

export const DISPLAY_LOOKS_KEY = "display-looks";
export type LookAudience = "operator" | "stage";
export type LookRegion = "preshow" | "header" | "band" | "main" | "footer";

export type LookBlockId =
  | "show-name" | "status-badge" | "timecode" | "clock"
  | "chat-alerts" | "chat-cues"
  | "item-type" | "item-title" | "item-owner" | "progress" | "show-end" | "late-by"
  | "next" | "elapsed"
  | "preshow-title";

export interface LookBlock {
  id: LookBlockId;
  label: string;
  region: LookRegion;
  /** Audiences that may show it. Stage never gets chat, Late by, the status badge or elapsed. */
  audiences: readonly LookAudience[];
  /** Short hint after the label, e.g. "60 s". */
  hint?: string;
  chatKind?: DisplayChatKind;
  /** Added after the built-in looks were fixed: shows a New chip in the editor. */
  addedLater?: boolean;
  /** Built-in looks that keep it off, so their screens do not change. */
  offIn?: readonly LookAudience[];
}

export const LOOK_BLOCKS: readonly LookBlock[] = [
  { id: "show-name", label: "Show name and date", region: "header", audiences: ["operator"] },
  { id: "status-badge", label: "Status badge", region: "header", audiences: ["operator"] },
  { id: "timecode", label: "Timecode", region: "header", audiences: ["operator", "stage"], offIn: ["operator", "stage"] },
  { id: "clock", label: "Clock", region: "header", audiences: ["operator", "stage"] },
  { id: "chat-alerts", label: "Chat alerts", region: "band", audiences: ["operator"], hint: "60 s", chatKind: "alert" },
  { id: "chat-cues", label: "Chat cues", region: "band", audiences: ["operator"], hint: "30 s", chatKind: "cue" },
  { id: "item-type", label: "Item type", region: "main", audiences: ["operator"] },
  { id: "item-title", label: "Item title", region: "main", audiences: ["operator", "stage"] },
  { id: "item-owner", label: "Owner", region: "main", audiences: ["operator", "stage"], hint: "under the item title", addedLater: true, offIn: ["operator"] },
  { id: "progress", label: "Progress bar", region: "main", audiences: ["operator", "stage"] },
  { id: "show-end", label: "Show end", region: "main", audiences: ["operator", "stage"], hint: "end time and time left", addedLater: true, offIn: ["operator", "stage"] },
  { id: "late-by", label: "Late by", region: "main", audiences: ["operator"], hint: "before the show" },
  { id: "next", label: "Next item", region: "footer", audiences: ["operator", "stage"] },
  { id: "elapsed", label: "Elapsed", region: "footer", audiences: ["operator"] },
  { id: "preshow-title", label: "Show title", region: "preshow", audiences: ["operator", "stage"], hint: "above the countdown", addedLater: true, offIn: ["operator"] },
];

/** Always on, shown as locked rows in the editor. A look cannot hide them. */
export const LOCKED_BLOCKS: readonly { label: string; region: LookRegion }[] = [
  { label: "Stage message", region: "band" },
  { label: "Timer and countdown", region: "main" },
];

export const HEADER_RIGHT_BLOCKS = ["status-badge", "timecode", "clock"] as const;
export const FOOTER_BLOCKS = ["next", "elapsed"] as const;
export type HeaderRightBlock = (typeof HEADER_RIGHT_BLOCKS)[number];
export type FooterBlock = (typeof FOOTER_BLOCKS)[number];

export interface DisplayLook {
  id: string;
  name: string;
  audience: LookAudience;
  blocks: Record<LookBlockId, boolean>;
  /** Operator only: show "MTC · Locked" above the timecode digits. */
  timecodeSourceLine: boolean;
  /** Next and First up also name the item's owner. */
  nextOwner: boolean;
  /** How many upcoming items Next lists (1 to 3). */
  nextCount: 1 | 2 | 3;
  /** The clock shows seconds. */
  clockSeconds: boolean;
  /** "org" follows Settings › Production; otherwise this look's own format. */
  clockFormat: "org" | "12hr" | "24hr";
  /** Large numerals for screens read from far away. */
  timerSize: "standard" | "large";
  headerOrder: HeaderRightBlock[];
  footerOrder: FooterBlock[];
  builtIn?: boolean;
  updatedAt?: number;
  updatedBy?: string;
}

export interface DisplayLooksDoc {
  looks: DisplayLook[];
  defaults: Record<LookAudience, string>;
}

export const BUILTIN_OPERATOR_ID = "operator";
export const BUILTIN_STAGE_ID = "stage";

const builtInBlocks = (audience: LookAudience) =>
  Object.fromEntries(LOOK_BLOCKS.map((block) => [block.id, block.audiences.includes(audience) && !block.offIn?.includes(audience)])) as Record<LookBlockId, boolean>;
/** Options every built-in look leaves as today's screens draw them. */
const BUILTIN_OPTIONS = { nextCount: 1, clockSeconds: true, clockFormat: "org", timerSize: "standard" } as const;

export const BUILTIN_LOOKS: Record<LookAudience, DisplayLook> = {
  operator: {
    id: BUILTIN_OPERATOR_ID, name: "Operator", audience: "operator", builtIn: true,
    blocks: builtInBlocks("operator"), ...BUILTIN_OPTIONS,
    timecodeSourceLine: true, nextOwner: false, headerOrder: ["status-badge", "timecode", "clock"], footerOrder: ["next", "elapsed"],
  },
  stage: {
    id: BUILTIN_STAGE_ID, name: "Stage", audience: "stage", builtIn: true,
    // Every stage screen shows the show title before the show and item owners (Rey, Dec 5).
    blocks: builtInBlocks("stage"), ...BUILTIN_OPTIONS,
    timecodeSourceLine: false, nextOwner: true, headerOrder: ["status-badge", "timecode", "clock"], footerOrder: ["next", "elapsed"],
  },
};

export const EMPTY_LOOKS_DOC: DisplayLooksDoc = { looks: [], defaults: { operator: BUILTIN_OPERATOR_ID, stage: BUILTIN_STAGE_ID } };

const blockIds = LOOK_BLOCKS.map((block) => block.id) as [LookBlockId, ...LookBlockId[]];
const lookSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{4,40}$/),
  name: z.string().trim().min(1).max(60),
  audience: z.enum(["operator", "stage"]),
  blocks: z.partialRecord(z.enum(blockIds), z.boolean()),
  timecodeSourceLine: z.boolean(),
  // Looks saved before this option existed have no value; they read as off.
  nextOwner: z.boolean().optional(),
  nextCount: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  clockSeconds: z.boolean().optional(),
  clockFormat: z.enum(["org", "12hr", "24hr"]).optional(),
  timerSize: z.enum(["standard", "large"]).optional(),
  headerOrder: z.array(z.enum(HEADER_RIGHT_BLOCKS)).max(3),
  footerOrder: z.array(z.enum(FOOTER_BLOCKS)).max(2),
  updatedAt: z.number().int().nonnegative().optional(),
  updatedBy: z.string().max(80).optional(),
}).strict();

export const displayLooksSchema = z.object({
  looks: z.array(lookSchema).max(40),
  defaults: z.object({ operator: z.string().max(40), stage: z.string().max(40) }).strict(),
}).strict().superRefine((doc, ctx) => {
  const ids = new Set<string>();
  for (const look of doc.looks) {
    if (look.id === BUILTIN_OPERATOR_ID || look.id === BUILTIN_STAGE_ID || ids.has(look.id)) {
      ctx.addIssue({ code: "custom", message: "Each look needs its own id." });
    }
    ids.add(look.id);
  }
  for (const audience of ["operator", "stage"] as const) {
    const id = doc.defaults[audience];
    const look = doc.looks.find((candidate) => candidate.id === id);
    if (id !== BUILTIN_LOOKS[audience].id && look?.audience !== audience) {
      ctx.addIssue({ code: "custom", message: `The default ${audience} look must be a ${audience} look.` });
    }
  }
});

/** Orders always list every reorderable block once; unknown or missing ones are fixed up. */
function fullOrder<T extends string>(order: readonly T[], all: readonly T[]): T[] {
  const seen = order.filter((id, index) => all.includes(id) && order.indexOf(id) === index);
  return [...seen, ...all.filter((id) => !seen.includes(id))];
}

/** Forces blocks the audience may not show to off, so a stage look can never draw chat or Late by. */
type LookOptions = "nextOwner" | "nextCount" | "clockSeconds" | "clockFormat" | "timerSize";
export function normalizeLook(look: Omit<DisplayLook, "blocks" | LookOptions> & { blocks: Partial<Record<LookBlockId, boolean>> } & Partial<Pick<DisplayLook, LookOptions>>): DisplayLook {
  const base = BUILTIN_LOOKS[look.audience];
  return {
    ...look,
    blocks: Object.fromEntries(LOOK_BLOCKS.map((block) => [
      block.id,
      block.audiences.includes(look.audience) ? (look.blocks[block.id] ?? base.blocks[block.id]) : false,
    ])) as Record<LookBlockId, boolean>,
    timecodeSourceLine: look.audience === "operator" && look.timecodeSourceLine,
    // A look saved before this option existed follows its built-in, like a missing block.
    nextOwner: look.nextOwner ?? base.nextOwner,
    nextCount: look.nextCount ?? base.nextCount,
    clockSeconds: look.clockSeconds ?? base.clockSeconds,
    clockFormat: look.clockFormat ?? base.clockFormat,
    timerSize: look.timerSize ?? base.timerSize,
    headerOrder: fullOrder(look.headerOrder, HEADER_RIGHT_BLOCKS),
    footerOrder: fullOrder(look.footerOrder, FOOTER_BLOCKS),
  };
}

/** Reads the stored setting; anything unreadable falls back to the built-ins rather than breaking a screen. */
export function readDisplayLooks(raw: string | null | undefined): DisplayLooksDoc {
  if (!raw) return EMPTY_LOOKS_DOC;
  try {
    const parsed = displayLooksSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return EMPTY_LOOKS_DOC;
    return { looks: parsed.data.looks.map((look) => normalizeLook(look)), defaults: parsed.data.defaults };
  } catch {
    return EMPTY_LOOKS_DOC;
  }
}

export function serializeDisplayLooks(doc: DisplayLooksDoc): string {
  const clean = { looks: doc.looks.map(({ builtIn: _builtIn, ...look }) => normalizeLook(look)), defaults: doc.defaults };
  return JSON.stringify(displayLooksSchema.parse(clean));
}

/** Built-ins first, then saved looks, for one audience. */
export function looksFor(doc: DisplayLooksDoc, audience: LookAudience): DisplayLook[] {
  return [BUILTIN_LOOKS[audience], ...doc.looks.filter((look) => look.audience === audience)];
}

export function findLook(doc: DisplayLooksDoc, id: string | null | undefined): DisplayLook | null {
  if (!id) return null;
  if (id === BUILTIN_OPERATOR_ID) return BUILTIN_LOOKS.operator;
  if (id === BUILTIN_STAGE_ID) return BUILTIN_LOOKS.stage;
  return doc.looks.find((look) => look.id === id) ?? null;
}

export function defaultLook(doc: DisplayLooksDoc, audience: LookAudience): DisplayLook {
  const look = findLook(doc, doc.defaults[audience]);
  return look && look.audience === audience ? look : BUILTIN_LOOKS[audience];
}

/**
 * The look a screen draws. The link's look wins when it exists and is for this
 * screen's mode; otherwise (no look, an older link, a deleted look, or a look
 * for the other mode) the org default for the mode.
 */
export function resolveLook(doc: DisplayLooksDoc, mode: LookAudience, requestedId: string | null | undefined): DisplayLook {
  const requested = findLook(doc, requestedId);
  return requested && requested.audience === mode ? requested : defaultLook(doc, mode);
}

export function lookChatKinds(look: DisplayLook): DisplayChatKind[] {
  if (look.audience !== "operator") return [];
  return LOOK_BLOCKS.flatMap((block) => (block.chatKind && look.blocks[block.id] ? [block.chatKind] : []));
}

/** Whether a screen with this look names item owners (beside the title, or on Next and First up). */
export function lookShowsOwners(look: DisplayLook): boolean {
  return look.blocks["item-owner"] || (look.nextOwner && look.blocks.next);
}

/** A copy for editing: new id, "Copy of" name, same audience and blocks. */
export function duplicateLook(look: DisplayLook, id: string, name?: string): DisplayLook {
  const { builtIn: _builtIn, updatedAt: _updatedAt, updatedBy: _updatedBy, ...rest } = look;
  return normalizeLook({ ...rest, id, name: (name ?? `${look.name} copy`).slice(0, 60) });
}

/** Deleting a look moves the default for its audience back to the built-in look. */
export function deleteLook(doc: DisplayLooksDoc, id: string): DisplayLooksDoc {
  const look = doc.looks.find((candidate) => candidate.id === id);
  if (!look) return doc;
  return {
    looks: doc.looks.filter((candidate) => candidate.id !== id),
    defaults: doc.defaults[look.audience] === id ? { ...doc.defaults, [look.audience]: BUILTIN_LOOKS[look.audience].id } : doc.defaults,
  };
}

export function upsertLook(doc: DisplayLooksDoc, look: DisplayLook): DisplayLooksDoc {
  if (look.builtIn || look.id === BUILTIN_OPERATOR_ID || look.id === BUILTIN_STAGE_ID) throw new Error("Built-in looks cannot be changed. Duplicate it to change it.");
  const normalized = normalizeLook(look);
  const exists = doc.looks.some((candidate) => candidate.id === look.id);
  return { ...doc, looks: exists ? doc.looks.map((candidate) => (candidate.id === look.id ? normalized : candidate)) : [...doc.looks, normalized] };
}

export function newLookId(): string {
  return `look-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

const BLOCK_WORDS: Record<LookBlockId, string> = {
  "show-name": "show name", "status-badge": "status", timecode: "timecode", clock: "clock", "chat-alerts": "alerts",
  "chat-cues": "cues", "item-type": "item type", "item-title": "item title", "item-owner": "owner", progress: "progress bar", "show-end": "show end", "late-by": "Late by", next: "Next", elapsed: "elapsed", "preshow-title": "show title before the show",
};
const list = (words: string[]) => words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;

/** One line for the Looks list: the built-ins say what they show; a saved look says how it differs. */
export function describeLook(look: DisplayLook): string {
  if (look.id === BUILTIN_OPERATOR_ID) return "Name, status, clock, alerts, cues, timer, Late by, Next, elapsed";
  if (look.id === BUILTIN_STAGE_ID) return "Show title · clock · timer · owners · Next · stage and priority messages";
  const base = BUILTIN_LOOKS[look.audience];
  const offered = LOOK_BLOCKS.filter((block) => block.audiences.includes(look.audience));
  const added = offered.filter((block) => look.blocks[block.id] && !base.blocks[block.id]).map((block) => BLOCK_WORDS[block.id]);
  const removed = offered.filter((block) => !look.blocks[block.id] && base.blocks[block.id]).map((block) => BLOCK_WORDS[block.id]);
  const parts = [base.name];
  if (look.nextOwner && look.blocks.next && !base.nextOwner) added.push("owner on Next");
  if (!look.nextOwner && look.blocks.next && base.nextOwner) removed.push("owner on Next");
  if (look.blocks.next && look.nextCount > 1) added.push(`${look.nextCount} items on Next`);
  if (look.blocks.clock && !look.clockSeconds) added.push("clock without seconds");
  if (look.blocks.clock && look.clockFormat !== "org") added.push(`${look.clockFormat === "24hr" ? "24" : "12"}-hour clock`);
  if (look.timerSize === "large") added.push("large timer");
  if (added.length) parts.push(`plus ${list(added)}`);
  if (removed.length) parts.push(`without ${list(removed)}`);
  return parts.length === 1 ? `Same blocks as ${base.name}` : parts.join(", ");
}
