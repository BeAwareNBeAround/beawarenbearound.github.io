// Client-side passphrase encryption for diary backups & Google Drive sync (PLAN25 M32-003).
// Uses native Web Crypto API (PBKDF2-SHA256 600k iterations + AES-256-GCM) with a
// self-describing binary envelope ("BAWE" v1) and optional non-extractable CryptoKey
// caching in IndexedDB `syncMeta` so raw passphrases are never persisted.
import { BackupError } from './backupError';
import { deleteSyncMeta, getSyncMeta, setSyncMeta } from './diaryDb';

export const ENVELOPE_MAGIC = new Uint8Array([0x42, 0x41, 0x57, 0x45]); // "BAWE"
export const ENVELOPE_VERSION = 1;
export const DEFAULT_PBKDF2_ITERATIONS = 600000;
export const SALT_BYTES = 16;
export const IV_BYTES = 12;
export const ENCRYPTION_KEY_META_KEY = 'encryptionKey';

const KDF_NAME = 'PBKDF2-SHA256';
const MIN_ENVELOPE_BYTES = 4 + 1 + 2 + 2; // magic + ver + headerLen + minimal "{}"
const MAX_HEADER_BYTES = 4096;

function getSubtleCrypto() {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new BackupError('CRYPTO_UNAVAILABLE', 'Web Crypto API is unavailable in this environment');
  }
  return subtle;
}

function getRandomBytes(length) {
  const out = new Uint8Array(length);
  globalThis.crypto.getRandomValues(out);
  return out;
}

function toExactUint8Array(bytes) {
  if (bytes instanceof Uint8Array && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
    return bytes;
  }
  return new Uint8Array(bytes);
}

export function bytesToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < u8.length; i += chunkSize) {
    binary += String.fromCharCode(...u8.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(b64) {
  if (typeof b64 !== 'string' || !b64) {
    throw new BackupError('INVALID_FORMAT', 'Invalid base64 encoding in encrypted header');
  }
  let binary;
  try {
    binary = atob(b64);
  } catch {
    throw new BackupError('INVALID_FORMAT', 'Invalid base64 encoding in encrypted header');
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function isEncryptedBackupBytes(bytes) {
  return bytes instanceof Uint8Array
    && bytes.length >= 4
    && bytes[0] === ENVELOPE_MAGIC[0]
    && bytes[1] === ENVELOPE_MAGIC[1]
    && bytes[2] === ENVELOPE_MAGIC[2]
    && bytes[3] === ENVELOPE_MAGIC[3];
}

export function parseEncryptedEnvelope(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!isEncryptedBackupBytes(u8) || u8.length < MIN_ENVELOPE_BYTES) {
    throw new BackupError('INVALID_FORMAT', 'Input is not a valid encrypted backup envelope');
  }

  const version = u8[4];
  if (version !== ENVELOPE_VERSION) {
    throw new BackupError(
      'UNSUPPORTED_VERSION',
      `Unsupported encrypted backup envelope version (enc-v${version})`,
      { version: `enc-v${version}` },
    );
  }

  const headerLen = (u8[5] << 8) | u8[6];
  if (headerLen < 2 || headerLen > MAX_HEADER_BYTES || 7 + headerLen >= u8.length) {
    throw new BackupError('INVALID_FORMAT', 'Encrypted backup header length is invalid');
  }

  let header;
  try {
    const headerText = new TextDecoder().decode(u8.subarray(7, 7 + headerLen));
    header = JSON.parse(headerText);
  } catch {
    throw new BackupError('INVALID_FORMAT', 'Encrypted backup header is not valid JSON');
  }

  if (
    !header
    || typeof header !== 'object'
    || header.kdf !== KDF_NAME
    || !Number.isInteger(header.iterations)
    || header.iterations < 1
    || typeof header.salt !== 'string'
    || typeof header.iv !== 'string'
  ) {
    throw new BackupError('INVALID_FORMAT', 'Encrypted backup header is missing required KDF parameters');
  }

  const saltBytes = base64ToBytes(header.salt);
  const ivBytes = base64ToBytes(header.iv);
  if (saltBytes.length !== SALT_BYTES || ivBytes.length !== IV_BYTES) {
    throw new BackupError('INVALID_FORMAT', 'Encrypted backup header has invalid salt or IV size');
  }

  const ciphertext = u8.subarray(7 + headerLen);
  if (ciphertext.length < 16) {
    throw new BackupError('INVALID_FORMAT', 'Encrypted backup payload is truncated');
  }

  return { version, header, saltBytes, ivBytes, ciphertext };
}

export async function deriveEncryptionKey(
  passphrase,
  saltBytes,
  { iterations = DEFAULT_PBKDF2_ITERATIONS, extractable = false } = {},
) {
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    throw new BackupError('PASSPHRASE_REQUIRED', 'A non-empty passphrase is required');
  }
  const subtle = getSubtleCrypto();
  const passBytes = new TextEncoder().encode(passphrase);
  const baseKey = await subtle.importKey('raw', passBytes, 'PBKDF2', false, ['deriveKey']);
  const key = await subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toExactUint8Array(saltBytes),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    extractable,
    ['encrypt', 'decrypt'],
  );
  return {
    key,
    salt: bytesToBase64(saltBytes),
    iterations,
  };
}

export async function createEncryptionKeyHandle(
  passphrase,
  { iterations = DEFAULT_PBKDF2_ITERATIONS, saltBytes = getRandomBytes(SALT_BYTES) } = {},
) {
  const derived = await deriveEncryptionKey(passphrase, saltBytes, { iterations, extractable: false });
  return {
    ...derived,
    configuredAt: new Date().toISOString(),
  };
}

export async function encryptBackupBytes(
  plainBytes,
  { passphrase, keyHandle, iterations = DEFAULT_PBKDF2_ITERATIONS } = {},
) {
  const subtle = getSubtleCrypto();
  let activeHandle = keyHandle;
  if (!activeHandle?.key) {
    const saltBytes = getRandomBytes(SALT_BYTES);
    activeHandle = await deriveEncryptionKey(passphrase, saltBytes, { iterations, extractable: false });
  }

  const ivBytes = getRandomBytes(IV_BYTES);
  const header = {
    kdf: KDF_NAME,
    iterations: activeHandle.iterations,
    salt: activeHandle.salt,
    iv: bytesToBase64(ivBytes),
  };
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  if (headerBytes.length > MAX_HEADER_BYTES) {
    throw new BackupError('INVALID_FORMAT', 'Encrypted header exceeds size cap');
  }

  const cipherBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv: ivBytes },
    activeHandle.key,
    toExactUint8Array(plainBytes),
  );
  const cipherBytes = new Uint8Array(cipherBuffer);

  const envelope = new Uint8Array(4 + 1 + 2 + headerBytes.length + cipherBytes.length);
  envelope.set(ENVELOPE_MAGIC, 0);
  envelope[4] = ENVELOPE_VERSION;
  envelope[5] = (headerBytes.length >> 8) & 0xff;
  envelope[6] = headerBytes.length & 0xff;
  envelope.set(headerBytes, 7);
  envelope.set(cipherBytes, 7 + headerBytes.length);
  return envelope;
}

