import { describe, expect, test, vi } from 'vitest';
import { resolveAppVersion, resolveBuildTimestamp } from '../../scripts/resolveAppVersion';
import { formatBuildTimestamp, formatVersionClipboardText, getAppBuildInfo } from './appVersion';

describe('resolveAppVersion', () => {
  test('prefers trimmed VITE_APP_VERSION environment override over git describe', () => {
    const execGit = vi.fn(() => 'v0.8.1-0-g79498cb');
    const result = resolveAppVersion({
      env: { VITE_APP_VERSION: '  v1.2.3-custom  ' },
      execGit,
    });
    expect(result).toBe('v1.2.3-custom');
    expect(execGit).not.toHaveBeenCalled();
  });

  test('uses git describe --tags --long --dirty --always when env override is absent or blank', () => {
    const execGit = vi.fn(() => 'v0.8.1-3-gabcdef1-dirty\n');
    const result = resolveAppVersion({
      env: { VITE_APP_VERSION: '   ' },
      execGit,
      cwd: '/repo/webapp',
    });
    expect(result).toBe('v0.8.1-3-gabcdef1-dirty');
    expect(execGit).toHaveBeenCalledWith(
      ['describe', '--tags', '--long', '--dirty', '--always'],
      { cwd: '/repo/webapp' },
    );
  });

  test('falls back to unknown when git command fails and no env override is provided', () => {
    const execGit = vi.fn(() => {
      throw new Error('fatal: not a git repository');
    });
    expect(resolveAppVersion({ env: {}, execGit })).toBe('unknown');
  });

  test('falls back to unknown when git returns empty output', () => {
    const execGit = vi.fn(() => '   \n');
    expect(resolveAppVersion({ env: {}, execGit })).toBe('unknown');
  });
});

describe('resolveBuildTimestamp', () => {
  test('prefers trimmed VITE_BUILD_TIMESTAMP environment override', () => {
    const result = resolveBuildTimestamp({
      env: { VITE_BUILD_TIMESTAMP: ' 2026-12-03T09:00:00.000Z ' },
      now: () => new Date('2026-01-01T00:00:00.000Z'),
    });
    expect(result).toBe('2026-12-03T09:00:00.000Z');
  });

  test('defaults to ISO-8601 UTC string from current clock', () => {
    const result = resolveBuildTimestamp({
      env: {},
      now: () => new Date('2026-12-03T09:15:30.000Z'),
    });
    expect(result).toBe('2026-12-03T09:15:30.000Z');
  });
});

describe('appVersion runtime helpers', () => {
  test('getAppBuildInfo reads injected build constants with safe fallbacks', () => {
    const info = getAppBuildInfo({
      VITE_APP_VERSION: 'v0.8.1-0-g79498cb',
      VITE_BUILD_TIMESTAMP: '2026-12-03T09:15:30.000Z',
    });
    expect(info).toEqual({
      version: 'v0.8.1-0-g79498cb',
      buildTimestamp: '2026-12-03T09:15:30.000Z',
    });

    expect(getAppBuildInfo({})).toEqual({
      version: 'unknown',
      buildTimestamp: '',
    });
  });

  test('formatBuildTimestamp formats ISO timestamps cleanly in UTC and preserves unparseable values', () => {
    expect(formatBuildTimestamp('2026-12-03T09:15:30.000Z')).toBe('2026-12-03 09:15:30 UTC');
    expect(formatBuildTimestamp('custom-build-date')).toBe('custom-build-date');
    expect(formatBuildTimestamp('')).toBe('—');
  });

  test('formatVersionClipboardText builds a clean multi-line support snippet', () => {
    expect(
      formatVersionClipboardText({
        appName: 'EFHK Epilepsy Toolkit',
        version: 'v0.8.1-0-g79498cb',
        buildTimestamp: '2026-12-03T09:15:30.000Z',
      }),
    ).toBe('EFHK Epilepsy Toolkit\nVersion: v0.8.1-0-g79498cb\nBuilt: 2026-12-03T09:15:30.000Z');
  });
});
