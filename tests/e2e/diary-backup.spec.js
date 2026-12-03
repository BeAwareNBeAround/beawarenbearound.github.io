import fs from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { mockCounterRoute } from './mock-counter.js';
import { seedDiaryEntries, seedMedications } from './diary-db.js';

async function seedPhotoBlob(page, { id, bytes, mimeType, updatedAt }) {
  await page.evaluate(async (payload) => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('beaware-diary', 3);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('medicationPhotos', 'readwrite');
        const blob = new Blob([new Uint8Array(payload.bytes)], { type: payload.mimeType });
        tx.objectStore('medicationPhotos').put({
          id: payload.id,
          blob,
          mimeType: payload.mimeType,
          updatedAt: payload.updatedAt,
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      request.onerror = () => reject(request.error);
    });
  }, { id, bytes, mimeType, updatedAt });
}

async function clearDiaryDb(page) {
  await page.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('beaware-diary', 3);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction(['entries', 'medications', 'medicationPhotos', 'tombstones'], 'readwrite');
        tx.objectStore('entries').clear();
        tx.objectStore('medications').clear();
        tx.objectStore('medicationPhotos').clear();
        tx.objectStore('tombstones').clear();
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      request.onerror = () => reject(request.error);
    });
  });
}

async function readPhotoBytes(page, id) {
  return page.evaluate(async (photoId) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('beaware-diary', 3);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const record = await new Promise((resolve, reject) => {
      const req = db.transaction('medicationPhotos', 'readonly').objectStore('medicationPhotos').get(photoId);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!record?.blob) return null;
    const buf = await record.blob.arrayBuffer();
    return { mimeType: record.mimeType, bytes: Array.from(new Uint8Array(buf)) };
  }, id);
}

