import { previousReleaseRestored } from "./commit-stamp.mjs";

const endpoint = "https://app.showpilot.tech/api/health";
const expected = process.env.EXPECTED_COMMIT ?? "";
const liveCommit = process.env.PREVIOUS_LIVE_COMMIT ?? "";
let observed = {
  healthOk: false,
  healthStatus: undefined,
  healthCommit: undefined,
  body: undefined,
};

for (let attempt = 0; attempt < 12; attempt++) {
  try {
    const response = await fetch(`${endpoint}?release=${encodeURIComponent(expected)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) {
      const body = await response.json();
      observed = {
        healthOk: true,
        healthStatus: body?.status,
        healthCommit: body?.commit,
        body,
      };
      if (previousReleaseRestored({ ...observed, expectedCommit: expected, liveCommit })) break;
    }
  } catch (error) {
    console.log(`Health request failed: ${error.message}`);
  }
  await new Promise((resolve) => setTimeout(resolve, 5_000));
}

if (!previousReleaseRestored({ ...observed, expectedCommit: expected, liveCommit })) {
  console.error(`::error::Rollback did not restore commit ${expected}; received ${JSON.stringify(observed.body)}`);
  process.exit(1);
}
console.error("::error::Deploy was rolled back and verified; job failed for investigation.");
process.exit(1);
