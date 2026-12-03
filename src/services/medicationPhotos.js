// Device-local optional medication photo store (PLAN18 M25).
// Photos are resized/compressed client-side to <= 512x512 WebP/JPEG via
// <canvas> (which also strips EXIF metadata) and stored as Blobs.
import {
  ENTRIES_STORE,
  MEDICATION_PHOTOS_STORE,
  MEDICATIONS_STORE,
  TOMBSTONES_STORE,
  notifyDiaryChanged,
  openDiaryDb,
  tombstoneKey,
} from './diaryDb';

const MAX_PHOTO_DIM = 512;

export async function compressImageFile(file) {
  if (!file) return null;
  // In jsdom / environments without full canvas image decoding, fall back to
  // storing the original blob directly.
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return file;
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objectUrl;
    });
    const scale = Math.min(1, MAX_PHOTO_DIM / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round((img.width || MAX_PHOTO_DIM) * scale));
    const height = Math.max(1, Math.round((img.height || MAX_PHOTO_DIM) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise((resolve) => {
      canvas.toBlob(
        (b) => {
          if (b) return resolve(b);
          canvas.toBlob((fallback) => resolve(fallback ?? file), 'image/jpeg', 0.82);
        },
        'image/webp',
        0.8,
      );
    });
    return blob;
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function saveMedicationPhoto(blob, factory) {
  const record = {
    id: crypto.randomUUID(),
    blob,
    mimeType: blob.type || 'image/jpeg',
    updatedAt: new Date().toISOString(),
  };
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const tx = db.transaction([MEDICATION_PHOTOS_STORE, TOMBSTONES_STORE], 'readwrite');
    tx.objectStore(MEDICATION_PHOTOS_STORE).put(record);
    tx.objectStore(TOMBSTONES_STORE).delete(tombstoneKey(MEDICATION_PHOTOS_STORE, record.id));
    tx.oncomplete = () => {
      notifyDiaryChanged({ store: MEDICATION_PHOTOS_STORE, action: 'add', id: record.id });
      resolve(record);
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function getMedicationPhoto(id, factory) {
  if (!id) return undefined;
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const req = db.transaction(MEDICATION_PHOTOS_STORE, 'readonly').objectStore(MEDICATION_PHOTOS_STORE).get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteMedicationPhoto(id, factory) {
  if (!id) return;
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const tx = db.transaction([MEDICATION_PHOTOS_STORE, TOMBSTONES_STORE], 'readwrite');
    const store = tx.objectStore(MEDICATION_PHOTOS_STORE);
    let existed = false;
    const req = store.get(id);
    req.onsuccess = () => {
      if (!req.result) return;
      existed = true;
      store.delete(id);
      tx.objectStore(TOMBSTONES_STORE).put({
        key: tombstoneKey(MEDICATION_PHOTOS_STORE, id),
        id,
        store: MEDICATION_PHOTOS_STORE,
        deletedAt: new Date().toISOString(),
      });
    };
    tx.oncomplete = () => {
      if (existed) {
        notifyDiaryChanged({ store: MEDICATION_PHOTOS_STORE, action: 'delete', id });
      }
      resolve();
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Deletes a photo blob only if no medication record and no diary entry item
// still references it, preserving historical photo references safely.
export async function deletePhotoIfUnused(photoId, factory) {
  if (!photoId) return false;
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [MEDICATIONS_STORE, ENTRIES_STORE, MEDICATION_PHOTOS_STORE, TOMBSTONES_STORE],
      'readwrite',
    );
    let meds = [];
    let entries = [];
    let photoExists = false;
    let medsDone = false;
    let entriesDone = false;
    let photoDone = false;
    let deleted = false;

    function maybeCleanup() {
      if (!medsDone || !entriesDone || !photoDone) return;
      if (!photoExists) return;
      const usedByMed = meds.some((m) => m.photoId === photoId);
      const usedByEntry = entries.some(
        (e) => e.type === 'medication' && Array.isArray(e.data?.items) && e.data.items.some((item) => item.photoId === photoId),
      );
      if (!usedByMed && !usedByEntry) {
        tx.objectStore(MEDICATION_PHOTOS_STORE).delete(photoId);
        tx.objectStore(TOMBSTONES_STORE).put({
          key: tombstoneKey(MEDICATION_PHOTOS_STORE, photoId),
          id: photoId,
          store: MEDICATION_PHOTOS_STORE,
          deletedAt: new Date().toISOString(),
        });
        deleted = true;
      }
    }

    const medReq = tx.objectStore(MEDICATIONS_STORE).getAll();
    medReq.onsuccess = () => {
      meds = medReq.result ?? [];
      medsDone = true;
      maybeCleanup();
    };

    const entryReq = tx.objectStore(ENTRIES_STORE).getAll();
    entryReq.onsuccess = () => {
      entries = entryReq.result ?? [];
      entriesDone = true;
      maybeCleanup();
    };

    const photoReq = tx.objectStore(MEDICATION_PHOTOS_STORE).get(photoId);
    photoReq.onsuccess = () => {
      photoExists = Boolean(photoReq.result);
      photoDone = true;
      maybeCleanup();
    };

    tx.oncomplete = () => {
      if (deleted) {
        notifyDiaryChanged({ store: MEDICATION_PHOTOS_STORE, action: 'delete', id: photoId });
      }
      resolve(deleted);
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
