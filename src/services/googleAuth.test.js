import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GOOGLE_DRIVE_APPDATA_SCOPE,
  GoogleAuthError,
  TOKEN_EXPIRY_BUFFER_MS,
  createGoogleAuthAdapter,
  isValidGoogleClientId,
} from './googleAuth';

const VALID_CLIENT_ID = '123456789012-abc123def456.apps.googleusercontent.com';

describe('googleAuth adapter (PLAN25 M33-001)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    delete globalThis.__BEAWARE_GOOGLE_AUTH_MOCK__;
  });

  it('reports unconfigured and rejects with NOT_CONFIGURED when clientId is blank or malformed/placeholder', async () => {
    expect(isValidGoogleClientId('')).toBe(false);
    expect(isValidGoogleClientId('preview-placeholder.apps.googleusercontent.com')).toBe(false);
    expect(isValidGoogleClientId('not-a-client-id')).toBe(false);
    expect(isValidGoogleClientId(VALID_CLIENT_ID)).toBe(true);

    for (const badId of ['', '   ', 'preview-placeholder.apps.googleusercontent.com']) {
      const auth = createGoogleAuthAdapter({ clientId: badId });
      expect(auth.isConfigured()).toBe(false);
      expect(auth.getCachedToken()).toBeNull();
      await expect(auth.requestAccessToken()).rejects.toSatisfy(
        (err) => err instanceof GoogleAuthError && err.code === 'NOT_CONFIGURED',
      );
    }
  });

  it('rejects cleanly with OFFLINE when navigator is offline', async () => {
    const auth = createGoogleAuthAdapter({
      clientId: VALID_CLIENT_ID,
      isOnline: () => false,
    });
    expect(auth.isConfigured()).toBe(true);
    await expect(auth.requestAccessToken()).rejects.toSatisfy(
      (err) => err instanceof GoogleAuthError && err.code === 'OFFLINE',
    );
  });

  it('lazily loads GIS script once, caches token with 60s expiry margin, and revokes cleanly', async () => {
    let nowMs = 1_000_000;
    const revoke = vi.fn((_token, done) => done?.());
    let capturedConfig = null;
    const requestAccessTokenSpy = vi.fn(() => {
      capturedConfig.callback({ access_token: 'tok-abc', expires_in: 3600 });
    });
    const fakeGis = {
      accounts: {
        oauth2: {
          initTokenClient: vi.fn((cfg) => {
            capturedConfig = cfg;
            return { requestAccessToken: requestAccessTokenSpy };
          }),
          revoke,
        },
      },
    };
    const scriptLoader = vi.fn(async () => fakeGis);

    const auth = createGoogleAuthAdapter({
      clientId: VALID_CLIENT_ID,
      scriptLoader,
      isOnline: () => true,
      now: () => nowMs,
    });

    const token = await auth.requestAccessToken({ prompt: 'select_account' });
    expect(token).toEqual({
      accessToken: 'tok-abc',
      expiresAt: nowMs + 3600 * 1000,
    });
    expect(scriptLoader).toHaveBeenCalledTimes(1);
    expect(fakeGis.accounts.oauth2.initTokenClient).toHaveBeenCalledWith(expect.objectContaining({
      client_id: VALID_CLIENT_ID,
      scope: GOOGLE_DRIVE_APPDATA_SCOPE,
    }));
    expect(requestAccessTokenSpy).toHaveBeenCalledWith({ prompt: 'select_account' });
    expect(auth.getCachedToken()).toEqual(token);

    // Within 60s expiry margin -> getCachedToken returns null
    nowMs += 3600 * 1000 - TOKEN_EXPIRY_BUFFER_MS + 1;
    expect(auth.getCachedToken()).toBeNull();

    // Second request reuses loaded GIS without reloading script
    nowMs = 2_000_000;
    await auth.requestAccessToken();
    expect(scriptLoader).toHaveBeenCalledTimes(1);

    await auth.revokeAndDisconnect();
    expect(revoke).toHaveBeenCalledWith('tok-abc', expect.any(Function));
    expect(auth.getCachedToken()).toBeNull();
  });

  it('maps GIS popup_closed, popup_failed_to_open, access_denied, and invalid_client errors to typed GoogleAuthError codes', async () => {
    const makeAdapter = (trigger) => createGoogleAuthAdapter({
      clientId: VALID_CLIENT_ID,
      isOnline: () => true,
      scriptLoader: async () => ({
        accounts: {
          oauth2: {
            initTokenClient: (cfg) => ({
              requestAccessToken: () => trigger(cfg),
            }),
            revoke: vi.fn(),
          },
        },
      }),
    });

    await expect(
      makeAdapter((cfg) => cfg.error_callback({ type: 'popup_closed' })).requestAccessToken(),
    ).rejects.toMatchObject({ code: 'USER_CANCELLED' });

    await expect(
      makeAdapter((cfg) => cfg.error_callback({ type: 'popup_failed_to_open' })).requestAccessToken(),
    ).rejects.toMatchObject({ code: 'POPUP_BLOCKED' });

    await expect(
      makeAdapter((cfg) => cfg.callback({ error: 'access_denied' })).requestAccessToken(),
    ).rejects.toMatchObject({ code: 'ACCESS_DENIED' });

    await expect(
      makeAdapter((cfg) => cfg.callback({ error: 'invalid_client' })).requestAccessToken(),
    ).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });
});
