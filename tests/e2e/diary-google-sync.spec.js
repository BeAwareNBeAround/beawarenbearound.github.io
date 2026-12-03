import { expect, test } from '@playwright/test';
import { mockCounterRoute } from './mock-counter.js';
import { seedDiaryEntries, seedMedications } from './diary-db.js';

function createMockDriveServer() {
  let seq = 0;
  const files = new Map();

  function parseMultipartUpload(rawBuffer, contentType) {
    const match = /boundary=([^;\s]+)/i.exec(contentType || '');
    if (!match) throw new Error(`Missing multipart boundary in ${contentType}`);
    const boundary = `--${match[1]}`;
    const latin1 = rawBuffer.toString('latin1');
    const parts = latin1.split(boundary).slice(1, -1);
    const metaPart = parts[0];
    const bodyPart = parts[1];

    const metaSep = metaPart.indexOf('\r\n\r\n');
    const metadata = JSON.parse(Buffer.from(metaPart.slice(metaSep + 4).replace(/\r\n$/, ''), 'latin1').toString('utf8'));

    const bodySep = bodyPart.indexOf('\r\n\r\n');
    const binarySlice = bodyPart.slice(bodySep + 4).replace(/\r\n$/, '');
    const bytes = Buffer.from(binarySlice, 'latin1');
    return { metadata, bytes };
  }

  async function attachToContext(context) {
    await context.route('https://www.googleapis.com/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const method = req.method();

      // List snapshots
      if (method === 'GET' && url.pathname === '/drive/v3/files') {
        const list = [...files.values()].map((f) => f.meta);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ files: list }),
        });
        return;
      }

      // Download snapshot
      if (method === 'GET' && url.pathname.startsWith('/drive/v3/files/') && url.searchParams.get('alt') === 'media') {
        const id = decodeURIComponent(url.pathname.split('/').pop());
        const item = files.get(id);
        if (!item) {
          await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { message: 'Not found' } }) });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: item.meta.mimeType || 'application/octet-stream',
          body: item.bytes,
        });
        return;
      }

      // Delete snapshot
      if (method === 'DELETE' && url.pathname.startsWith('/drive/v3/files/')) {
        const id = decodeURIComponent(url.pathname.split('/').pop());
        const existed = files.delete(id);
        await route.fulfill({ status: existed ? 204 : 404 });
        return;
      }

      // Multipart upload snapshot
      if (method === 'POST' && url.pathname === '/upload/drive/v3/files') {
        const raw = req.postDataBuffer();
        const { metadata, bytes } = parseMultipartUpload(raw, req.headers()['content-type']);
        seq += 1;
        const id = `drive_file_${String(seq).padStart(3, '0')}`;
        const now = new Date().toISOString();
        const meta = {
          id,
          name: metadata.name,
          mimeType: metadata.mimeType,
          size: String(bytes.byteLength),
          createdTime: now,
          modifiedTime: now,
          appProperties: metadata.appProperties || {},
        };
        files.set(id, { meta, bytes });
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(meta),
        });
        return;
      }

      await route.fulfill({ status: 404 });
    });
  }

  return { files, attachToContext };
}

async function installMockGoogleAuth(context, { tokenValid = true } = {}) {
  await context.addInitScript(({ initialValid }) => {
    // Keep navigator.onLine deterministic even in offline/sandboxed CI environments.
    let fakeOnline = true;
    Object.defineProperty(Navigator.prototype, 'onLine', {
      configurable: true,
      get: () => fakeOnline,
    });
    let token = initialValid ? { accessToken: 'e2e-mock-token', expiresAt: Date.now() + 3600_000 } : null;
    globalThis.__BEAWARE_GOOGLE_AUTH_MOCK__ = {
      isConfigured: () => true,
      getCachedToken: () => token,
      clearCachedToken: () => { token = null; },
      requestAccessToken: async () => {
        token = { accessToken: 'e2e-mock-token', expiresAt: Date.now() + 3600_000 };
        return token;
      },
      revokeAndDisconnect: async () => { token = null; },
      __expireToken: () => { token = null; },
      __setOnline: (flag) => {
        fakeOnline = Boolean(flag);
        window.dispatchEvent(new Event(fakeOnline ? 'online' : 'offline'));
      },
    };
  }, { initialValid: tokenValid });
}

