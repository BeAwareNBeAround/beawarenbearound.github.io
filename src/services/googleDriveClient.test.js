import { describe, expect, it, vi } from 'vitest';
import {
  DriveApiError,
  SNAPSHOT_KIND,
  createGoogleDriveClient,
  decodeParentProps,
  encodeParentProps,
} from './googleDriveClient';

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('googleDriveClient (PLAN25 M33-002)', () => {
  it('encodes and decodes arbitrary parentIds lists across chunked p0/p1 appProperties under 124 bytes each', () => {
    const ids = [
      '1A2B3C4D5E6F7G8H9I0J1K2L3M4N5O6P7Q8R',
      '2A2B3C4D5E6F7G8H9I0J1K2L3M4N5O6P7Q8R',
      '3A2B3C4D5E6F7G8H9I0J1K2L3M4N5O6P7Q8R',
      '4A2B3C4D5E6F7G8H9I0J1K2L3M4N5O6P7Q8R',
    ];
    const props = encodeParentProps(ids);
    for (const [k, v] of Object.entries(props)) {
      expect(k.length + v.length).toBeLessThanOrEqual(124);
    }
    expect(Object.keys(props).length).toBeGreaterThan(1);
    expect(decodeParentProps(props)).toEqual(ids);
    expect(decodeParentProps({})).toEqual([]);
  });

  it('paginates files.list via nextPageToken, filters to diary-snapshot kind, and normalizes snapshots', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        nextPageToken: 'page-2',
        files: [
          {
            id: 'file_1',
            name: 'beaware-sync-1.zip',
            size: '1024',
            createdTime: '2026-12-03T01:00:00.000Z',
            modifiedTime: '2026-12-03T01:00:00.000Z',
            appProperties: {
              kind: SNAPSHOT_KIND,
              schema: 'v0.2',
              deviceId: 'dev-a',
              encrypted: '0',
              exportedAt: '2026-12-03T01:00:00.000Z',
            },
          },
          {
            id: 'unrelated',
            name: 'other.txt',
            appProperties: { kind: 'other' },
          },
        ],
      }))
      .mockResolvedValueOnce(jsonResponse({
        files: [
          {
            id: 'file_2',
            name: 'beaware-sync-2.enc',
            size: '2048',
            createdTime: '2026-12-03T02:00:00.000Z',
            modifiedTime: '2026-12-03T02:00:00.000Z',
            appProperties: {
              kind: SNAPSHOT_KIND,
              schema: 'v0.2',
              deviceId: 'dev-b',
              encrypted: '1',
              exportedAt: '2026-12-03T02:00:00.000Z',
              ...encodeParentProps(['file_1']),
            },
          },
        ],
      }));

    const client = createGoogleDriveClient({ fetchImpl });
    const list = await client.listSnapshots('tok-1');

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[0][0]).toContain('spaces=appDataFolder');
    expect(fetchImpl.mock.calls[1][0]).toContain('pageToken=page-2');
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ id: 'file_1', parentIds: [], encrypted: false, deviceId: 'dev-a' });
    expect(list[1]).toMatchObject({ id: 'file_2', parentIds: ['file_1'], encrypted: true, deviceId: 'dev-b' });
  });

  it('uploads immutable snapshots via atomic multipart/related POST preserving binary bytes and appProperties', async () => {
    const payloadBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0x80, 0x42]);
    const fetchImpl = vi.fn(async (_url, init) => {
      const body = init.body;
      expect(body).toBeInstanceOf(Uint8Array);
      const text = new TextDecoder('latin1').decode(body);
      expect(text).toContain('"parents":["appDataFolder"]');
      expect(text).toContain('"kind":"diary-snapshot"');
      expect(text).toContain('"p0":"file_1"');
      // Verify exact binary sequence is present intact inside multipart payload
      let found = false;
      for (let i = 0; i <= body.length - payloadBytes.length; i += 1) {
        if (payloadBytes.every((b, idx) => body[i + idx] === b)) {
          found = true;
          break;
        }
      }
      expect(found).toBe(true);
      return jsonResponse({
        id: 'file_new',
        name: 'beaware-sync-new.zip',
        size: String(payloadBytes.length),
        createdTime: '2026-12-03T03:00:00.000Z',
        modifiedTime: '2026-12-03T03:00:00.000Z',
        appProperties: {
          kind: SNAPSHOT_KIND,
          schema: 'v0.2',
          deviceId: 'dev-a',
          encrypted: '0',
          exportedAt: '2026-12-03T03:00:00.000Z',
          p0: 'file_1',
        },
      });
    });

    const client = createGoogleDriveClient({ fetchImpl });
    const created = await client.uploadSnapshot('tok-1', {
      bytes: payloadBytes,
      filename: 'beaware-sync-new.zip',
      mimeType: 'application/zip',
      parentIds: ['file_1'],
      deviceId: 'dev-a',
      encrypted: false,
      schema: 'v0.2',
      exportedAt: '2026-12-03T03:00:00.000Z',
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][0]).toContain('uploadType=multipart');
    expect(created.id).toBe('file_new');
    expect(created.parentIds).toEqual(['file_1']);
  });

  it('switches automatically to resumable upload when payload exceeds multipart threshold', async () => {
    const bigBytes = new Uint8Array(64).fill(7);
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(null, {
        status: 200,
        headers: { Location: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=abc' },
      }))
      .mockResolvedValueOnce(jsonResponse({
        id: 'file_big',
        name: 'big.zip',
        size: '64',
        createdTime: '2026-12-03T04:00:00.000Z',
        modifiedTime: '2026-12-03T04:00:00.000Z',
        appProperties: { kind: SNAPSHOT_KIND, schema: 'v0.2', deviceId: 'dev-a', encrypted: '0' },
      }));

    const client = createGoogleDriveClient({ fetchImpl, multipartThresholdBytes: 32 });
    const created = await client.uploadSnapshot('tok-1', {
      bytes: bigBytes,
      filename: 'big.zip',
      mimeType: 'application/zip',
      parentIds: [],
      deviceId: 'dev-a',
      encrypted: false,
      schema: 'v0.2',
      exportedAt: '2026-12-03T04:00:00.000Z',
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[0][0]).toContain('uploadType=resumable');
    expect(fetchImpl.mock.calls[1][1].method).toBe('PUT');
    expect(created.id).toBe('file_big');
  });

  it('downloads bytes with size guard, treats 404 on delete as idempotent, and maps HTTP errors', async () => {
    const raw = new Uint8Array([1, 2, 3, 4]);
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(raw, { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(jsonResponse({ error: { message: 'Invalid Credentials' } }, 401))
      .mockResolvedValueOnce(jsonResponse({ error: { errors: [{ reason: 'storageQuotaExceeded' }] } }, 403))
      .mockResolvedValueOnce(jsonResponse({ error: { message: 'Rate limit' } }, 429));

    const client = createGoogleDriveClient({ fetchImpl });

    const downloaded = await client.downloadSnapshot('tok-1', 'file_1');
    expect(Array.from(downloaded)).toEqual([1, 2, 3, 4]);

    await expect(client.deleteSnapshot('tok-1', 'already-gone')).resolves.toBe(false);

    await expect(client.listSnapshots('expired')).rejects.toSatisfy(
      (err) => err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED',
    );
    await expect(client.listSnapshots('tok-1')).rejects.toSatisfy(
      (err) => err instanceof DriveApiError && err.code === 'QUOTA_EXCEEDED',
    );
    await expect(client.listSnapshots('tok-1')).rejects.toSatisfy(
      (err) => err instanceof DriveApiError && err.code === 'TRANSIENT_ERROR',
    );
  });
});
