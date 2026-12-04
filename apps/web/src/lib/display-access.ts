import { createServerFn } from "@tanstack/react-start";
import { getRequest, setCookie } from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { assertOrgPermission } from "./org-access";
import { parseOrThrow } from "./validation";
import {
  authenticateDisplayRequest,
  displayCookieName,
  issueDisplayPass,
  presentedDisplayToken,
  type DisplaySurface,
} from "./display-access.server";

const input = z.object({
  orgSlug: z.string().min(1).max(128),
  surface: z.enum(["timer", "overlay"]),
});
async function resolveOrg(slug: string) {
  const org = await env.DB.prepare("SELECT id FROM organization WHERE slug = ?")
    .bind(slug)
    .first<{ id: string }>();
  return org?.id ?? null;
}
async function requireDisplayMember(orgId: string, surface: DisplaySurface) {
  await assertOrgPermission(
    orgId,
    surface === "timer"
      ? ["show:view", "rundown:view", "timecode:access"]
      : ["lowerthird:view", "lowerthird:trigger"],
  );
}

type DisplaySessionResult =
  | { authorized: true; expiresAt: number; audience: "operator" | "stage" }
  | { authorized: false; reason: "not-found" | "access-denied" };

export const ensureDisplaySession = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    parseOrThrow(
      input.extend({ token: z.string().min(1).max(4096).optional() }),
      data,
    ),
  )
  .handler(async ({ data }): Promise<DisplaySessionResult> => {
    const orgId = await resolveOrg(data.orgSlug);
    if (!orgId) return { authorized: false, reason: "not-found" };
    const request = getRequest();
    const headers = new Headers(request.headers);
    if (data.token) headers.set("x-showpilot-display-pass", data.token);
    const presented = new Request(request.url, { headers });
    const authority = await authenticateDisplayRequest(
      env.DB,
      presented,
      orgId,
      data.surface,
      env.KIOSK_SECRET,
    );
    if (authority) {
      if (
        !data.token &&
        // Only a member pass renews; a kiosk screen must never be renewed into operator mode.
        authority.kind === "member" &&
        authority.expiresAt - Date.now() < 60_000 &&
        env.KIOSK_SECRET
      ) {
        try {
          await requireDisplayMember(orgId, data.surface);
          const renewed = await issueDisplayPass(
            orgId,
            data.surface,
            env.KIOSK_SECRET,
          );
          setCookie(displayCookieName(orgId, data.surface), renewed.token, {
            httpOnly: true,
            secure: new URL(request.url).protocol === "https:",
            sameSite: "lax",
            path: "/",
            // Cookie age uses whole seconds; the signed pass enforces exact expiry.
            maxAge: Math.ceil(
              (renewed.authority.expiresAt - Date.now()) / 1000,
            ),
          });
          return { authorized: true, expiresAt: renewed.authority.expiresAt, audience: "operator" };
        } catch {
          /* A shared pass remains valid until its original deadline. */
        }
      }
      // A kiosk screen re-saves its own token on every check, so a screen left
      // running keeps its cookie for as long as the kiosk token stays active.
      // It is the same token, so it stays a kiosk (stage) screen, and revoking
      // or expiring the token in D1 still ends access on the next check.
      const kept =
        data.token ??
        (authority.kind === "kiosk"
          ? presentedDisplayToken(presented, orgId, data.surface)
          : null);
      if (kept)
        setCookie(displayCookieName(orgId, data.surface), kept, {
          httpOnly: true,
          secure: new URL(request.url).protocol === "https:",
          sameSite: "lax",
          path: "/",
          maxAge: Math.ceil((authority.expiresAt - Date.now()) / 1000),
        });
      return { authorized: true, expiresAt: authority.expiresAt, audience: authority.kind === "member" ? "operator" : "stage" };
    }
    // An explicitly supplied invalid pass must never silently turn into another scope.
    if (data.token) return { authorized: false, reason: "access-denied" };
    try {
      await requireDisplayMember(orgId, data.surface);
    } catch {
      return { authorized: false, reason: "access-denied" };
    }
    if (!env.KIOSK_SECRET) throw new Error("Display access is unavailable.");
    const issued = await issueDisplayPass(
      orgId,
      data.surface,
      env.KIOSK_SECRET,
    );
    setCookie(displayCookieName(orgId, data.surface), issued.token, {
      httpOnly: true,
      secure: new URL(request.url).protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: Math.ceil((issued.authority.expiresAt - Date.now()) / 1000),
    });
    return { authorized: true, expiresAt: issued.authority.expiresAt, audience: "operator" };
  });

export const createDisplayLink = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => parseOrThrow(input, data))
  .handler(async ({ data }) => {
    const orgId = await resolveOrg(data.orgSlug);
    if (!orgId)
      throw new Error("Organization not found. Check the display address.");
    await requireDisplayMember(orgId, data.surface);
    if (!env.KIOSK_SECRET) throw new Error("Display access is unavailable.");
    const issued = await issueDisplayPass(
      orgId,
      data.surface,
      env.KIOSK_SECRET,
    );
    return {
      path: `/${data.surface}/${encodeURIComponent(data.orgSlug)}?${new URLSearchParams({ displayPass: issued.token })}`,
      expiresAt: issued.authority.expiresAt,
    };
  });
