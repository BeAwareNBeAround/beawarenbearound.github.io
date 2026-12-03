// Modular Google Identity Services (GIS) OAuth 2.0 token adapter (PLAN25 M33-001).
// Requests least-privilege non-sensitive `drive.appdata` scope and keeps tokens
// strictly in memory (~1 hr TTL with 60s expiry margin). Isolated behind a small
// adapter interface so an optional future OAuth token-broker can replace it in one file.
export const GOOGLE_DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
export const TOKEN_EXPIRY_BUFFER_MS = 60 * 1000;
export const GOOGLE_OAUTH_CLIENT_ID_RE = /^\d+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/;

export function isValidGoogleClientId(value) {
  return typeof value === 'string' && GOOGLE_OAUTH_CLIENT_ID_RE.test(value.trim());
}

export class GoogleAuthError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'GoogleAuthError';
    this.code = code;
    Object.assign(this, extra);
  }
}

export function getGoogleClientId() {
  const raw = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_GOOGLE_CLIENT_ID : '';
  return typeof raw === 'string' ? raw.trim() : '';
}

function defaultIsOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

let sharedScriptPromise = null;

function defaultLoadGisScript() {
  if (globalThis.google?.accounts?.oauth2) {
    return Promise.resolve(globalThis.google);
  }
  if (sharedScriptPromise) {
    return sharedScriptPromise;
  }
  sharedScriptPromise = new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      sharedScriptPromise = null;
      reject(new GoogleAuthError('SCRIPT_LOAD_FAILED', 'Document is unavailable to load GIS script'));
      return;
    }
    const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(globalThis.google), { once: true });
      existing.addEventListener('error', () => {
        sharedScriptPromise = null;
        reject(new GoogleAuthError('SCRIPT_LOAD_FAILED', 'Failed to load Google Identity Services'));
      }, { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (globalThis.google?.accounts?.oauth2) {
        resolve(globalThis.google);
      } else {
        sharedScriptPromise = null;
        reject(new GoogleAuthError('SCRIPT_LOAD_FAILED', 'Google Identity Services did not initialize'));
      }
    };
    script.onerror = () => {
      sharedScriptPromise = null;
      reject(new GoogleAuthError('SCRIPT_LOAD_FAILED', 'Failed to load Google Identity Services'));
    };
    document.head.appendChild(script);
  });
  return sharedScriptPromise;
}

export function createGoogleAuthAdapter({
  clientId = getGoogleClientId(),
  scope = GOOGLE_DRIVE_APPDATA_SCOPE,
  scriptLoader = defaultLoadGisScript,
  isOnline = defaultIsOnline,
  now = () => Date.now(),
} = {}) {
  let cachedToken = null;
  let loadedGis = null;

  function activeMock() {
    return globalThis.__BEAWARE_GOOGLE_AUTH_MOCK__ || null;
  }

  function isConfigured() {
    const mock = activeMock();
    if (mock && typeof mock.isConfigured === 'function') {
      return Boolean(mock.isConfigured());
    }
    return isValidGoogleClientId(clientId);
  }

  function getCachedToken() {
    const mock = activeMock();
    if (mock && typeof mock.getCachedToken === 'function') {
      return mock.getCachedToken();
    }
    if (!cachedToken) return null;
    if (cachedToken.expiresAt - now() < TOKEN_EXPIRY_BUFFER_MS) {
      cachedToken = null;
      return null;
    }
    return cachedToken;
  }

  function clearCachedToken() {
    const mock = activeMock();
    if (mock && typeof mock.clearCachedToken === 'function') {
      mock.clearCachedToken();
    }
    cachedToken = null;
  }

  async function ensureGisLoaded() {
    if (loadedGis?.accounts?.oauth2) return loadedGis;
    loadedGis = await scriptLoader();
    if (!loadedGis?.accounts?.oauth2) {
      loadedGis = null;
      throw new GoogleAuthError('SCRIPT_LOAD_FAILED', 'Google Identity Services unavailable');
    }
    return loadedGis;
  }

  async function requestAccessToken({ prompt = '' } = {}) {
    const mock = activeMock();
    if (mock && typeof mock.requestAccessToken === 'function') {
      if (!isOnline()) {
        throw new GoogleAuthError('OFFLINE', 'Cannot authenticate while offline');
      }
      const res = await mock.requestAccessToken({ prompt });
      cachedToken = res;
      return res;
    }

    if (!isConfigured()) {
      throw new GoogleAuthError('NOT_CONFIGURED', 'Google Drive sync is not configured in this build');
    }
    if (!isOnline()) {
      throw new GoogleAuthError('OFFLINE', 'Cannot authenticate while offline');
    }

    const gis = await ensureGisLoaded();

    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        fn(value);
      };

      const tokenClient = gis.accounts.oauth2.initTokenClient({
        client_id: clientId.trim(),
        scope,
        callback: (response) => {
          if (!response || response.error) {
            let errCode = 'TOKEN_ERROR';
            if (response?.error === 'access_denied') {
              errCode = 'ACCESS_DENIED';
            } else if (response?.error === 'invalid_client' || response?.error === 'unauthorized_client') {
              errCode = 'NOT_CONFIGURED';
            }
            finish(reject, new GoogleAuthError(errCode, response?.error_description || response?.error || 'Failed to acquire access token'));
            return;
          }
          if (!response.access_token) {
            finish(reject, new GoogleAuthError('TOKEN_ERROR', 'Google did not return an access token'));
            return;
          }
          const expiresInSec = Number(response.expires_in) || 3600;
          cachedToken = {
            accessToken: response.access_token,
            expiresAt: now() + expiresInSec * 1000,
          };
          finish(resolve, cachedToken);
        },
        error_callback: (err) => {
          const type = err?.type;
          if (type === 'popup_closed') {
            finish(reject, new GoogleAuthError('USER_CANCELLED', 'Sign-in popup was closed'));
          } else if (type === 'popup_failed_to_open') {
            finish(reject, new GoogleAuthError('POPUP_BLOCKED', 'Browser blocked the Google sign-in popup'));
          } else {
            finish(reject, new GoogleAuthError('TOKEN_ERROR', err?.message || 'Google sign-in failed'));
          }
        },
      });

      tokenClient.requestAccessToken({ prompt });
    });
  }

  async function revokeAndDisconnect() {
    const mock = activeMock();
    if (mock && typeof mock.revokeAndDisconnect === 'function') {
      cachedToken = null;
      await mock.revokeAndDisconnect();
      return;
    }
    const tokenToRevoke = cachedToken?.accessToken;
    cachedToken = null;
    if (!tokenToRevoke || !loadedGis?.accounts?.oauth2?.revoke) return;
    await new Promise((resolve) => {
      try {
        loadedGis.accounts.oauth2.revoke(tokenToRevoke, () => resolve());
      } catch {
        resolve();
      }
    });
  }

  return {
    isConfigured,
    getCachedToken,
    clearCachedToken,
    requestAccessToken,
    revokeAndDisconnect,
  };
}

export const googleAuth = createGoogleAuthAdapter();

export function isGoogleSyncConfigured() {
  return googleAuth.isConfigured();
}
