import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { listSuccessfulDeployShas } from "./capture-previous-release.mjs";
import {
  previousReleaseRestored,
  resolveBuildCommitSha,
  resolvePreviousReleaseCommit,
  selectLiveWorkerVersion,
} from "./commit-stamp.mjs";

const SHA = "281c6462490ebf1beef7bf116bb648950e321747";
const NEWER = "b48baae531ac43b8cfc827c5873b2e450c8111ad";

test("production builds without VITE_COMMIT_SHA use Workers Builds, then git HEAD", () => {
  assert.equal(
    resolveBuildCommitSha({ WORKERS_CI_COMMIT_SHA: SHA }, { productionBuild: true, readGitHead: () => NEWER }),
    SHA,
  );
  assert.equal(
    resolveBuildCommitSha({}, { productionBuild: true, readGitHead: () => SHA }),
    SHA,
  );
  assert.equal(
    resolveBuildCommitSha({ VITE_COMMIT_SHA: NEWER, WORKERS_CI_COMMIT_SHA: SHA }, { productionBuild: true, readGitHead: () => SHA }),
    NEWER,
  );
  assert.equal(
    resolveBuildCommitSha({ GITHUB_SHA: NEWER }, { productionBuild: true, readGitHead: () => SHA }),
    SHA,
  );
});

test("local and non-production builds stay dev unless a real SHA is explicit", () => {
  assert.equal(resolveBuildCommitSha({}, { productionBuild: false, readGitHead: () => SHA }), "dev");
  assert.equal(resolveBuildCommitSha({ VITE_COMMIT_SHA: "dev" }, { productionBuild: true, readGitHead: () => "" }), "dev");
  assert.equal(resolveBuildCommitSha({ GITHUB_SHA: SHA }, { productionBuild: false, readGitHead: () => NEWER }), "dev");
  assert.equal(resolveBuildCommitSha({}, { productionBuild: true, readGitHead: () => "not-a-sha" }), "dev");
});

test("a dev live commit falls back to the last successful deploy SHA", () => {
  const resolved = resolvePreviousReleaseCommit({
    healthOk: true,
    healthStatus: "ok",
    healthCommit: "dev",
    successfulDeployShas: [SHA, NEWER],
  });
  assert.deepEqual(resolved, { ok: true, commit: SHA, liveCommit: "dev", usedFallback: true });
});

test("a real live SHA is kept and an unhealthy site still refuses", () => {
  assert.equal(
    resolvePreviousReleaseCommit({
      healthOk: true,
      healthStatus: "ok",
      healthCommit: SHA,
      successfulDeployShas: [NEWER],
    }).commit,
    SHA,
  );
  assert.equal(
    resolvePreviousReleaseCommit({
      healthOk: true,
      healthStatus: "ok",
      healthCommit: "dev",
      successfulDeployShas: ["dev", "short"],
    }).ok,
    false,
  );
  assert.equal(
    resolvePreviousReleaseCommit({
      healthOk: false,
      healthStatus: "ok",
      healthCommit: SHA,
      successfulDeployShas: [SHA],
    }).reason,
    "unhealthy",
  );
});

test("rollback accepts the previous SHA, or the previous dev label, and nothing else", () => {
  assert.equal(previousReleaseRestored({
    healthOk: true, healthStatus: "ok", healthCommit: SHA, expectedCommit: SHA, liveCommit: SHA,
  }), true);
  assert.equal(previousReleaseRestored({
    healthOk: true, healthStatus: "ok", healthCommit: "dev", expectedCommit: SHA, liveCommit: "dev",
  }), true);
  assert.equal(previousReleaseRestored({
    healthOk: true, healthStatus: "ok", healthCommit: "dev", expectedCommit: SHA, liveCommit: SHA,
  }), false);
  assert.equal(previousReleaseRestored({
    healthOk: true, healthStatus: "ok", healthCommit: NEWER, expectedCommit: SHA, liveCommit: "dev",
  }), false);
  assert.equal(previousReleaseRestored({
    healthOk: true, healthStatus: "ok", healthCommit: "dev", expectedCommit: SHA, liveCommit: "",
  }), false);
});

test("split traffic still refuses a rollback target", () => {
  assert.throws(
    () => selectLiveWorkerVersion([{ created_on: "2026-12-05T04:22:07Z", versions: [
      { version_id: "4981d3f8-1070-492b-879f-839141ad5729", percentage: 80 },
      { version_id: "ad2baa45-08dc-45dc-9286-b095555271b8", percentage: 20 },
    ] }]),
    /single previous live version/,
  );
  assert.equal(selectLiveWorkerVersion([]), "");
  assert.equal(
    selectLiveWorkerVersion([{ created_on: "2026-12-05T04:22:07Z", versions: [
      { version_id: "4981d3f8-1070-492b-879f-839141ad5729", percentage: 100 },
    ] }]),
    "4981d3f8-1070-492b-879f-839141ad5729",
  );
});

test("deploy fallback ignores the current run and non-SHAs", async () => {
  const calls = [];
  const shas = await listSuccessfulDeployShas({
    repository: "reydisse/showpilot",
    token: "test-token",
    currentRunId: "999",
    fetchImpl: async (url, init) => {
      calls.push({ url, authorization: init.headers.Authorization });
      return {
        ok: true,
        json: async () => ({
          workflow_runs: [
            { id: 999, head_branch: "main", head_sha: NEWER },
            { id: 1414, head_branch: "main", head_sha: SHA },
            { id: 1412, head_branch: "main", head_sha: "dev" },
            { id: 1411, head_branch: "feature", head_sha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
          ],
        }),
      };
    },
  });
  assert.deepEqual(shas, [SHA]);
  assert.match(calls[0].url, /event=workflow_run/);
  assert.equal(calls[0].authorization, "Bearer test-token");
});

test("the health stamp is a static Vite env read, not an optional chain Vite can miss", async () => {
  const server = await readFile(resolve(dirname(fileURLToPath(import.meta.url)), "../src/server.ts"), "utf8");
  assert.match(server, /import\.meta\.env\.VITE_COMMIT_SHA/);
  assert.doesNotMatch(server, /import\.meta\.env\?\.VITE_COMMIT_SHA/);
});
