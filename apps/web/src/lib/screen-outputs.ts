import { z } from "zod";
import { invoke } from "@tauri-apps/api/core";
import { statusSchema, type OutputInventory, type OutputStatus, type OutputTarget } from "./confidence-output";

// Desktop Screens (several outputs at once). Kept out of confidence-output.ts so it
// loads only with Settings › Screens, not with every page's Desktop status bar.
/** One output per display and per DeckLink channel, matching the desktop's keys. */
export function outputKey(target: OutputTarget): string {
  return target.kind === "monitor" ? `monitor:${target.id}` : `decklink:${target.id}`;
}
/** Older Desktop builds run one output at a time; Screens needs the multi-output engine. */
export function supportsScreens(inventory: OutputInventory | null): boolean {
  return inventory?.multiOutput === true;
}
export async function getScreenOutputStatuses(): Promise<Record<string, OutputStatus & { look?: string | null }>> {
  const raw = await invoke<unknown>("screen_output_statuses");
  return z.record(z.string(), statusSchema.extend({ look: z.string().nullable().optional() })).parse(raw);
}
export async function startScreenOutput(orgSlug: string, target: OutputTarget, look: string | null) {
  await invoke("start_screen_output", { orgSlug, target, look });
}
export async function stopScreenOutput(key: string) {
  await invoke("stop_screen_output", { key });
}
