function readEnvString(env, key) {
  const raw = env?.[key];
  return typeof raw === 'string' ? raw.trim() : '';
}

export function getAppBuildInfo(env = import.meta.env) {
  const version = readEnvString(env, 'VITE_APP_VERSION') || 'unknown';
  const buildTimestamp = readEnvString(env, 'VITE_BUILD_TIMESTAMP');
  return { version, buildTimestamp };
}

export function formatBuildTimestamp(rawTimestamp) {
  const trimmed = typeof rawTimestamp === 'string' ? rawTimestamp.trim() : '';
  if (!trimmed) {
    return '—';
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed;
  }
  const iso = parsed.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

export function formatVersionClipboardText({ appName, version, buildTimestamp }) {
  const lines = [appName, `Version: ${version}`];
  if (buildTimestamp) {
    lines.push(`Built: ${buildTimestamp}`);
  }
  return lines.join('\n');
}
