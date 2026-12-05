import { enqueueCronJobs, consumeCronQueue, type CronMessage } from "./lib/cron-queue.server";
import { decideUploadContentType } from "./lib/upload-content-sniff";
import { handleAccountProfileRequest } from "./lib/account-profile-api.server";
import { chatAttachmentName, chatUploadSpecSchema } from "@showpilot/shared/chat-attachment";
import { ChatAttachmentStorageError, chatFileIsDeleted, storeChatAttachment } from "./lib/chat-attachment-storage.server";
import { handleOperationalErrorRequest } from "./lib/operational-error-api.server";
import { handleMediaRequest } from "./lib/media-library.server";
import { readSettingValuesForUse } from "./lib/credential-settings.server";
import handler from "@tanstack/react-start/server-entry";
import { withDatabaseRequest } from "./lib/request-database.server";
import { authenticateBridgeRequest, migrateLegacyBridgeInstallation } from "./lib/bridge-credentials.server";
import { authenticateDisplayRequest } from "./lib/display-access.server";
import { DISPLAY_LOOKS_KEY, lookChatKinds, readDisplayLooks, resolveLook } from "./lib/display-looks";
import { readRoutedSettingRows } from "./lib/settings-read.server";
import { getAuth } from "./lib/auth";
import { AccessCheckUnavailableError, accessCheckUnavailableResponse } from "./lib/access-check-errors.server";
import { relayUpgradeCache } from "./lib/relay-upgrade-cache.server";
import type { Permission } from "./lib/permissions";
import { chatPassDigest, verifyCrewChatPass } from "./lib/chat-pass-revocation.server";
import { chatRelayKey } from "./lib/chat-relay-key";
import { getTodayDateString } from "./lib/utils";
import { rundownRelayKey } from "./lib/rundown-relay-key";
import { getShowTimecodeRelay, resolveTimecodeTarget, timecodeTargetUrl } from "./lib/timecode-target.server";
import { handleMobileApi } from "./lib/mobile-api.server";
import { isAllowedApiOrigin } from "./lib/auth-origins";
import { landingRedirect } from "./lib/domain-routing";
import { parseSlackEventEnvelope, verifySlackSignature } from "./lib/slack-events";
import {
  contentLengthExceeds,
  readRequestJsonWithinLimit,
  readRequestTextWithinLimit,
} from "./lib/request-body.server";
import { withSecurityHeaders } from "./lib/http-security-headers";
import {
  getPresentedRundownPin,
  resolveRundownAccess,
  rundownPinChallenge,
} from "./lib/rundown-pin.server";

// Durable Objects
export { ChatRelay } from "./durable-objects/ChatRelay";
export { RundownRelay } from "./durable-objects/RundownRelay";
export { LowerThirdsRelay } from "./durable-objects/LowerThirdsRelay";
export { TimecodeRelay } from "./durable-objects/TimecodeRelay";
export { BridgeRelay } from "./durable-objects/BridgeRelay";
export { CueSheetRelay } from "./durable-objects/CueSheetRelay";

interface Env {
  CREDENTIAL_ENCRYPTION_KEYS?: string;
  CRON_JOBS: Queue<CronMessage>;
  DB: D1Database;
  STORAGE: R2Bucket;
  TIMECODE_RELAY: Cloudflare.Env["TIMECODE_RELAY"];
  BRIDGE_RELAY: DurableObjectNamespace<import("./durable-objects/BridgeRelay").BridgeRelay>;
  RUNDOWN_RELAY: DurableObjectNamespace;
  CHAT_RELAY: DurableObjectNamespace;
  LOWER_THIRDS_RELAY: DurableObjectNamespace;
  CUE_SHEET_RELAY: DurableObjectNamespace;
  KIOSK_SECRET?: string;
  EXPO_ACCESS_TOKEN?: string;
  BETTER_AUTH_SECRET?: string;
}

