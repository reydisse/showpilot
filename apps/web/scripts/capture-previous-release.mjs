import { appendFile, readFile } from "node:fs/promises";

import {
  actionOutputToken,
  isCommitSha,
  resolvePreviousReleaseCommit,
  selectLiveWorkerVersion,
} from "./commit-stamp.mjs";

const HEALTH_URL = "https://app.showpilot.tech/api/health";

export async function listSuccessfulDeployShas({
  repository = process.env.GITHUB_REPOSITORY,
  token = process.env.GITHUB_TOKEN,
  currentRunId = process.env.GITHUB_RUN_ID,
  fetchImpl = fetch,
} = {}) {
  if (!repository || !token) {
    throw new Error("Cannot list successful deploy runs; refusing deployment");
  }
  const url = `https://api.github.com/repos/${repository}/actions/workflows/deploy.yml/runs?status=success&branch=main&event=workflow_run&per_page=20`;
  const response = await fetchImpl(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  if (!response.ok) {
    throw new Error(`Cannot list successful deploy runs (${response.status}); refusing deployment`);
  }
  const body = await response.json();
  return (body.workflow_runs ?? [])
    .filter((run) => String(run.id) !== String(currentRunId ?? "") && run.head_branch === "main")
    .map((run) => run.head_sha)
    .filter((sha) => isCommitSha(sha));
}

async function main() {
  const deploymentsPath = process.argv[2];
  if (!deploymentsPath) throw new Error("Usage: capture-previous-release.mjs <deployments.json>");
  const deployments = JSON.parse(await readFile(deploymentsPath, "utf8"));
  const version = selectLiveWorkerVersion(deployments);
  let commit = "";
  let liveCommit = "";
  if (version) {
    const response = await fetch(HEALTH_URL, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const health = await response.json().catch(() => null);
    const needsFallback = !(response.ok && health?.status === "ok" && isCommitSha(health?.commit));
    const successfulDeployShas = needsFallback ? await listSuccessfulDeployShas() : [];
    const resolved = resolvePreviousReleaseCommit({
      healthOk: response.ok && health !== null,
      healthStatus: health?.status,
      healthCommit: health?.commit,
      successfulDeployShas,
    });
    if (!resolved.ok) {
      throw new Error(
        resolved.reason === "no-fallback"
          ? "Live commit is not a SHA and no successful deploy SHA is available; refusing deployment"
          : "Cannot capture previous healthy commit; refusing deployment",
      );
    }
    commit = resolved.commit;
    liveCommit = resolved.liveCommit;
    if (resolved.usedFallback) {
      console.log(`Live health commit is ${JSON.stringify(health?.commit)}; using last successful deploy ${commit} for rollback.`);
    }
  }
  const output = [
    `version=${actionOutputToken(version)}`,
    `commit=${actionOutputToken(commit)}`,
    `live_commit=${actionOutputToken(liveCommit)}`,
    "",
  ].join("\n");
  if (!process.env.GITHUB_OUTPUT) throw new Error("GITHUB_OUTPUT is not set");
  await appendFile(process.env.GITHUB_OUTPUT, output);
}

if (process.argv[1] && process.argv[1].endsWith("capture-previous-release.mjs")) {
  await main();
}
