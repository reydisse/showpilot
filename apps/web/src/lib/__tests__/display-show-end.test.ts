import { describe, expect, it } from "vitest";
import { showEndEstimate, upcomingAfter } from "../display-show-end";

const items = [
  { id: "a", status: "complete", type: "song", duration: 300_000 },
  { id: "b", status: "live", type: "song", duration: 600_000 },
  { id: "h", status: "upcoming", type: "header", duration: 0 },
  { id: "c", status: "upcoming", type: "segment", duration: 180_000 },
  { id: "d", status: "complete", type: "segment", duration: 60_000 },
  { id: "e", status: "upcoming", type: "segment", duration: 1_500_000 },
  { id: "f", status: "upcoming", type: "song", duration: 240_000 },
];

describe("upcoming items for Next", () => {
  it("lists playable items after the given one, skipping headers and finished items", () => {
    expect(upcomingAfter(items, "c", 2).map((item) => item.id)).toEqual(["e", "f"]);
    expect(upcomingAfter(items, "c", 5).map((item) => item.id)).toEqual(["e", "f"]);
    expect(upcomingAfter(items, "f", 2)).toEqual([]);
    expect(upcomingAfter(items, "missing", 2)).toEqual([]);
    expect(upcomingAfter(items, "c", 0)).toEqual([]);
  });
});

describe("show end", () => {
  const now = Date.UTC(2026, 11, 6, 15, 0, 0);
  it("adds what is left of the current item to every playable item after it", () => {
    const estimate = showEndEstimate(items, "b", 120_000, now)!;
    expect(estimate.leftMs).toBe(120_000 + 180_000 + 1_500_000 + 240_000);
    expect(estimate.endsAt).toBe(now + estimate.leftMs);
  });

  it("counts nothing for the current item once it is over time, so the end moves later as it runs over", () => {
    expect(showEndEstimate(items, "b", -90_000, now)!.leftMs).toBe(180_000 + 1_500_000 + 240_000);
    expect(showEndEstimate(items, "b", -90_000, now + 60_000)!.endsAt).toBe(now + 60_000 + 1_920_000);
  });

  it("has no estimate for an item that is not in the rundown", () => {
    expect(showEndEstimate(items, "missing", 0, now)).toBeNull();
  });
});