export async function decryptBackupBytes(encryptedBytes, { passphrase, keyHandle } = {}) {
  const subtle = getSubtleCrypto();
  const { header, saltBytes, ivBytes, ciphertext } = parseEncryptedEnvelope(encryptedBytes);

  let keyToUse;
  if (
    keyHandle?.key
    && keyHandle.salt === header.salt
    && keyHandle.iterations === header.iterations
  ) {
    keyToUse = keyHandle.key;
  } else if (typeof passphrase === 'string' && passphrase.length > 0) {
    const derived = await deriveEncryptionKey(passphrase, saltBytes, {
      iterations: header.iterations,
      extractable: false,
    });
    keyToUse = derived.key;
  } else {
    throw new BackupError('PASSPHRASE_REQUIRED', 'Backup is encrypted and requires a passphrase', {
      header,
    });
  }

  try {
    const plainBuffer = await subtle.decrypt(
      { name: 'AES-GCM', iv: toExactUint8Array(ivBytes) },
      keyToUse,
      toExactUint8Array(ciphertext),
    );
    return new Uint8Array(plainBuffer);
  } catch {
    throw new BackupError('INVALID_PASSPHRASE', 'Incorrect passphrase or corrupted encrypted backup');
  }
}

export async function saveEncryptionKeyHandle(keyHandle, factory) {
  return setSyncMeta(ENCRYPTION_KEY_META_KEY, keyHandle, factory);
}

export async function loadEncryptionKeyHandle(factory) {
  return getSyncMeta(ENCRYPTION_KEY_META_KEY, factory);
}

export async function clearEncryptionKeyHandle(factory) {
  return deleteSyncMeta(ENCRYPTION_KEY_META_KEY, factory);
}
