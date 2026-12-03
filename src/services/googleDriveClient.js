// Google Drive REST API v3 client for hidden `appDataFolder` snapshots (PLAN25 M33-002).
// Every upload creates a brand-new immutable snapshot via atomic multipart or resumable POST
// with lineage metadata (`parentIds`) stored in that file's own `appProperties`.
import { MAX_BACKUP_BYTES } from './diaryBackup';

export const SNAPSHOT_KIND = 'diary-snapshot';
export const MULTIPART_MAX_BYTES = 5 * 1024 * 1024; // 5 MiB

const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const SNAPSHOT_FIELDS = 'id,name,size,createdTime,modifiedTime,appProperties';
const APP_PROP_MAX_ENTRY_BYTES = 120; // Google Drive cap is 124 bytes for key + value

export class DriveApiError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'DriveApiError';
    this.code = code;
    Object.assign(this, extra);
  }
}

export function encodeParentProps(parentIds = []) {
  const clean = [...new Set(parentIds.filter((id) => typeof id === 'string' && id.trim()))];
  if (clean.length === 0) return {};

  const props = {};
  let chunkIndex = 0;
  let current = '';

  for (const id of clean) {
    const key = `p${chunkIndex}`;
    const candidate = current ? `${current},${id}` : id;
    if (key.length + candidate.length <= APP_PROP_MAX_ENTRY_BYTES) {
      current = candidate;
    } else {
      if (current) {
        props[key] = current;
        chunkIndex += 1;
      }
      current = id;
    }
  }
  if (current) {
    props[`p${chunkIndex}`] = current;
  }
  return props;
}

export function decodeParentProps(appProperties = {}) {
  if (!appProperties || typeof appProperties !== 'object') return [];
  const entries = Object.entries(appProperties)
    .filter(([key, val]) => /^p\d+$/.test(key) && typeof val === 'string' && val.trim())
    .sort(([a], [b]) => Number(a.slice(1)) - Number(b.slice(1)));

  const ids = [];
  const seen = new Set();
  for (const [, raw] of entries) {
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        ids.push(trimmed);
      }
    }
  }
  return ids;
}

function normalizeSnapshot(file) {
  const props = file?.appProperties ?? {};
  return {
    id: file.id,
    name: file.name ?? '',
    size: Number(file.size) || 0,
    createdTime: file.createdTime ?? '',
    modifiedTime: file.modifiedTime ?? file.createdTime ?? '',
    appProperties: props,
    parentIds: decodeParentProps(props),
    deviceId: props.deviceId ?? '',
    encrypted: props.encrypted === '1',
    schema: props.schema ?? '',
    exportedAt: props.exportedAt ?? '',
  };
}

async function mapHttpError(response) {
  const status = response.status;
  let body = null;
  try {
    body = await response.json();
  } catch {
    // ignore non-JSON error body
  }
  const message = body?.error?.message || `Google Drive API error (HTTP ${status})`;
  const reason = body?.error?.errors?.[0]?.reason || '';

  if (status === 401) {
    return new DriveApiError('TOKEN_EXPIRED', message, { status });
  }
  if (status === 403) {
    if (reason === 'storageQuotaExceeded' || reason === 'quotaExceeded') {
      return new DriveApiError('QUOTA_EXCEEDED', message, { status, reason });
    }
    return new DriveApiError('FORBIDDEN', message, { status, reason });
  }
  if (status === 404) {
    return new DriveApiError('NOT_FOUND', message, { status });
  }
  if (status === 429 || status >= 500) {
    return new DriveApiError('TRANSIENT_ERROR', message, { status });
  }
  return new DriveApiError('API_ERROR', message, { status });
}

async function safeFetch(fetchImpl, url, init) {
  try {
    return await fetchImpl(url, init);
  } catch (err) {
    throw new DriveApiError('NETWORK_ERROR', err?.message || 'Network request to Google Drive failed', { cause: err });
  }
}

function buildMultipartBody(metadata, bytes, mimeType, boundary) {
  const enc = new TextEncoder();
  const part1 = enc.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`
    + `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
  );
  const closing = enc.encode(`\r\n--${boundary}--`);
  const payload = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);

  const combined = new Uint8Array(part1.length + payload.length + closing.length);
  combined.set(part1, 0);
  combined.set(payload, part1.length);
  combined.set(closing, part1.length + payload.length);
  return combined;
}