test.describe('Google Drive two-way diary sync & encryption (PLAN25 M34)', () => {
  test('shows administrator notice dialog instead of opening Google error when sync is not configured', async ({ page }) => {
    mockCounterRoute(page);
    await page.goto('/diary');

    const connectBtn = page.getByRole('button', { name: '☁️ 連接 Google 雲端硬碟同步' });
    await expect(connectBtn).toBeVisible();

    let popupOpened = false;
    page.on('popup', () => { popupOpened = true; });

    await connectBtn.click();
    const dialog = page.getByRole('dialog', { name: 'Google 雲端硬碟同步尚未設定' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('網站管理員');
    expect(popupOpened).toBe(false);

    await dialog.getByRole('button', { name: '知道了' }).click();
    await expect(dialog).toBeHidden();
  });

  test('connects Google Drive on Device A, restores on fresh Device B, and converges two-device conflicts', async ({ browser }) => {
    const drive = createMockDriveServer();

    const ctxA = await browser.newContext();
    await installMockGoogleAuth(ctxA, { tokenValid: false });
    await drive.attachToContext(ctxA);
    const pageA = await ctxA.newPage();
    mockCounterRoute(pageA);

    await pageA.goto('/diary');
    await seedDiaryEntries(pageA, [
      {
        id: 'sync-entry-1',
        type: 'seizure',
        time: '2026-09-14T09:00',
        createdAt: '2026-09-14T09:00:00.000Z',
        updatedAt: '2026-09-14T09:00:00.000Z',
        data: { severity: 'minor', pattern: 'single', clusterCount: 2, auras: [], triggers: [], notes: 'Initial note' },
      },
    ]);
    await seedMedications(pageA, [
      {
        id: 'sync-med-1',
        name: 'Keppra',
        scheduleType: 'scheduled',
        frequency: 'QD',
        slots: [{ slot: 'morning', dose: '500', time: '08:00' }],
        startDate: '2026-09-01',
        endDate: null,
        status: 'active',
        createdAt: '2026-09-01T00:00:00.000Z',
        updatedAt: '2026-09-01T00:00:00.000Z',
      },
    ]);
    await pageA.reload();
    await expect(pageA.locator('.recent-entries-list .recent-entry-card')).toHaveCount(1);

    // Device A connects Google Drive -> uploads snapshot #1
    await pageA.getByRole('button', { name: '☁️ 連接 Google 雲端硬碟同步' }).click();
    await expect(pageA.locator('.cloud-sync-status-pill')).toContainText('已同步');
    expect(drive.files.size).toBe(1);

    // Fresh Device B connects -> restores without overwriting Drive
    const ctxB = await browser.newContext();
    await installMockGoogleAuth(ctxB);
    await drive.attachToContext(ctxB);
    const pageB = await ctxB.newPage();
    mockCounterRoute(pageB);

    await pageB.goto('/diary');
    await expect(pageB.locator('.recent-entries-list .recent-entry-card')).toHaveCount(0);
    await pageB.getByRole('button', { name: '☁️ 連接 Google 雲端硬碟同步' }).click();
    await expect(pageB.locator('.recent-entries-list .recent-entry-card')).toHaveCount(1);
    expect(drive.files.size).toBe(1);

    // Create a true conflict: both Device A and Device B edit sync-entry-1 while disconnected from each other
    await seedDiaryEntries(pageA, [
      {
        id: 'sync-entry-1',
        type: 'seizure',
        time: '2026-09-14T09:00',
        createdAt: '2026-09-14T09:00:00.000Z',
        updatedAt: '2026-09-14T10:00:00.000Z',
        data: { severity: 'major', pattern: 'single', clusterCount: 2, auras: [], triggers: [], notes: 'Edited on Device A' },
      },
    ]);
    await pageA.getByRole('button', { name: /🔄 立即同步/ }).click();
    await expect(pageA.locator('.cloud-sync-status-pill')).toContainText('已同步');
    expect(drive.files.size).toBe(2);

    await seedDiaryEntries(pageB, [
      {
        id: 'sync-entry-1',
        type: 'seizure',
        time: '2026-09-14T09:00',
        createdAt: '2026-09-14T09:00:00.000Z',
        updatedAt: '2026-09-14T10:05:00.000Z',
        data: { severity: 'minor', pattern: 'single', clusterCount: 2, auras: [], triggers: [], notes: 'Edited on Device B' },
      },
    ]);
    await pageB.getByRole('button', { name: /🔄 立即同步/ }).click();

    const conflictDialog = pageB.getByRole('dialog', { name: '解決同步衝突' });
    await expect(conflictDialog).toBeVisible();
    await expect(conflictDialog).toContainText('Edited on Device B');
    await expect(conflictDialog).toContainText('Edited on Device A');

    await conflictDialog.getByRole('radio', { name: '兩者皆保留' }).click();
    await conflictDialog.getByRole('button', { name: '套用並同步' }).click();
    await expect(conflictDialog).toBeHidden();
    await expect(pageB.locator('.recent-entries-list .recent-entry-card')).toHaveCount(2);

    // Device A syncs and receives both entries
    await pageA.getByRole('button', { name: /🔄 立即同步/ }).click();
    await expect(pageA.locator('.recent-entries-list .recent-entry-card')).toHaveCount(2);

    await ctxA.close();
    await ctxB.close();
  });

  test('tracks offline edits across reload, handles expired 1-hour token, and encrypts/unlocks cloud snapshots with passphrase', async ({ browser }) => {
    const drive = createMockDriveServer();

    const ctxA = await browser.newContext();
    await installMockGoogleAuth(ctxA, { tokenValid: false });
    await drive.attachToContext(ctxA);
    const pageA = await ctxA.newPage();
    mockCounterRoute(pageA);

    await pageA.goto('/diary');
    await pageA.getByRole('button', { name: '☁️ 連接 Google 雲端硬碟同步' }).click();
    await expect(pageA.locator('.cloud-sync-status-pill')).toContainText('已同步');

    // Simulate expired token + new local entry -> shows pending-auth without popup, 1 tap syncs
    await pageA.evaluate(() => globalThis.__BEAWARE_GOOGLE_AUTH_MOCK__.__expireToken());
    await seedDiaryEntries(pageA, [
      {
        id: 'offline-entry-1',
        type: 'headache',
        time: '2026-09-14T15:00',
        createdAt: '2026-09-14T15:00:00.000Z',
        updatedAt: '2026-09-14T15:00:00.000Z',
        data: { severity: 'minor', pattern: 'single', clusterCount: 2, auras: [], triggers: [], notes: 'Offline logged' },
      },
    ]);
    await pageA.reload();
    await expect(pageA.locator('.cloud-sync-status-pill')).toContainText('待同步 (1)');
    await expect(pageA.locator('.cloud-sync-status-text')).toContainText('登入已逾時');

    await pageA.getByRole('button', { name: /🔄 立即同步/ }).click();
    await expect(pageA.locator('.cloud-sync-status-pill')).toContainText('已同步');

    // Open collapsible settings drawer to enable cloud backup passphrase on Device A
    const countBeforeEncrypt = drive.files.size;
    await expect(pageA.getByRole('button', { name: '🔐 設定備份密碼（選填）' })).toBeHidden();
    await pageA.getByRole('button', { name: /⚙️ 設定/ }).click();
    await pageA.getByRole('button', { name: '🔐 設定備份密碼（選填）' }).click();
    const passDialog = pageA.getByRole('dialog', { name: '設定備份密碼' });
    await passDialog.getByLabel('備份密碼').fill('cloud-secret-99');
    await passDialog.getByLabel('確認密碼').fill('cloud-secret-99');
    await passDialog.getByLabel('我明白忘記密碼後將無法復原加密備份。').check();
    await passDialog.getByRole('button', { name: '儲存密碼' }).click();

    await expect(pageA.locator('.cloud-sync-encryption-badge')).toContainText('密碼加密');
    await expect.poll(() => drive.files.size).toBeGreaterThan(countBeforeEncrypt);
    await expect(pageA.locator('.cloud-sync-status-pill')).toContainText('已同步');

    // Verify latest Drive file starts with BAWE magic bytes
    const latestFile = [...drive.files.values()].at(-1);
    expect(Array.from(latestFile.bytes.subarray(0, 4))).toEqual([0x42, 0x41, 0x57, 0x45]);

    // Fresh Device B connects -> prompted for passphrase -> wrong fails inline, right restores
    const ctxB = await browser.newContext();
    await installMockGoogleAuth(ctxB);
    await drive.attachToContext(ctxB);
    const pageB = await ctxB.newPage();
    mockCounterRoute(pageB);

    await pageB.goto('/diary');
    await pageB.getByRole('button', { name: '☁️ 連接 Google 雲端硬碟同步' }).click();

    const unlockDialog = pageB.getByRole('dialog', { name: '輸入備份密碼' });
    await expect(unlockDialog).toBeVisible();
    await unlockDialog.getByLabel('備份密碼').fill('wrong-secret');
    await unlockDialog.getByRole('button', { name: '解鎖並繼續' }).click();
    await expect(unlockDialog.getByRole('alert')).toContainText('密碼不正確');

    await unlockDialog.getByLabel('備份密碼').fill('cloud-secret-99');
    await unlockDialog.getByRole('button', { name: '解鎖並繼續' }).click();
    await expect(unlockDialog).toBeHidden();
    await expect(pageB.locator('.recent-entries-list .recent-entry-card')).toHaveCount(1);
    await expect(pageB.locator('.cloud-sync-encryption-badge')).toContainText('密碼加密');

    await ctxA.close();
    await ctxB.close();
  });
});
