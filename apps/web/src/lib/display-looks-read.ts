import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { parseOrThrow } from "./validation";
import { requireDisplayAccess } from "./display-access.server";
import { readRoutedSettingRows } from "./settings-read.server";
import { DISPLAY_LOOKS_KEY, EMPTY_LOOKS_DOC, readDisplayLooks, type DisplayLooksDoc } from "./display-looks";

/**
 * The org's looks, for pages that pick one (Rundown › copy a link, Settings › Screens).
 * Same access as a display: a member with display permissions or a display pass.
 * Kept apart from settings.ts so those pages don't pull the settings module into the browser.
 */
export const getDisplayLooksBySlug = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => parseOrThrow(z.object({ orgSlug: z.string().min(1).max(128) }), data))
  .handler(async ({ data }): Promise<DisplayLooksDoc> => {
    const org = await env.DB.prepare("SELECT id FROM organization WHERE slug = ?").bind(data.orgSlug).first<{ id: string }>();
    if (!org) return EMPTY_LOOKS_DOC;
    await requireDisplayAccess(env.DB, getRequest(), org.id, "timer", env.KIOSK_SECRET);
    const rows = await readRoutedSettingRows(env.DB, org.id, [DISPLAY_LOOKS_KEY]);
    return readDisplayLooks(rows[0]?.value);
  });
