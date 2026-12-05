import { execFileSync } from "node:child_process";

/** Full git SHA. Short SHAs and the local "dev" label are not deploy identities. */
export const COMMIT_SHA_PATTERN = /^[a-f0-9]{40}$/;

export function isCommitSha(value) {
  return typeof value === "string" && COMMIT_SHA_PATTERN.test(value);
}

export function readGitHead() {
  try {
    // cwd, not import.meta.url: Vite bundles this file into a temp config,
    // and git still sees the checkout the build was started from.
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: process.cwd(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

/**
 * SHA baked into a production Worker.
 *
 * deploy.yml sets VITE_COMMIT_SHA to the commit CI validated. Workers Builds
 * does not, and its deploy can land after the GitHub deploy; it does set
 * WORKERS_CI_COMMIT_SHA and clones that commit. GITHUB_SHA is intentionally
 * unused: on a workflow_run it is the default-branch tip, which can move
 * past the commit being deployed.
 *
 * Anything that is not a production build stays "dev", including `vite dev`.
 */
export function resolveBuildCommitSha(env, { productionBuild = false, readGitHead: readHead = readGitHead } = {}) {
  const explicit = typeof env.VITE_COMMIT_SHA === "string" ? env.VITE_COMMIT_SHA.trim() : "";
  if (isCommitSha(explicit)) return explicit;
  const workersBuild = typeof env.WORKERS_CI_COMMIT_SHA === "string" ? env.WORKERS_CI_COMMIT_SHA.trim() : "";
  if (isCommitSha(workersBuild)) return workersBuild;
  if (!productionBuild) return "dev";
  const gitHead = readHead();
  return isCommitSha(gitHead) ? gitHead : "dev";
}

/**
 * The single Worker version currently receiving traffic, for rollback.
 * An empty deployment list is a first deploy. Split or partial traffic refuses.
 */
export function selectLiveWorkerVersion(deployments) {
  if (!Array.isArray(deployments)) {
    throw new Error("Cannot capture a single previous live version; refusing deployment");
  }
  const latest = deployments
    .slice()
    .sort((a, b) => String(a?.created_on ?? "").localeCompare(String(b?.created_on ?? "")))
    .at(-1);
  const versions = latest?.versions ?? [];
  const live = versions[0];
  if (
    latest &&
    (versions.length !== 1 || live?.percentage !== 100 || !isVersionId(live?.version_id))
  ) {
    throw new Error("Cannot capture a single previous live version; refusing deployment");
  }
  return live?.version_id ?? "";
}

function isVersionId(value) {
  return typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);
}

/**
 * Previous release identity for rollback.
 * A real health SHA is kept. "dev" (or any other non-SHA) falls back to the
 * newest successful Deploy run so one bad stamp cannot block the next ship.
 * The site still has to be healthy, and split traffic is rejected earlier.
 */
export function resolvePreviousReleaseCommit({
  healthOk,
  healthStatus,
  healthCommit,
  successfulDeployShas,
}) {
  if (!healthOk || healthStatus !== "ok") {
    return { ok: false, reason: "unhealthy" };
  }
  if (isCommitSha(healthCommit)) {
    return { ok: true, commit: healthCommit, liveCommit: healthCommit, usedFallback: false };
  }
  const fallback = (successfulDeployShas ?? []).find((sha) => isCommitSha(sha));
  if (!fallback) return { ok: false, reason: "no-fallback" };
  const liveCommit = typeof healthCommit === "string" ? healthCommit : "";
  return { ok: true, commit: fallback, liveCommit, usedFallback: true };
}

/**
 * After wrangler rollback, confirm the previous deployment is serving.
 * A previously real SHA must come back exactly. A previous "dev" stamp is
 * confirmed by that same label, because the fallback SHA was never in the
 * bundle. A different SHA still fails.
 */
export function previousReleaseRestored({
  healthOk,
  healthStatus,
  healthCommit,
  expectedCommit,
  liveCommit,
}) {
  if (!healthOk || healthStatus !== "ok") return false;
  if (healthCommit === expectedCommit && isCommitSha(expectedCommit)) return true;
  if (!isCommitSha(liveCommit) && liveCommit !== "" && healthCommit === liveCommit) return true;
  return false;
}

/** GitHub Actions output values are a single line. Reject anything else. */
export function actionOutputToken(value) {
  return typeof value === "string" && /^[A-Za-z0-9._:-]{0,80}$/.test(value) ? value : "";
}
