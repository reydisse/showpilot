import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { idSchema, parseOrThrow, serviceDateSchema } from "./validation";
import { requireDisplayAccess } from "./display-access.server";
import { readRoutedSettingRows } from "./settings-read.server";
import { getRundownStateForOrg } from "./rundown";
import { DISPLAY_LOOKS_KEY, lookShowsOwners, readDisplayLooks, resolveLook } from "./display-looks";

/**
 * Item owners (rundown assignees) for a screen whose look shows them.
 *
 * The live display feed never carries assignees. A screen gets names only when an
 * admin turned Owner on in its look, and only names: never notes or cues. A kiosk
 * token is always a stage screen, so it can only receive names through a stage look.
 */
export const getDisplayItemOwnersBySlug = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => parseOrThrow(z.object({
    orgSlug: z.string().min(1).max(128),
    serviceDate: serviceDateSchema,
    showId: idSchema.optional(),
    mode: z.enum(["operator", "stage"]),
    look: z.string().max(40).nullable().optional(),
  }), data))
  .handler(async ({ data }): Promise<Record<string, string>> => {
    const org = await env.DB.prepare("SELECT id FROM organization WHERE slug = ?").bind(data.orgSlug).first<{ id: string }>();
    if (!org) return {};
    const authority = await requireDisplayAccess(env.DB, getRequest(), org.id, "timer", env.KIOSK_SECRET);
    const mode = authority.kind === "kiosk" ? "stage" : data.mode;
    const rows = await readRoutedSettingRows(env.DB, org.id, [DISPLAY_LOOKS_KEY]);
    if (!lookShowsOwners(resolveLook(readDisplayLooks(rows[0]?.value), mode, data.look))) return {};
    const state = await getRundownStateForOrg({ orgId: org.id, serviceDate: data.serviceDate, showId: data.showId });
    return displayOwners(state.items);
  });

/** Item id → trimmed owner name, for items that have one. */
export function displayOwners(items: readonly { id: string; assignee?: string | null }[]): Record<string, string> {
  const owners: Record<string, string> = {};
  for (const item of items) {
    const name = item.assignee?.trim();
    if (name) owners[item.id] = name.slice(0, 80);
  }
  return owners;
}
