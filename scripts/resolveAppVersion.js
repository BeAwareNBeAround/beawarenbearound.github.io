import { execFileSync } from 'node:child_process';

function defaultExecGit(args, { cwd } = {}) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

/**
 * Resolve the embedded application version string at build time.
 *
 * Priority:
 * 1. Explicit `VITE_APP_VERSION` environment variable (trimmed, if non-empty).
 * 2. `git describe --tags --long --dirty --always` (includes tag + commit hash
 *    and `-dirty` for uncommitted local builds).
 * 3. `'unknown'` fallback if git metadata is unavailable.
 */
export function resolveAppVersion({
  env = process.env,
  execGit = defaultExecGit,
  cwd = process.cwd(),
} = {}) {
  const override = typeof env?.VITE_APP_VERSION === 'string' ? env.VITE_APP_VERSION.trim() : '';
  if (override) {
    return override;
  }

  try {
    const described = execGit(['describe', '--tags', '--long', '--dirty', '--always'], { cwd });
    const trimmed = typeof described === 'string' ? described.trim() : '';
    if (trimmed) {
      return trimmed;
    }
  } catch {
    // Fall through to safe fallback when git history or binary is unavailable.
  }

  return 'unknown';
}

/**
 * Resolve the embedded build timestamp at build time.
 *
 * Priority:
 * 1. Explicit `VITE_BUILD_TIMESTAMP` environment variable (trimmed, if non-empty).
 * 2. Current UTC ISO-8601 timestamp.
 */
export function resolveBuildTimestamp({
  env = process.env,
  now = () => new Date(),
} = {}) {
  const override = typeof env?.VITE_BUILD_TIMESTAMP === 'string' ? env.VITE_BUILD_TIMESTAMP.trim() : '';
  if (override) {
    return override;
  }
  return now().toISOString();
}
