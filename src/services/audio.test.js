import { afterEach, expect, test, vi } from 'vitest';
import {
  canLookupCachedAudio,
  getActionAudioSource,
  getCachedAudioBlobUrl,
  isRecoverableMediaError,
  resetCachedAudioBlobUrls,
} from './audio';

afterEach(() => {
  resetCachedAudioBlobUrls();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('getActionAudioSource resolves the exact recording path for every action and locale', () => {
  const expectedNames = { 1: 'track1', 2: 'track2', 3: 'track3', 4: 'track4' };

  for (const [id, name] of Object.entries(expectedNames)) {
    for (const locale of ['zh-HK', 'zh-CN', 'en']) {
      expect(getActionAudioSource(Number(id), locale)).toBe(`/resources/${name}-${locale}.mp3`);
    }
  }

  // Asset names are generic track ids, independent of any slogan wording.
  expect(getActionAudioSource(2, 'en')).toBe('/resources/track2-en.mp3');
  // Resolving from a nested route with trailing slash (e.g. /emergency/) must still point to /resources/.
  expect(new URL(getActionAudioSource(1, 'zh-HK'), 'https://example.test/emergency/').pathname).toBe('/resources/track1-zh-HK.mp3');
  // Subpath BASE_URL deployments preserve the configured prefix.
  expect(getActionAudioSource(1, 'zh-HK', '/beaware/')).toBe('/beaware/resources/track1-zh-HK.mp3');
});

test('getActionAudioSource returns null for unknown ids without creating media', () => {
  for (const invalidId of [0, 5, -1]) {
    expect(getActionAudioSource(invalidId, 'en')).toBeNull();
  }

  expect(window.MockAudioInstances).toHaveLength(0);
});

test('getCachedAudioBlobUrl matches revisioned precache entries and memoizes blob URLs', async () => {
  expect(canLookupCachedAudio()).toBe(false);
  expect(await getCachedAudioBlobUrl('/resources/track1-zh-HK.mp3')).toBeNull();

  const fakeBlob = new Blob(['mp3-bytes'], { type: 'audio/mpeg' });
  const match = vi.fn(async (req, opts) => {
    if (req === '/resources/track1-zh-HK.mp3' && opts?.ignoreSearch) {
      return { ok: true, blob: async () => fakeBlob };
    }
    if (req === '/resources/track2-zh-HK.mp3') {
      return { ok: false, blob: async () => fakeBlob };
    }
    return undefined;
  });
  const createObjectURL = vi.fn(() => 'blob:http://localhost/track1');
  const revokeObjectURL = vi.fn();

  vi.stubGlobal('caches', { match });
  vi.spyOn(URL, 'createObjectURL').mockImplementation(createObjectURL);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revokeObjectURL);

  expect(canLookupCachedAudio()).toBe(true);

  const first = await getCachedAudioBlobUrl('/resources/track1-zh-HK.mp3');
  const second = await getCachedAudioBlobUrl('/resources/track1-zh-HK.mp3');
  expect(first).toBe('blob:http://localhost/track1');
  expect(second).toBe(first);
  expect(match).toHaveBeenCalledTimes(1);
  expect(match).toHaveBeenCalledWith('/resources/track1-zh-HK.mp3', { ignoreSearch: true });
  expect(createObjectURL).toHaveBeenCalledTimes(1);

  expect(await getCachedAudioBlobUrl('/resources/track2-zh-HK.mp3')).toBeNull();
  expect(await getCachedAudioBlobUrl('/resources/track3-zh-HK.mp3')).toBeNull();

  resetCachedAudioBlobUrls();
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/track1');

  expect(isRecoverableMediaError({ error: { code: 2 } })).toBe(true);
  expect(isRecoverableMediaError({ error: { code: 4 } })).toBe(true);
  expect(isRecoverableMediaError({ error: { code: 3 } })).toBe(false);
  expect(isRecoverableMediaError({})).toBe(false);
  expect(isRecoverableMediaError({}, { name: 'NotSupportedError' })).toBe(true);
  expect(isRecoverableMediaError({}, { name: 'NotAllowedError' })).toBe(false);
});
