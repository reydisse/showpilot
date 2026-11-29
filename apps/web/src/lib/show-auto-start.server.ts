import { rundownRelayKey } from "./rundown-relay-key";
import { AUTO_START_SETTING_KEY, shouldArm } from "./show-auto-start";

interface ArmEnv {
  DB: D1Database;
  RUNDOWN_RELAY?: { getByName(name: string): { fetch(request: Request): Promise<Response> } };
  BETTER_AUTH_SECRET?: string;
}

const dayMs = 24 * 3_600_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Cron (every 5 minutes): arm the relay of each show that starts within the next
 * 15 minutes in an org with "Start the show automatically" on. The relay keeps a
 * Durable Object alarm for the exact start time and re-checks everything then.
 */
export async function armDueAutoStarts(env: ArmEnv, now = Date.now()): Promise<{ armed: number; failed: number }> {
  if (!env.RUNDOWN_RELAY || !env.BETTER_AUTH_SECRET) return { armed: 0, failed: 0 };
  // Service dates are local to each org, so look one day either side and filter by the instant.
  const rows = await env.DB.prepare(
    `SELECT r.id, r.orgId, r.serviceDate, r.scheduledStartTime FROM rundown r
       JOIN app_setting s ON s.orgId = r.orgId AND s.key = ? AND s.value = 'true'
      WHERE r.scheduledStartTime IS NOT NULL AND r.serviceDate BETWEEN ? AND ?`,
  ).bind(AUTO_START_SETTING_KEY, isoDay(now - dayMs), isoDay(now + dayMs))
    .all<{ id: string; orgId: string; serviceDate: string; scheduledStartTime: string | number }>();
  let armed = 0;
  let failed = 0;
  for (const row of rows.results ?? []) {
    const start = toIso(row.scheduledStartTime);
    if (shouldArm(start, now) === null) continue;
    const relay = env.RUNDOWN_RELAY.getByName(rundownRelayKey(row.orgId, row.serviceDate, row.serviceDate, row.id));
    const url = new URL("https://rundown.internal/internal/arm-auto-start");
    url.searchParams.set("orgId", row.orgId);
    try {
      const response = await relay.fetch(new Request(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-showpilot-internal-secret": env.BETTER_AUTH_SECRET },
        body: JSON.stringify({ showId: row.id, serviceDate: row.serviceDate }),
      }));
      if (response.ok) armed += 1;
      else failed += 1;
    } catch {
      failed += 1;
    }
  }
  if (failed > 0) throw new Error(`Could not arm ${failed} show auto-start${failed === 1 ? "" : "s"}.`);
  return { armed, failed };
}

/** D1 stores Prisma DateTimes as ISO text, epoch ms, or SQLite "YYYY-MM-DD HH:MM:SS" (UTC). */
export function toIso(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? new Date(value).toISOString() : null;
  const text = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(value) ? `${value.replace(" ", "T")}Z` : value;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}
