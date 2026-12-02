const ACTION_AUDIO = { 1: 'track1', 2: 'track2', 3: 'track3', 4: 'track4' };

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
