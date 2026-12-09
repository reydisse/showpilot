import type { RundownItem } from "./mobile-api";
export type RundownItemDraft = {
  id: string;
  showId: string;
  base: {
    item: RundownItem | null;
    revision: number;
    order: string[];
    serviceDate: string;
  };
  fields: {
    title: string;
    type: RundownItem["type"];
    duration: string;
    assignee: string;
    cue: string;
    notes: string;
    hardStop: boolean;
  };
};
export function itemDraftFields(
  item: RundownItem | null,
): RundownItemDraft["fields"] {
  return {
    title: item?.title ?? "",
    type: item?.type ?? "segment",
    duration: durationInput(item?.duration ?? 300000),
    assignee: item?.assignee ?? "",
    cue: item?.cue ?? "",
    notes: item?.notes ?? "",
    hardStop: item?.hardStop ?? false,
  };
}
export function durationInput(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.round(milliseconds / 1_000));
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
    : `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function parseRundownDuration(value: string): number | null {
  const parts = value.trim().split(":");
  if (
    parts.length < 1 ||
    parts.length > 3 ||
    parts.some((part) => !/^\d+$/.test(part))
  )
    return null;
  const numbers = parts.map(Number);
  // Colon-separated components are clock fields, so seconds (and minutes in
  // H:MM:SS) must remain within their normal ranges. This prevents inputs
  // such as 1:99 from silently becoming 2:39.
  if (parts.length >= 2 && numbers.at(-1)! >= 60) return null;
  if (parts.length === 3 && numbers[1] >= 60) return null;
  const seconds =
    parts.length === 3
      ? numbers[0] * 3_600 + numbers[1] * 60 + numbers[2]
      : parts.length === 2
        ? numbers[0] * 60 + numbers[1]
        : numbers[0] * 60;
  if (!Number.isSafeInteger(seconds) || seconds < 0 || seconds > 7 * 24 * 3_600)
    return null;
  return seconds * 1_000;
}

/**
 * True when the draft differs from what it started from: the saved item, or the blank
 * fields of a new item. Cancel only asks before discarding when this is true.
 */
export function draftChanged(draft: Pick<RundownItemDraft, "base" | "fields">) {
  const start = itemDraftFields(draft.base.item);
  return (Object.keys(start) as (keyof RundownItemDraft["fields"])[]).some((key) => start[key] !== draft.fields[key]);
}

/**
 * Where a dragged row may land. Live and finished cues are locked, and nothing can be
 * dropped above the live cue (decided): the lowest index allowed is just past them.
 * Returns the new order, or null when the move is not allowed or changes nothing.
 */
export function reorderWithLocks(order: string[], itemId: string, target: number, locked: ReadonlySet<string>) {
  const from = order.indexOf(itemId);
  if (from < 0 || locked.has(itemId)) return null;
  const lastLocked = order.reduce((last, id, index) => locked.has(id) ? index : last, -1);
  const rest = order.filter((id) => id !== itemId);
  const floor = lastLocked < 0 ? 0 : rest.indexOf(order[lastLocked]) + 1;
  const to = Math.min(Math.max(target, floor), rest.length);
  rest.splice(to, 0, itemId);
  return rest.every((id, index) => id === order[index]) ? null : rest;
}