test.describe('Diary data backup import/export (PLAN24 M31)', () => {
  test('renders 2-column local backup buttons below cloud sync card, exports a v0.2 zip with photos, and merges back into IndexedDB', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-09-14T12:00:00') });
    mockCounterRoute(page);

    await page.goto('/diary');
    await expect(page.getByText('資料紀錄')).toBeVisible();

    const syncCard = page.locator('.data-records-card .cloud-sync-card');
    const importBtn = page.getByRole('button', { name: '📥 匯入資料' });
    const exportBtn = page.getByRole('button', { name: '📤 匯出資料' });
    await expect(syncCard).toBeVisible();
    await expect(importBtn).toBeVisible();
    await expect(exportBtn).toBeVisible();

    // Verify cloud sync card sits above side-by-side equal-width import/export buttons
    const syncBox = await syncCard.boundingBox();
    const importBox = await importBtn.boundingBox();
    const exportBox = await exportBtn.boundingBox();
    expect(syncBox.y + syncBox.height).toBeLessThanOrEqual(importBox.y);
    expect(Math.abs(importBox.y - exportBox.y)).toBeLessThanOrEqual(1);
    expect(importBox.x + importBox.width).toBeLessThanOrEqual(exportBox.x);
    expect(Math.abs(importBox.width - exportBox.width)).toBeLessThanOrEqual(1);

    // Seed entries, a medication, and a real binary photo Blob
    const photoBytes = [0x52, 0x49, 0x46, 0x46, 0x10, 0x20, 0x30, 0x40];
    await seedDiaryEntries(page, [
      {
        id: 'e2e-seizure-1',
        type: 'seizure',
        time: '2026-09-14T09:00',
        createdAt: '2026-09-14T09:00:00.000Z',
        updatedAt: '2026-09-14T09:00:00.000Z',
        data: { severity: 'major', pattern: 'single', clusterCount: 2, auras: [], triggers: [], notes: 'Exported seizure' },
      },
      {
        id: 'e2e-headache-1',
        type: 'headache',
        time: '2026-09-13T18:00',
        createdAt: '2026-09-13T18:00:00.000Z',
        updatedAt: '2026-09-13T18:00:00.000Z',
        data: { severity: 'minor', pattern: 'single', clusterCount: 2, auras: [], triggers: [], notes: 'Exported headache' },
      },
    ]);
    await seedMedications(page, [
      {
        id: 'e2e-med-1',
        name: 'Levetiracetam',
        photoId: 'e2e-photo-1',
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
    await seedPhotoBlob(page, {
      id: 'e2e-photo-1',
      bytes: photoBytes,
      mimeType: 'image/webp',
      updatedAt: '2026-09-01T00:00:00.000Z',
    });

    await page.reload();
    await expect(page.locator('.recent-entries-list .recent-entry-card')).toHaveCount(2);

    // Export .zip via export dialog and verify real archive contents
    await exportBtn.click();
    const exportDialog = page.getByRole('dialog', { name: '匯出日記備份' });
    await expect(exportDialog).toBeVisible();
    const downloadPromise = page.waitForEvent('download');
    await exportDialog.getByRole('button', { name: '匯出 (.zip)' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^beaware-diary-\d{8}-\d{6}\.zip$/);

    const zipPath = await download.path();
    const zipBytes = new Uint8Array(await fs.readFile(zipPath));
    const unzipped = unzipSync(zipBytes);
    const manifest = JSON.parse(strFromU8(unzipped['data.json']));
    expect(manifest.app).toBe('beaware-diary');
    expect(manifest.version).toBe('v0.2');
    expect(manifest.stores.entries).toHaveLength(2);
    expect(manifest.stores.medications).toHaveLength(1);
    expect(Array.from(unzipped['photos/e2e-photo-1.webp'])).toEqual(photoBytes);

    // Clear DB and seed a different local entry to verify merge (not overwrite)
    await clearDiaryDb(page);
    await seedDiaryEntries(page, [
      {
        id: 'e2e-local-only',
        type: 'health',
        time: '2026-09-12T10:00',
        createdAt: '2026-09-12T10:00:00.000Z',
        updatedAt: '2026-09-12T10:00:00.000Z',
        data: { selectedTags: ['period'], customItems: [], notes: 'Local only record' },
      },
    ]);
    await page.reload();
    await expect(page.locator('.recent-entries-list .recent-entry-card')).toHaveCount(1);

    // Upload the downloaded .zip and confirm merge
    await page.locator('.data-records-card input[type="file"]').setInputFiles({
      name: download.suggestedFilename(),
      mimeType: 'application/zip',
      buffer: Buffer.from(zipBytes),
    });

    const dialog = page.getByRole('dialog', { name: '匯入並合併資料？' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('v0.2');
    await expect(dialog).toContainText('2 筆日記記錄');
    await expect(dialog).toContainText('1 項藥物資料');

    await dialog.getByRole('button', { name: '合併匯入' }).click();
    await expect(dialog).toBeHidden();

    // Dashboard refreshes immediately with all 3 merged entries + calendar event dot on Sep 14
    await expect(page.locator('.recent-entries-list .recent-entry-card')).toHaveCount(3);
    await expect(page.locator('#cal-past-7 [data-date="2026-09-14"] .event-dot.has-record')).toBeVisible();

    // Binary photo blob restored intact in IndexedDB
    const restoredPhoto = await readPhotoBytes(page, 'e2e-photo-1');
    expect(restoredPhoto).toEqual({ mimeType: 'image/webp', bytes: photoBytes });
  });

  test('rejects unsupported backup versions and corrupt archives without modifying local data', async ({ page }) => {
    mockCounterRoute(page);
    await page.goto('/diary');

    await seedDiaryEntries(page, [
      {
        id: 'e2e-keep-safe',
        type: 'headache',
        time: '2026-09-14T10:00',
        createdAt: '2026-09-14T10:00:00.000Z',
        updatedAt: '2026-09-14T10:00:00.000Z',
        data: { severity: 'minor', pattern: 'single', clusterCount: 2, auras: [], triggers: [], notes: '' },
      },
    ]);
    await page.reload();
    await expect(page.locator('.recent-entries-list .recent-entry-card')).toHaveCount(1);

    const fileInput = page.locator('.data-records-card input[type="file"]');

    // Unsupported version
    await fileInput.setInputFiles({
      name: 'future-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({
        app: 'beaware-diary',
        version: 'v99.0',
        exportedAt: '2030-01-01T00:00:00.000Z',
        stores: { entries: [], medications: [], medicationPhotos: [] },
      })),
    });
    await expect(page.getByRole('alert')).toContainText('v99.0');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Corrupt zip
    await fileInput.setInputFiles({
      name: 'corrupt.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0xde, 0xad, 0xbe, 0xef]),
    });
    await expect(page.getByRole('alert')).toContainText('備份檔');
    await expect(page.locator('.recent-entries-list .recent-entry-card')).toHaveCount(1);
  });

  test('exports passphrase-encrypted .beaware.enc backup, rejects wrong passphrase, and restores with right passphrase', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-09-14T12:00:00') });
    mockCounterRoute(page);
    await page.goto('/diary');

    await seedDiaryEntries(page, [
      {
        id: 'e2e-enc-1',
        type: 'seizure',
        time: '2026-09-14T10:30',
        createdAt: '2026-09-14T10:30:00.000Z',
        updatedAt: '2026-09-14T10:30:00.000Z',
        data: { severity: 'major', pattern: 'single', clusterCount: 2, auras: [], triggers: [], notes: 'Top secret seizure' },
      },
    ]);
    await page.reload();
    await expect(page.locator('.recent-entries-list .recent-entry-card')).toHaveCount(1);

    await page.getByRole('button', { name: '📤 匯出資料' }).click();
    const exportDialog = page.getByRole('dialog', { name: '匯出日記備份' });
    await exportDialog.getByLabel('使用密碼加密備份（選填）').check();
    await expect(exportDialog).toContainText('為何設定密碼：');
    await expect(exportDialog).toContainText('何時會用到密碼：');
    await expect(exportDialog).toContainText('本會及 Google 均不會儲存您的密碼');

    await exportDialog.getByLabel('備份密碼').fill('diary-secret-2026');
    await exportDialog.getByLabel('確認密碼').fill('diary-secret-2026');
    await exportDialog.getByLabel('我明白忘記密碼後將無法復原加密備份。').check();

    const downloadPromise = page.waitForEvent('download');
    await exportDialog.getByRole('button', { name: '加密並匯出 (.enc)' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^beaware-diary-\d{8}-\d{6}\.beaware\.enc$/);

    const encPath = await download.path();
    const encBytes = new Uint8Array(await fs.readFile(encPath));
    // Starts with BAWE magic bytes, not ZIP PK\x03\x04
    expect(Array.from(encBytes.slice(0, 4))).toEqual([0x42, 0x41, 0x57, 0x45]);

    await clearDiaryDb(page);
    await page.reload();
    await expect(page.locator('.recent-entries-list .recent-entry-card')).toHaveCount(0);

    await page.locator('.data-records-card input[type="file"]').setInputFiles({
      name: download.suggestedFilename(),
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(encBytes),
    });

    const unlockDialog = page.getByRole('dialog', { name: '輸入備份密碼' });
    await expect(unlockDialog).toBeVisible();

    // Wrong passphrase stays inline with error
    await unlockDialog.getByLabel('備份密碼').fill('wrong-pass');
    await unlockDialog.getByRole('button', { name: '解鎖並繼續' }).click();
    await expect(unlockDialog.getByRole('alert')).toContainText('密碼不正確');

    // Correct passphrase unlocks and opens merge confirm dialog
    await unlockDialog.getByLabel('備份密碼').fill('diary-secret-2026');
    await unlockDialog.getByRole('button', { name: '解鎖並繼續' }).click();

    const confirmDialog = page.getByRole('dialog', { name: '匯入並合併資料？' });
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole('button', { name: '合併匯入' }).click();

    await expect(page.locator('.recent-entries-list .recent-entry-card')).toHaveCount(1);
  });
});
