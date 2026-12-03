import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackupError } from './backupError';
import {
  DEFAULT_PBKDF2_ITERATIONS,
  clearEncryptionKeyHandle,
  createEncryptionKeyHandle,
  decryptBackupBytes,
  encryptBackupBytes,
  isEncryptedBackupBytes,
  loadEncryptionKeyHandle,
  parseEncryptedEnvelope,
  saveEncryptionKeyHandle,
} from './diaryCrypto';

describe('diaryCrypto service (PLAN25 M32-003)', () => {
  let factory;

  beforeEach(() => {
    factory = new IDBFactory();
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults PBKDF2 iterations to 600,000 per OWASP guidance', () => {
    expect(DEFAULT_PBKDF2_ITERATIONS).toBe(600000);
  });

  it('round-trips arbitrary bytes with BAWE v1 envelope and uses fresh random salt/IV every time', async () => {
    const plain = new TextEncoder().encode('hello epilepsy diary secret payload');
    const enc1 = await encryptBackupBytes(plain, { passphrase: 'correct horse battery staple', iterations: 1000 });
    const enc2 = await encryptBackupBytes(plain, { passphrase: 'correct horse battery staple', iterations: 1000 });

    expect(isEncryptedBackupBytes(enc1)).toBe(true);
    expect(isEncryptedBackupBytes(plain)).toBe(false);
    expect(Array.from(enc1.slice(0, 5))).toEqual([0x42, 0x41, 0x57, 0x45, 0x01]);

    const parsed1 = parseEncryptedEnvelope(enc1);
    const parsed2 = parseEncryptedEnvelope(enc2);
    expect(parsed1.header.kdf).toBe('PBKDF2-SHA256');
    expect(parsed1.header.iterations).toBe(1000);
    expect(parsed1.header.salt).not.toBe(parsed2.header.salt);
    expect(parsed1.header.iv).not.toBe(parsed2.header.iv);

    const decrypted = await decryptBackupBytes(enc1, { passphrase: 'correct horse battery staple' });
    expect(Array.from(decrypted)).toEqual(Array.from(plain));
  });

  it('throws PASSPHRASE_REQUIRED when no passphrase or matching keyHandle is supplied', async () => {
    const plain = new Uint8Array([1, 2, 3, 4]);
    const enc = await encryptBackupBytes(plain, { passphrase: 'secret', iterations: 1000 });

    await expect(decryptBackupBytes(enc)).rejects.toSatisfy(
      (err) => err instanceof BackupError && err.code === 'PASSPHRASE_REQUIRED',
    );
  });

  it('rejects wrong passphrase and tampered ciphertext with INVALID_PASSPHRASE', async () => {
    const plain = new Uint8Array([10, 20, 30, 40, 50]);
    const enc = await encryptBackupBytes(plain, { passphrase: 'right-password', iterations: 1000 });

    await expect(decryptBackupBytes(enc, { passphrase: 'wrong-password' })).rejects.toSatisfy(
      (err) => err instanceof BackupError && err.code === 'INVALID_PASSPHRASE',
    );

    const tampered = new Uint8Array(enc);
    tampered[tampered.length - 1] ^= 0xff;
    await expect(decryptBackupBytes(tampered, { passphrase: 'right-password' })).rejects.toSatisfy(
      (err) => err instanceof BackupError && err.code === 'INVALID_PASSPHRASE',
    );
  });

  it('rejects unsupported BAWE envelope versions with UNSUPPORTED_VERSION', () => {
    const futureEnvelope = new Uint8Array([0x42, 0x41, 0x57, 0x45, 0x09, 0x00, 0x02, 0x7b, 0x7d]);
    expect(() => parseEncryptedEnvelope(futureEnvelope)).toThrow(BackupError);
    try {
      parseEncryptedEnvelope(futureEnvelope);
    } catch (err) {
      expect(err.code).toBe('UNSUPPORTED_VERSION');
    }
  });

  it('persists a non-extractable CryptoKey handle in syncMeta and encrypts/decrypts without re-entering passphrase', async () => {
    const handle = await createEncryptionKeyHandle('my-sync-passphrase', { iterations: 1000 });
    expect(handle.key.extractable).toBe(false);

    await saveEncryptionKeyHandle(handle, factory);
    const loaded = await loadEncryptionKeyHandle(factory);
    expect(loaded).toBeDefined();
    expect(loaded.salt).toBe(handle.salt);
    expect(loaded.iterations).toBe(1000);
    expect(loaded.key.extractable).toBe(false);

    const plain = new TextEncoder().encode('cached-key roundtrip');
    const enc = await encryptBackupBytes(plain, { keyHandle: loaded });
    const decWithHandle = await decryptBackupBytes(enc, { keyHandle: loaded });
    expect(Array.from(decWithHandle)).toEqual(Array.from(plain));

    // Also decryptable on a new device using the original passphrase
    const decWithPassphrase = await decryptBackupBytes(enc, { passphrase: 'my-sync-passphrase' });
    expect(Array.from(decWithPassphrase)).toEqual(Array.from(plain));

    await clearEncryptionKeyHandle(factory);
    expect(await loadEncryptionKeyHandle(factory)).toBeUndefined();
  });
});