function withApiCorsHeaders(request: Request, response: Response): Response {
  const origin = request.headers.get("origin");
  if (!origin || !isAllowedApiOrigin(origin, request.url)) return response;

  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Vary", "Origin");
  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set("Access-Control-Allow-Headers", "Content-Type");
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function withRuntimeCacheHeaders(request: Request, response: Response): Response {
  const url = new URL(request.url);
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  const isDocument = contentType.includes("text/html");
  const isServerFunction = url.pathname.startsWith("/_serverFn/");

  if (!isDocument && !isServerFunction) return response;

  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store, max-age=0");
  headers.set("Pragma", "no-cache");

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}


async function guestAttachmentOwnerId(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const value = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `guest:${value}`;
}

const loadRelaySession = (request: Request) => getAuth().api.getSession({ headers: request.headers });

async function getRelayAccess(request: Request, orgId: string, db: Env["DB"]) {
  return { identity: await relayUpgradeCache.identity(request, orgId, db, loadRelaySession) };
}

function canUse(
  access: Awaited<ReturnType<typeof getRelayAccess>>,
  permissions: Permission | Permission[],
): boolean {
  if (!access.identity) return false;
  const required = Array.isArray(permissions) ? permissions : [permissions];
  return required.some((permission) => access.identity?.permissions.includes(permission));
}

async function canAccessChatRoom(
  roomId: string,
  access: Awaited<ReturnType<typeof getRelayAccess>>,
  orgId: string,
  db: Env["DB"],
  guest: boolean,
): Promise<boolean> {
  if (guest) return roomId === "production";
  if (roomId === "production" || roomId === "planning") return canUse(access, "chat:access");
  const parts = roomId.split(":");
  const isCanonicalDm = parts.length === 3 && parts[0] === "dm" && parts[1] < parts[2];
  if (!isCanonicalDm || !access.identity || !parts.slice(1).includes(access.identity.userId)) return false;
  const members = await Promise.all(parts.slice(1).map((userId) => db
    .prepare("SELECT userId FROM member WHERE organizationId = ? AND userId = ? LIMIT 1")
    .bind(orgId, userId)
    .first<{ userId: string }>()));
  return members.every(Boolean);
}

function resolveOrgId(slugOrId: string, db: Env["DB"], request: Request): Promise<string | null> {
  return relayUpgradeCache.resolveOrgId(request, slugOrId, db, loadRelaySession);
}

async function isShowAvailable(orgId: string, showId: string, db: Env["DB"]): Promise<boolean> {
  const show = await db.prepare(
    `SELECT r.id FROM rundown r
     WHERE r.orgId = ? AND r.id = ?
       AND NOT EXISTS (
         SELECT 1 FROM app_setting s
         WHERE s.orgId = r.orgId AND s.key = ?
       )
     LIMIT 1`,
  ).bind(orgId, showId, `show-deleting:${showId}`).first<{ id: string }>();
  return Boolean(show);
}

// Production builds replace this with the git SHA. deploy.yml sets
// VITE_COMMIT_SHA; a Workers Build or any other production build that does
// not gets WORKERS_CI_COMMIT_SHA or the checked-out commit via vite.config.ts.
// The property access has to stay static so Vite inlines the literal.
// Local dev stays "dev".
const COMMIT_SHA = import.meta.env.VITE_COMMIT_SHA || "dev";

const appServer = {
  async fetch(request: Request, env: unknown, _ctx: unknown) {
    const redirect = landingRedirect(request);
    if (redirect) return redirect;
    const url = new URL(request.url);
    const e = env as Env;

    // Unauthenticated health check for uptime monitors (UptimeRobot /
    // Better Stack — see DEPLOY.md). Must stay dependency-free: no DB,
    // no auth, so it reflects Worker liveness only.
    if (url.pathname === "/api/health" && request.method === "GET") {
      return new Response(
        JSON.stringify({ status: "ok", commit: COMMIT_SHA }),
        { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
      );
    }

    if (request.method === "OPTIONS" && url.pathname.startsWith("/api/")) {
      const corsOrigin = request.headers.get("origin");
      const corsHeaders: Record<string, string> = {
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Max-Age": "86400",
      };

      if (isAllowedApiOrigin(corsOrigin, request.url)) {
        corsHeaders["Access-Control-Allow-Origin"] = corsOrigin!;
        corsHeaders["Access-Control-Allow-Credentials"] = "true";
        corsHeaders["Vary"] = "Origin";
      } else {
        return new Response("Origin not allowed", { status: 403 });
      }

      return new Response(null, {
        status: 204,
        headers: corsHeaders,
      });
    }

    const errorLogMatch = url.pathname.match(/^\/api\/operational-errors\/([^/]+)$/);
    if (errorLogMatch) return handleOperationalErrorRequest(request, e.DB, errorLogMatch[1], _ctx as ExecutionContext);

    const authMatch = url.pathname.match(/^\/api\/auth(?:\/.*)?$/);
    if (authMatch) {
      const auth = getAuth();
      return withApiCorsHeaders(request, await auth.handler(request));
    }

    const slackEventsMatch = url.pathname.match(/^\/api\/integrations\/slack\/events\/([^/]+)$/);
    if (slackEventsMatch && request.method === "POST") {
      const orgId = await resolveOrgId(slackEventsMatch[1], e.DB, request);
      if (!orgId) return new Response("Organization not found", { status: 404 });
      const [adapter, signingSecret, channel] = await Promise.all([
        e.DB.prepare("SELECT value FROM org_setting WHERE orgId = ? AND key = 'chat-adapter' LIMIT 1").bind(orgId).first<{ value: string }>(),
        e.DB.prepare("SELECT value FROM org_setting WHERE orgId = ? AND key = 'slack-signing-secret' LIMIT 1").bind(orgId).first<{ value: string }>(),
        e.DB.prepare("SELECT value FROM org_setting WHERE orgId = ? AND key = 'slack-channel' LIMIT 1").bind(orgId).first<{ value: string }>(),
      ]);
      if (adapter?.value !== "slack" || !signingSecret?.value || !channel?.value) {
        return new Response("Slack events are not configured", { status: 503 });
      }
      const slackBody = await readRequestTextWithinLimit(request, 1_000_000);
      if (!slackBody.ok) return new Response(slackBody.status === 413 ? "Payload Too Large" : "Bad Request", { status: slackBody.status });
      const rawBody = slackBody.text;
      const signatureValid = await verifySlackSignature(
        rawBody,
        request.headers.get("x-slack-request-timestamp"),
        request.headers.get("x-slack-signature"),
        (await readSettingValuesForUse(e.CREDENTIAL_ENCRYPTION_KEYS, orgId, [{ key: "slack-signing-secret", value: signingSecret.value }]))["slack-signing-secret"],
      );
      if (!signatureValid) return new Response("Invalid Slack signature", { status: 401 });
      let envelope: unknown;
      try {
        envelope = JSON.parse(rawBody);
      } catch {
        return new Response("Bad Request", { status: 400 });
      }
      const event = parseSlackEventEnvelope(envelope);
      if (event.kind === "challenge") return Response.json({ challenge: event.challenge });
      if (event.kind === "ignored" || event.channelId !== channel.value) return Response.json({ ok: true });

      const stub = e.CHAT_RELAY.get(e.CHAT_RELAY.idFromName(chatRelayKey(orgId, "production")));
      if (!e.BETTER_AUTH_SECRET) return new Response("Chat authority is not configured", { status: 503 });
      const relayUrl = new URL("https://chat.internal/internal/external-import");
      relayUrl.search = new URLSearchParams({ orgId, room: "production", access: "external" }).toString();
      const result = await stub.fetch(new Request(relayUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-showpilot-internal-secret": e.BETTER_AUTH_SECRET },
        body: JSON.stringify({ platform: "slack", message: event.message }),
      }));
      return result.ok ? Response.json({ ok: true }) : new Response("Slack event was not imported", { status: 502 });
    }

    const mobileResponse = await handleMobileApi(request, e);
    if (mobileResponse) return withApiCorsHeaders(request, mobileResponse);

    const tcMatch = url.pathname.match(/^\/api\/timecode\/([^/]+)\/(.+)$/);
    if (tcMatch) {
      const [, slugOrId, subpath] = tcMatch;
      if (!["ws", "media-ws", "lyrics-controls", "state", "events", "command"].includes(subpath)) return new Response("Not found", { status: 404 });
      const orgId = await resolveOrgId(slugOrId, e.DB, request);
      if (!orgId) return new Response("Organization not found", { status: 404 });
      const access = await getRelayAccess(request, orgId, e.DB);
      const publicDisplayRead = request.method === "GET"
        && (subpath === "ws" || subpath === "state")
        && url.searchParams.get("display") === "1";
      const displayAuthority = publicDisplayRead ? await authenticateDisplayRequest(e.DB, request, orgId, "timer", e.KIOSK_SECRET) : null;
      if (publicDisplayRead && !displayAuthority) return new Response("Display pass required", { status: 401, headers: { "Cache-Control": "no-store" } });
      if (!publicDisplayRead && !canUse(access, "timecode:access")) return new Response("Unauthorized", { status: 401 });
      const target = await resolveTimecodeTarget(e.DB, orgId, url.searchParams.get("showId"));
      if (!target) return Response.json({ error: "Choose an available show for timecode." }, { status: 404 });
      const stub = await getShowTimecodeRelay(e, target);
      // Only resolved show identity and server-derived authority cross this boundary.
      const doUrl = timecodeTargetUrl(target, `/${subpath}`);
      doUrl.searchParams.set("access", publicDisplayRead ? "read" : "write");
      doUrl.searchParams.delete("authDisplayExpiresAt");
      if (displayAuthority) doUrl.searchParams.set("authDisplayExpiresAt", String(displayAuthority.expiresAt));
      if (!publicDisplayRead && access.identity) {
        doUrl.searchParams.set("authUserId", access.identity.userId);
        if (access.identity.sessionId) doUrl.searchParams.set("authSessionId", access.identity.sessionId);
      }
      return stub.fetch(new Request(doUrl.toString(), request));
    }

    const bridgeMatch = url.pathname.match(/^\/api\/bridge\/([^/]+)\/(.+)$/);
    if (bridgeMatch) {
      const [, slugOrId, subpath] = bridgeMatch;
      if (!["ws", "status"].includes(subpath)) return new Response("Not found", { status: 404 });
      const orgId = await resolveOrgId(slugOrId, e.DB, request);
      if (!orgId) return new Response("Organization not found", { status: 404 });
      const access = await getRelayAccess(request, orgId, e.DB);
      const requestedRole = url.searchParams.get("role") ?? "client";
      if (requestedRole !== "bridge" && requestedRole !== "client" && requestedRole !== "propresenter-viewer") return new Response("Invalid Bridge role", { status: 400 });
      if ([...url.searchParams.keys()].some((name) => /^(key|apikey|api-key|api_key|authbridgekey)$/i.test(name))) {
        return new Response("Bridge credentials must use the API key header", { status: 401 });
      }
      let credentialId: string | null = null;
      if (requestedRole === "bridge") {
        if (subpath !== "ws") return new Response("Bridge keys authorize transport only", { status: 403 });
        await migrateLegacyBridgeInstallation(e.DB, orgId);
        const authority = await authenticateBridgeRequest(e.DB, request, orgId);
        if (!authority) return new Response("Unauthorized", { status: 401 });
        credentialId = authority.credentialId;
      } else if (requestedRole === "propresenter-viewer") {
        if (subpath !== "ws" || !canUse(access, ["lowerthird:trigger", "rundown:control"])) return new Response("Unauthorized", { status: 401 });
      } else if (!canUse(access, "devices:access")) return new Response("Unauthorized", { status: 401 });
      if (!e.BETTER_AUTH_SECRET) return new Response("Bridge authorization is unavailable", { status: 503 });
      const stub = e.BRIDGE_RELAY.get(e.BRIDGE_RELAY.idFromName(orgId));
      // Only server-derived authority reaches the DO. Never forward keys or caller auth parameters.
      const doUrl = new URL(`https://bridge.internal/${subpath}`);
      doUrl.searchParams.set("orgId", orgId);
      doUrl.searchParams.set("role", requestedRole);
      if (credentialId) doUrl.searchParams.set("authCredentialId", credentialId);
      else if (access.identity) {
        doUrl.searchParams.set("authUserId", access.identity.userId);
        if (access.identity.sessionId) doUrl.searchParams.set("authSessionId", access.identity.sessionId);
      }
      const headers = new Headers(request.headers);
      headers.delete("x-showpilot-api-key");
      headers.delete("cookie");
      headers.delete("authorization");
      headers.set("x-showpilot-internal-secret", e.BETTER_AUTH_SECRET);
      return stub.fetch(new Request(doUrl, { method: request.method, headers, body: request.body }));
    }

    const rundownMatch = url.pathname.match(/^\/api\/rundown\/([^/]+)\/(.+)$/);
    if (rundownMatch) {
      const [, slugOrId, subpath] = rundownMatch;
      if (!["ws", "state", "command"].includes(subpath)) return new Response("Not found", { status: 404 });
      const orgId = await resolveOrgId(slugOrId, e.DB, request);
      if (!orgId) return new Response("Organization not found", { status: 404 });
      const showId = url.searchParams.get("showId");
      if (showId && !(await isShowAvailable(orgId, showId, e.DB))) {
        return new Response("Show not found", { status: 404 });
      }
      const access = await getRelayAccess(request, orgId, e.DB);
      const rundownAccess = access.identity
        ? await resolveRundownAccess(e.DB, orgId, access.identity, getPresentedRundownPin(request, orgId))
        : null;
      if (access.identity && rundownAccess) access.identity.permissions = rundownAccess.permissions;
      const canControl = canUse(access, "rundown:control");
      const canEdit = canUse(access, "rundown:edit");
      const canObserveRundown = canUse(access, [
        "show:view",
        "rundown:view",
        "rundown:edit",
        "cuesheet:view",
        "cuesheet:edit",
        "cuesheet:add_notes",
      ]);
      const publicDisplayRead = request.method === "GET"
        && (subpath === "ws" || subpath === "state")
        && url.searchParams.get("display") === "1";
      const displayAuthority = publicDisplayRead ? await authenticateDisplayRequest(e.DB, request, orgId, "timer", e.KIOSK_SECRET) : null;
      if (publicDisplayRead && !displayAuthority) return new Response("Display pass required", { status: 401, headers: { "Cache-Control": "no-store" } });
      // The Show workspace observes the live state without unlocking the editor.
      // This mode never grants command access, even to an owner or controller.
      const showViewRead = request.method === "GET"
        && (subpath === "ws" || subpath === "state")
        && url.searchParams.get("view") === "show";
      if (showViewRead && !canUse(access, "show:view")) {
        return new Response("Forbidden", { status: 403 });
      }
      const writeAccess = canControl ? "control" : canEdit ? "edit" : null;
      const isMutation = !publicDisplayRead && !showViewRead && (subpath === "command" || (subpath === "ws" && writeAccess !== null));
      if (subpath === "command" && !writeAccess) {
        if (rundownAccess?.pin === "locked") return rundownPinChallenge();
        return new Response("Unauthorized", { status: 401 });
      }
      if (!publicDisplayRead && !canObserveRundown && !writeAccess) {
        return new Response("Unauthorized", { status: 401 });
      }
      const serviceDate = url.searchParams.get("serviceDate");
      const timezone = await e.DB.prepare("SELECT value FROM org_setting WHERE orgId = ? AND key = 'org-timezone' LIMIT 1")
        .bind(orgId).first<{ value: string }>();
      const id = e.RUNDOWN_RELAY.idFromName(
        rundownRelayKey(orgId, serviceDate, getTodayDateString(timezone?.value), showId),
      );
      const stub = e.RUNDOWN_RELAY.get(id);
      const doUrl = new URL(`https://rundown.internal/${subpath}`);
      doUrl.searchParams.set("orgId", orgId);
      if (serviceDate) doUrl.searchParams.set("serviceDate", serviceDate);
      if (showId) doUrl.searchParams.set("showId", showId);
      doUrl.searchParams.delete("authDisplayExpiresAt");
      if (displayAuthority) doUrl.searchParams.set("authDisplayExpiresAt", String(displayAuthority.expiresAt));
      doUrl.searchParams.set(
        "access",
        publicDisplayRead ? "read" : showViewRead ? "observe" : isMutation && writeAccess ? writeAccess : canObserveRundown ? "observe" : "read",
      );
      if (!publicDisplayRead && access.identity) {
        doUrl.searchParams.set("authUserId", access.identity.userId);
        if (access.identity.sessionId) {
          doUrl.searchParams.set("authSessionId", access.identity.sessionId);
        }
      }
      return stub.fetch(new Request(doUrl.toString(), request));
    }

    // Cue sheet fan-out. Same shape as the rundown relay above: the org
    // is resolved from the path, and the socket only carries edits that
    // have already been written to D1 by a permission-checked server
    // function — losing this connection costs live updates, never data.
    const cueMatch = url.pathname.match(/^\/api\/cue-sheet\/([^/]+)\/(.+)$/);
    if (cueMatch) {
      const [, slugOrId, subpath] = cueMatch;
      if (!["ws", "broadcast"].includes(subpath)) return new Response("Not found", { status: 404 });
      const orgId = await resolveOrgId(slugOrId, e.DB, request);
      if (!orgId) return new Response("Organization not found", { status: 404 });
      const access = await getRelayAccess(request, orgId, e.DB);
      const canWriteColumns = canUse(access, "cuesheet:edit");
      const canWriteNotes = canUse(access, ["cuesheet:edit", "cuesheet:add_notes"]);
      const canWriteIncidents = canUse(access, ["incidents:report", "incidents:access"]);
      const canObserve = canUse(access, [
        "cuesheet:view",
        "cuesheet:edit",
        "cuesheet:add_notes",
        "incidents:report",
        "incidents:access",
      ]);
      if (!canObserve) {
        return new Response("Unauthorized", { status: 401 });
      }
      const id = e.CUE_SHEET_RELAY.idFromName(orgId);
      const stub = e.CUE_SHEET_RELAY.get(id);
      const doUrl = new URL(`https://cuesheet.internal/${subpath}`);
      doUrl.searchParams.set("orgId", orgId);
      const scopes = [
        canWriteColumns ? "columns" : null,
        canWriteNotes ? "notes" : null,
        canWriteIncidents ? "incidents" : null,
      ].filter(Boolean).join(",");
      doUrl.searchParams.set("access", scopes || "observe");
      if (access.identity) {
        doUrl.searchParams.set("authUserId", access.identity.userId);
        if (access.identity.sessionId) doUrl.searchParams.set("authSessionId", access.identity.sessionId);
      }
      return stub.fetch(new Request(doUrl.toString(), request));
    }

    const mediaMatch = url.pathname.match(/^\/api\/media\/([^/]+)(?:\/([^/]+))?$/);
    if (mediaMatch) {
      const [, slugOrId, id] = mediaMatch;
      if (!["GET", "HEAD"].includes(request.method) && !isAllowedApiOrigin(request.headers.get("origin"), request.url)) {
        return new Response("Media changes require an allowed origin.", { status: 403 });
      }
      const orgId = await resolveOrgId(slugOrId, e.DB, request);
      if (!orgId) return new Response("Organization not found", { status: 404 });
      return handleMediaRequest(request, {
        bucket: e.STORAGE, orgId, id,
        authorize: async () => await resolveOrgId(slugOrId, e.DB, request) === orgId
          && canUse(await getRelayAccess(request, orgId, e.DB), "timecode:access"),
      });
    }

    const chatFileMatch = url.pathname.match(/^\/api\/chat-file\/([^/]+)\/([^/]+)\/(.+)$/);
    if (chatFileMatch && (request.method === "GET" || request.method === "DELETE")) {
      const [, slugOrId, fileId, encodedName] = chatFileMatch;
      if (fileId === "_uploads") return new Response("Not Found", { status: 404 });
      const orgId = await resolveOrgId(slugOrId, e.DB, request);
      if (!orgId) return new Response("Organization not found", { status: 404 });
      const access = await getRelayAccess(request, orgId, e.DB);
      const guestToken = url.searchParams.get("guestToken");
      const guestPass = guestToken && e.KIOSK_SECRET ? await verifyCrewChatPass(guestToken, e.KIOSK_SECRET, e.DB) : null;
      if (!canUse(access, "chat:access") && guestPass?.orgId !== orgId) {
        return new Response("Unauthorized", { status: 401 });
      }
      const fileName = decodeURIComponent(encodedName);
      const object = await e.STORAGE.get(`orgs/${orgId}/chat/${fileId}/${fileName}`);
      if (!object) return new Response("Not Found", { status: 404 });
      if (object.customMetadata?.kind === "chat-upload-claim") return new Response("Not Found", { status: 404 });
      const objectRoom = object.customMetadata?.roomId ?? "production";
      if (!await canAccessChatRoom(objectRoom, access, orgId, e.DB, guestPass?.orgId === orgId)) {
        return new Response("Forbidden", { status: 403 });
      }
      const expectedUserId = url.searchParams.get("expectedUserId");
      if (expectedUserId && expectedUserId !== access.identity?.userId) return new Response("The signed-in account changed. Return to the original account.", { status: 409 });
      if (!e.BETTER_AUTH_SECRET) return new Response("Chat authority is not configured", { status: 503 });
      const attachmentUrl = `/api/chat-file/${encodeURIComponent(orgId)}/${encodeURIComponent(fileId)}/${encodeURIComponent(fileName)}`;
      const relay = e.CHAT_RELAY.get(e.CHAT_RELAY.idFromName(chatRelayKey(orgId, objectRoom)));
      const relayUrl = new URL(`https://chat.internal/internal/${request.method === "DELETE" ? "discard-attachment" : "attachment-state"}`);
      relayUrl.search = new URLSearchParams({ orgId, room: objectRoom, url: attachmentUrl }).toString();
      if (request.method === "DELETE") {
        const guestOwner = guestToken && guestPass?.orgId === orgId ? await guestAttachmentOwnerId(guestToken) : null;
        const expectedOwner = object.customMetadata?.uploadedBy;
        if (!expectedOwner || (expectedOwner !== access.identity?.userId && expectedOwner !== guestOwner)) {
          return new Response("Only the uploader can remove this file", { status: 403 });
        }
        return relay.fetch(relayUrl, { method: "POST", headers: { "Content-Type": "application/json", "x-showpilot-internal-secret": e.BETTER_AUTH_SECRET },
          body: JSON.stringify({ url: attachmentUrl, ownerId: expectedOwner }) });
      }
      if (chatFileIsDeleted(object)) return new Response("Not Found", { status: 404 });
      const stateResponse = await relay.fetch(relayUrl, { headers: { "x-showpilot-internal-secret": e.BETTER_AUTH_SECRET } });
      if (!stateResponse.ok) return new Response("Attachment availability could not be confirmed", { status: 503 });
      const state: unknown = await stateResponse.json();
      if (!state || typeof state !== "object" || !("deleted" in state) || typeof state.deleted !== "boolean") return new Response("Attachment availability could not be confirmed", { status: 503 });
      if (state.deleted) return new Response("Not Found", { status: 404 });
      const headers = new Headers();
      object.writeHttpMetadata(headers);
      headers.set("Cache-Control", "private, no-store");
      headers.set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
      return new Response(object.body, { headers });
    }

    const chatMatch = url.pathname.match(/^\/api\/chat\/([^/]+)\/(.+)$/);
    if (chatMatch) {
      const [, slugOrId, subpath] = chatMatch;
      if (!["ws", "send", "history", "unread", "upload", "cancel-upload", "display-ws"].includes(subpath)) return new Response("Not found", { status: 404 });
      const orgId = await resolveOrgId(slugOrId, e.DB, request);
      if (!orgId) return new Response("Organization not found", { status: 404 });
      if (subpath === "display-ws") {
        // Operator screens receive chat cues and alerts only: a member display pass,
        // never a kiosk (stage) token, and only the kinds admins left on.
        if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
        const authority = await authenticateDisplayRequest(e.DB, request, orgId, "timer", e.KIOSK_SECRET);
        if (!authority) return new Response("Display pass required", { status: 401, headers: { "Cache-Control": "no-store" } });
        if (authority.kind !== "member") return new Response("Stage screens do not receive chat", { status: 403 });
        if (!e.BETTER_AUTH_SECRET) return new Response("Chat authority is not configured", { status: 503 });
        // The screen's look (from its link, or the org's default operator look) decides the kinds.
        const rows = await readRoutedSettingRows(e.DB, orgId, [DISPLAY_LOOKS_KEY]);
        const look = resolveLook(readDisplayLooks(rows[0]?.value), "operator", url.searchParams.get("look"));
        const kinds = lookChatKinds(look);
        if (kinds.length === 0) return new Response("Chat is off for operator screens", { status: 403 });
        const stub = e.CHAT_RELAY.get(e.CHAT_RELAY.idFromName(chatRelayKey(orgId, "production")));
        const doUrl = new URL("https://chat.internal/internal/display-ws");
        doUrl.searchParams.set("orgId", orgId);
        doUrl.searchParams.set("room", "production");
        doUrl.searchParams.set("displayExpiresAt", String(authority.expiresAt));
        doUrl.searchParams.set("kinds", kinds.join(","));
        const headers = new Headers(request.headers);
        headers.delete("cookie");
        headers.delete("authorization");
        headers.set("x-showpilot-internal-secret", e.BETTER_AUTH_SECRET);
        return stub.fetch(new Request(doUrl, { method: "GET", headers }));
      }
      const access = await getRelayAccess(request, orgId, e.DB);
      const guestToken = url.searchParams.get("guestToken");
      const guestPass = guestToken && e.KIOSK_SECRET ? await verifyCrewChatPass(guestToken, e.KIOSK_SECRET, e.DB) : null;
      const guestAllowed = Boolean(guestPass && guestPass.orgId === orgId && (subpath === "ws" || subpath === "upload" || subpath === "cancel-upload"));
      if (!canUse(access, "chat:access") && !guestAllowed) {
        return new Response("Unauthorized", { status: 401 });
      }
      const roomId = url.searchParams.get("room") ?? "production";
      if (subpath === "unread" && request.method === "GET") {
        if (!access.identity || !canUse(access, "chat:access")) return new Response("Unauthorized", { status: 401 });
        const userId = access.identity.userId;
        const indexed = await e.DB.prepare("SELECT DISTINCT roomId FROM chat_user_room WHERE orgId = ?")
          .bind(orgId).all<{ roomId: string }>();
        const rooms = new Set(["production", "planning"]);
        for (const row of indexed.results ?? []) {
          const parts = row.roomId.split(":");
          if (parts.length === 3 && parts[0] === "dm" && parts[1] < parts[2] && parts.slice(1).includes(userId)) {
            if (await canAccessChatRoom(row.roomId, access, orgId, e.DB, false)) rooms.add(row.roomId);
          }
        }
        let unread = 0;
        for (const room of rooms) {
          const stub = e.CHAT_RELAY.get(e.CHAT_RELAY.idFromName(chatRelayKey(orgId, room)));
          const response = await stub.fetch(`https://chat.internal/unread?orgId=${encodeURIComponent(orgId)}&room=${encodeURIComponent(room)}&userId=${encodeURIComponent(userId)}`);
          if (!response.ok) return new Response("Unread counts are temporarily unavailable", { status: 503 });
          const result = await response.json<{ unread: number }>();
          unread += result.unread;
        }
        return Response.json({ unread }, { headers: { "Cache-Control": "no-store" } });
      }
      if (!await canAccessChatRoom(roomId, access, orgId, e.DB, guestAllowed)) {
        return new Response("Forbidden", { status: 403 });
      }
      if (access.identity?.userId) {
        await e.DB.prepare(
          `INSERT INTO chat_user_room (userId, orgId, roomId, updatedAt)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(userId, orgId, roomId) DO UPDATE SET updatedAt = excluded.updatedAt`,
        ).bind(access.identity.userId, orgId, roomId, new Date().toISOString()).run();
      }
      if (subpath === "cancel-upload") {
        if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
        if (!e.BETTER_AUTH_SECRET) return new Response("Chat authority is not configured", { status: 503 });
        const expectedUserId = url.searchParams.get("expectedUserId");
        const validGuest = guestToken && guestPass?.orgId === orgId;
        if (!validGuest && (!expectedUserId || expectedUserId !== access.identity?.userId)) return new Response("The signed-in account changed. Return to the original account.", { status: 409 });
        const ownerId = validGuest ? await guestAttachmentOwnerId(guestToken) : access.identity?.userId;
        if (!ownerId) return new Response("Unable to establish file ownership", { status: 403 });
        const input = await readRequestJsonWithinLimit(request, 4096);
        if (!input.ok) return new Response("Invalid upload identity", { status: input.status });
        const spec = chatUploadSpecSchema.safeParse(input.value);
        if (!spec.success) return new Response("Invalid upload identity", { status: 400 });
        const relay = e.CHAT_RELAY.get(e.CHAT_RELAY.idFromName(chatRelayKey(orgId, roomId)));
        const relayUrl = new URL("https://chat.internal/internal/cancel-upload");
        relayUrl.search = new URLSearchParams({ orgId, room: roomId }).toString();
        return relay.fetch(relayUrl, { method: "POST", headers: { "Content-Type": "application/json", "x-showpilot-internal-secret": e.BETTER_AUTH_SECRET },
          body: JSON.stringify({ spec: spec.data, ownerId }) });
      }
      if (subpath === "upload" && request.method === "POST") {
        const expectedUserId = url.searchParams.get("expectedUserId");
        if (expectedUserId && expectedUserId !== access.identity?.userId) return new Response("The signed-in account changed. Return to the original account.", { status: 409 });
        const validGuest = Boolean(guestPass && guestPass.orgId === orgId);
        if (!canUse(access, "chat:access") && !validGuest) {
          return new Response("Unauthorized", { status: 401 });
        }
        if (contentLengthExceeds(request, 16 * 1024 * 1024)) {
          return new Response("Files must be 15 MB or smaller", { status: 413 });
        }
        let formData: FormData;
        try {
          formData = await request.formData();
        } catch {
          return new Response("Invalid upload. Choose the file again.", { status: 400 });
        }
        const file = formData.get("file");
        if (!(file instanceof File)) return new Response("Choose a file to upload", { status: 400 });
        const allowedTypes = new Set([
          "image/jpeg", "image/png", "image/webp", "image/gif", "image/avif",
          "application/pdf", "text/plain", "text/csv",
          "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        ]);
        if (!allowedTypes.has(file.type)) return new Response("This file type is not supported", { status: 415 });
        if (file.size > 15 * 1024 * 1024) return new Response("Files must be 15 MB or smaller", { status: 413 });
        const bytes = await file.arrayBuffer();
        const contentType = decideUploadContentType(file.type, new Uint8Array(bytes));
        if (!contentType) return new Response("This file type is not supported", { status: 415 });
        const fileId = crypto.randomUUID();
        const safeName = chatAttachmentName(file.name);
        const attachmentOwner = guestToken && validGuest ? await guestAttachmentOwnerId(guestToken) : access.identity?.userId;
        if (!attachmentOwner) return new Response("Unable to establish file ownership", { status: 403 });
        if (url.searchParams.has("uploadId") || url.searchParams.has("sha256")) {
          if (!validGuest && !expectedUserId) return new Response("Upload requires the original account identity", { status: 400 });
          const spec = chatUploadSpecSchema.safeParse({ uploadId: url.searchParams.get("uploadId"), sha256: url.searchParams.get("sha256"),
            name: url.searchParams.get("name") ?? safeName, mimeType: contentType, size: file.size });
          if (!spec.success) return new Response("Invalid upload identity. Choose the file again.", { status: 400 });
          try {
            return Response.json(await storeChatAttachment(e.STORAGE, { orgId, roomId, ownerId: attachmentOwner }, spec.data, bytes));
          } catch (error) {
            return new Response(error instanceof ChatAttachmentStorageError ? error.message : "Upload was not confirmed. Retry the original file.",
              { status: error instanceof ChatAttachmentStorageError ? error.status : 503 });
          }
        }
        await e.STORAGE.put(`orgs/${orgId}/chat/${fileId}/${safeName}`, bytes, {
          httpMetadata: { contentType },
          customMetadata: { uploadedBy: attachmentOwner, roomId },
        });
        return Response.json({
          id: fileId,
          name: safeName,
          url: `/api/chat-file/${encodeURIComponent(orgId)}/${fileId}/${encodeURIComponent(safeName)}`,
          mimeType: contentType,
          size: file.size,
        });
      }
			const id = e.CHAT_RELAY.idFromName(chatRelayKey(orgId, roomId));
      const stub = e.CHAT_RELAY.get(id);
      const doUrl = new URL(`https://chat.internal/${subpath}`);
      doUrl.searchParams.set("orgId", orgId);
      doUrl.searchParams.set("room", roomId);
      doUrl.searchParams.set("access", "write");
      if (subpath === "history") {
        for (const field of ["limit", "beforeTimestamp", "beforeId"]) {
          const value = url.searchParams.get(field);
          if (value !== null) doUrl.searchParams.set(field, value);
        }
      }
      if (guestAllowed && guestPass) {
        if (!e.BETTER_AUTH_SECRET) return new Response("Chat authority is not configured", { status: 503 });
        doUrl.pathname = "/internal/guest-ws";
        doUrl.searchParams.set("name", (url.searchParams.get("guestName") || "Guest crew").trim().slice(0, 60));
        doUrl.searchParams.set("role", "Guest");
        doUrl.searchParams.set("guestExpiresAt", String(guestPass.exp * 1000));
        if (guestToken) doUrl.searchParams.set("guestTokenHash", await chatPassDigest(guestToken));
        if (guestToken) doUrl.searchParams.set("attachmentOwnerId", await guestAttachmentOwnerId(guestToken));
      } else if (access.identity) {
        doUrl.searchParams.set("userId", access.identity.userId);
        doUrl.searchParams.set("name", access.identity.name);
        doUrl.searchParams.set("role", access.identity.role);
        if (access.identity.sessionId) {
          doUrl.searchParams.set("authUserId", access.identity.userId);
          doUrl.searchParams.set("authSessionId", access.identity.sessionId);
        }
      }
      if (subpath === "send" && request.method === "POST" && access.identity) {
        let body: Record<string, unknown>;
        const parsedBody = await readRequestJsonWithinLimit(request, 256_000);
        if (!parsedBody.ok) return new Response(parsedBody.status === 413 ? "Payload Too Large" : "Bad Request", { status: parsedBody.status });
        if (typeof parsedBody.value !== "object" || parsedBody.value === null || Array.isArray(parsedBody.value)) {
          return new Response("Bad Request", { status: 400 });
        }
        body = parsedBody.value as Record<string, unknown>;
        body.orgId = orgId;
        body.senderId = access.identity.userId;
        body.senderName = access.identity.name;
        body.senderRole = access.identity.role;
        return stub.fetch(new Request(doUrl.toString(), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }));
      }
      const relayRequest = new Request(doUrl.toString(), request);
      if (guestAllowed && guestPass && e.BETTER_AUTH_SECRET) {
        relayRequest.headers.set("x-showpilot-internal-secret", e.BETTER_AUTH_SECRET);
      }
      return stub.fetch(relayRequest);
    }

    if (url.pathname === "/api/user/profile" || url.pathname === "/api/user/profile/photo") {
      return handleAccountProfileRequest(request, e.STORAGE);
    }

    // Avatar upload — POST /api/user/avatar
    if (url.pathname === "/api/user/avatar" && request.method === "POST") {
      const session = await getAuth().api.getSession({ headers: request.headers });
      if (!session?.user.id) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }

      if (contentLengthExceeds(request, 3 * 1024 * 1024)) {
        return Response.json({ error: "Avatar must be smaller than 2 MB" }, { status: 413 });
      }
      let formData: FormData;
      try {
        formData = await request.formData();
      } catch {
        return Response.json({ error: "Invalid upload" }, { status: 400 });
      }
      const file = formData.get("file");
      if (!(file instanceof File) || file.type !== "image/jpeg" || file.size === 0) {
        return Response.json({ error: "Avatar must be a JPEG image" }, { status: 400 });
      }
      if (file.size > 2 * 1024 * 1024) {
        return Response.json({ error: "Avatar must be smaller than 2 MB" }, { status: 413 });
      }

      const arrayBuffer = await file.arrayBuffer();
      if (decideUploadContentType(file.type, new Uint8Array(arrayBuffer)) !== "image/jpeg") {
        return Response.json({ error: "Avatar must be a JPEG image" }, { status: 400 });
      }
      const key = `avatars/${session.user.id}.jpg`;
      await e.STORAGE.put(key, arrayBuffer, { httpMetadata: { contentType: "image/jpeg" } });
      const avatarPath = `/api/user/avatar/${session.user.id}.jpg?v=${Date.now()}`;
      return Response.json({ url: avatarPath });
    }

    // Avatar serve — GET /api/user/avatar/:userId.jpg
    const avatarServeMatch = url.pathname.match(/^\/api\/user\/avatar\/([^/]+\.jpg|[^/]+\/[a-f0-9]{64}\.jpg)$/);
    if (avatarServeMatch && request.method === "GET") {
      const obj = await e.STORAGE.get(`avatars/${avatarServeMatch[1]}`);
      if (!obj) return new Response("Not Found", { status: 404 });
      return new Response(obj.body, {
        headers: {
          "Content-Type": "image/jpeg",
          "Cache-Control": "private, max-age=86400",
        },
      });
    }

    const ltMatch = url.pathname.match(/^\/api\/lowerthirds\/([^/]+)\/(.+)$/);
    if (ltMatch) {
      const [, slugOrId, subpath] = ltMatch;
      if (!["ws", "current", "trigger", "clear", "queue"].includes(subpath)) return new Response("Not found", { status: 404 });
      const orgId = await resolveOrgId(slugOrId, e.DB, request);
      if (!orgId) return new Response("Organization not found", { status: 404 });
      const access = await getRelayAccess(request, orgId, e.DB);
      const isMutation = subpath !== "current" && subpath !== "ws";
      const canControl = canUse(access, "lowerthird:trigger");
      if (isMutation && !canControl) {
        return new Response("Unauthorized", { status: 401 });
      }
      const memberRead = canUse(access, ["lowerthird:view", "lowerthird:trigger"]);
      const displayAuthority = !isMutation && !memberRead ? await authenticateDisplayRequest(e.DB, request, orgId, "overlay", e.KIOSK_SECRET) : null;
      if (!isMutation && !memberRead && !displayAuthority) return new Response("Display pass required", { status: 401, headers: { "Cache-Control": "no-store" } });
      const id = e.LOWER_THIRDS_RELAY.idFromName(orgId);
      const stub = e.LOWER_THIRDS_RELAY.get(id);
      const doUrl = new URL(`https://lowerthirds.internal/${subpath}`);
      doUrl.searchParams.set("orgId", orgId);
      doUrl.searchParams.set("access", canControl ? "write" : "read");
      doUrl.searchParams.delete("authDisplayExpiresAt");
      if (displayAuthority) doUrl.searchParams.set("authDisplayExpiresAt", String(displayAuthority.expiresAt));
      if (access.identity) {
        doUrl.searchParams.set("authUserId", access.identity.userId);
        if (access.identity.sessionId) doUrl.searchParams.set("authSessionId", access.identity.sessionId);
      }
      return stub.fetch(new Request(doUrl.toString(), request));
    }

    // TanStack Start's handler reads env/ctx via `cloudflare:workers` itself;
    // its fetch only takes (request, options?).
    const response = await handler.fetch(request);
    return withRuntimeCacheHeaders(request, withApiCorsHeaders(request, response));
  },
  async scheduled(_controller: ScheduledController, e: Env): Promise<void> {
    await enqueueCronJobs(e);
  },
};

export default {
  queue: consumeCronQueue,
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))) ;
    const headers = new Headers(request.headers);
    headers.set("x-showpilot-csp-nonce", nonce);
    request = new Request(request, { headers });
    const bindings = env as Env;
    return withDatabaseRequest(request, bindings.DB, async () => {
      let response: Response;
      try {
        response = await appServer.fetch(request, env, ctx);
      } catch (cause) {
        if (!(cause instanceof AccessCheckUnavailableError)) throw cause;
        response = withApiCorsHeaders(request, accessCheckUnavailableResponse());
      }
      return withSecurityHeaders(request, response, nonce);
    });
  },
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    await appServer.scheduled(controller, env);
  },
};
