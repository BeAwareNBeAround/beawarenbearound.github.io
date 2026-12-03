const ACTION_AUDIO = { 1: 'track1', 2: 'track2', 3: 'track3', 4: 'track4' };

// Memoized blob: URLs created only when falling back to Cache Storage directly
// (e.g. when a Hard Reload bypassed the Service Worker while offline).
const cachedBlobUrls = new Map();

// Single source of truth for action-recording paths (resolved from BASE_URL so
// nested routes with trailing slashes like /emergency/ still hit the precached
// /resources/ files; assets are named track<id>-<locale>.mp3 so filenames carry
// no slogan wording).
export function getActionAudioSource(id, locale, baseUrl = import.meta.env.BASE_URL) {
  const name = ACTION_AUDIO[id];
  if (!name) return null;
  const normalizedBase = !baseUrl || baseUrl === '.' || baseUrl === './'
    ? '/'
    : baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${normalizedBase}resources/${name}-${locale}.mp3`;
}

export function canLookupCachedAudio() {
  return (
    typeof caches !== 'undefined'
    && typeof caches.match === 'function'
    && typeof URL !== 'undefined'
    && typeof URL.createObjectURL === 'function'
  );
}

// Network/load failures on HTMLMediaElement report MediaError codes
// MEDIA_ERR_NETWORK (2) or MEDIA_ERR_SRC_NOT_SUPPORTED (4), and play()
// rejects with NotSupportedError. Only those recoverable load errors should
// trigger a direct Cache Storage fallback (not autoplay NotAllowedError,
// decode errors, or synthetic test errors without MediaError).
export function isRecoverableMediaError(audio, playError = null) {
  const code = audio?.error?.code;
  if (code === 2 || code === 4) return true;
  if (playError?.name === 'NotSupportedError') return true;
  return false;
}

export async function getCachedAudioBlobUrl(source) {
  if (!source || source.startsWith('blob:') || !canLookupCachedAudio()) return null;
  if (cachedBlobUrls.has(source)) return cachedBlobUrls.get(source);
  try {
    // Workbox precache keys include ?__WB_REVISION__=..., so ignoreSearch is required.
    const response = await caches.match(source, { ignoreSearch: true });
    if (!response || !response.ok) return null;
    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    cachedBlobUrls.set(source, blobUrl);
    return blobUrl;
  } catch {
    return null;
  }
}

export function resetCachedAudioBlobUrls() {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    for (const blobUrl of cachedBlobUrls.values()) {
      URL.revokeObjectURL(blobUrl);
    }
  }
  cachedBlobUrls.clear();
}
