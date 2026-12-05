export function resolveBuildCommitSha(
  env: NodeJS.ProcessEnv,
  options?: { productionBuild?: boolean; readGitHead?: () => string },
): string;