export function createGoogleDriveClient({
  fetchImpl = (...args) => globalThis.fetch(...args),
  multipartThresholdBytes = MULTIPART_MAX_BYTES,
  maxBytes = MAX_BACKUP_BYTES,
} = {}) {
  async function listSnapshots(accessToken) {
    const snapshots = [];
    let pageToken = '';

    do {
      const params = new URLSearchParams({
        spaces: 'appDataFolder',
        q: 'trashed = false',
        pageSize: '100',
        fields: `nextPageToken,files(${SNAPSHOT_FIELDS})`,
      });
      if (pageToken) {
        params.set('pageToken', pageToken);
      }
      const res = await safeFetch(fetchImpl, `${DRIVE_FILES_URL}?${params.toString()}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        throw await mapHttpError(res);
      }
      const data = await res.json();
      for (const file of data.files ?? []) {
        if (file?.appProperties?.kind === SNAPSHOT_KIND) {
          snapshots.push(normalizeSnapshot(file));
        }
      }
      pageToken = data.nextPageToken || '';
    } while (pageToken);

    return snapshots;
  }

  async function uploadSnapshot(
    accessToken,
    {
      bytes,
      filename,
      mimeType = 'application/zip',
      parentIds = [],
      deviceId = '',
      encrypted = false,
      schema = 'v0.2',
      exportedAt = new Date().toISOString(),
    },
  ) {
    const payload = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (payload.byteLength > maxBytes) {
      throw new DriveApiError('PAYLOAD_TOO_LARGE', 'Snapshot exceeds maximum upload size');
    }

    const appProperties = {
      kind: SNAPSHOT_KIND,
      schema,
      deviceId: String(deviceId).slice(0, 80),
      encrypted: encrypted ? '1' : '0',
      exportedAt,
      ...encodeParentProps(parentIds),
    };

    const metadata = {
      name: filename,
      parents: ['appDataFolder'],
      mimeType,
      appProperties,
    };

    if (payload.byteLength <= multipartThresholdBytes) {
      const boundary = `beaware_sync_${Date.now()}_${Math.random().toString(16).slice(2)}`;
      const body = buildMultipartBody(metadata, payload, mimeType, boundary);
      const url = `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=${encodeURIComponent(SNAPSHOT_FIELDS)}`;
      const res = await safeFetch(fetchImpl, url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      });
      if (!res.ok) {
        throw await mapHttpError(res);
      }
      return normalizeSnapshot(await res.json());
    }

    // Resumable upload for payloads > multipartThresholdBytes
    const initUrl = `${DRIVE_UPLOAD_URL}?uploadType=resumable&fields=${encodeURIComponent(SNAPSHOT_FIELDS)}`;
    const initRes = await safeFetch(fetchImpl, initUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(payload.byteLength),
      },
      body: JSON.stringify(metadata),
    });
    if (!initRes.ok) {
      throw await mapHttpError(initRes);
    }
    const uploadUri = initRes.headers.get('Location');
    if (!uploadUri) {
      throw new DriveApiError('API_ERROR', 'Google Drive resumable upload did not return a Location URL');
    }

    const putRes = await safeFetch(fetchImpl, uploadUri, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': mimeType,
      },
      body: payload,
    });
    if (!putRes.ok) {
      throw await mapHttpError(putRes);
    }
    return normalizeSnapshot(await putRes.json());
  }

  async function downloadSnapshot(accessToken, fileId) {
    const url = `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media`;
    const res = await safeFetch(fetchImpl, url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      throw await mapHttpError(res);
    }
    const contentLen = Number(res.headers.get('Content-Length') || 0);
    if (contentLen > maxBytes) {
      throw new DriveApiError('PAYLOAD_TOO_LARGE', 'Remote snapshot exceeds maximum allowed size');
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength > maxBytes) {
      throw new DriveApiError('PAYLOAD_TOO_LARGE', 'Remote snapshot exceeds maximum allowed size');
    }
    return new Uint8Array(buf);
  }

  async function deleteSnapshot(accessToken, fileId) {
    const url = `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}`;
    const res = await safeFetch(fetchImpl, url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.status === 404) {
      return false;
    }
    if (!res.ok) {
      throw await mapHttpError(res);
    }
    return true;
  }

  return {
    listSnapshots,
    uploadSnapshot,
    downloadSnapshot,
    deleteSnapshot,
  };
}

export const googleDriveClient = createGoogleDriveClient();
