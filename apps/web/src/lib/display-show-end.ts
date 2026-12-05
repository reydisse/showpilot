// Looks › Show end and Next › Items: what is still to come in the show.
// Headers and finished items never count; the order is the rundown's.

interface ShowItem { id: string; status: string; type?: string; duration: number }

const counts = (item: ShowItem) => item.status !== "complete" && item.type !== "header";

/** Up to `count` playable items after `afterId`, in rundown order. */
export function upcomingAfter<T extends ShowItem>(items: readonly T[], afterId: string, count: number): T[] {
  const index = items.findIndex((item) => item.id === afterId);
  if (index < 0 || count <= 0) return [];
  return items.slice(index + 1).filter(counts).slice(0, count);
}

/**
 * When the show ends if every remaining item runs to time: what is left of the
 * current item (nothing once it is over time) plus every playable item after it.
 */
export function showEndEstimate(
  items: readonly ShowItem[],
  currentId: string,
  currentRemainingMs: number,
  now: number,
): { endsAt: number; leftMs: number } | null {
  const index = items.findIndex((item) => item.id === currentId);
  if (index < 0) return null;
  const rest = items.slice(index + 1).filter(counts).reduce((total, item) => total + Math.max(0, item.duration), 0);
  const leftMs = Math.max(0, currentRemainingMs) + rest;
  return { endsAt: now + leftMs, leftMs };
}
