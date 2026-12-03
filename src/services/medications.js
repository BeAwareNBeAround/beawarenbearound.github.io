// Device-local baseline medication regimen store (PLAN18 M25).
// Supports active regimens and linked dose-adjustment / discontinuation history
// so historical calendar slots and future Level B reports stay accurate.
import {
  MEDICATIONS_STORE,
  TOMBSTONES_STORE,
  notifyDiaryChanged,
  openDiaryDb,
  tombstoneKey,
} from './diaryDb';
import { DEFAULT_MEDICATION_ICON, DEFAULT_MEDICATION_ICON_COLOR } from '../utils/medicationDisplay';

function previousDayIso(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

export async function addMedication(input, factory) {
  const now = new Date().toISOString();
  const record = {
    id: crypto.randomUUID(),
    drugId: input.drugId ?? null,
    name: input.name ?? '',
    photoId: input.photoId ?? null,
    icon: input.icon ?? DEFAULT_MEDICATION_ICON,
    iconColor: input.iconColor ?? DEFAULT_MEDICATION_ICON_COLOR,
    defaultDose: input.defaultDose ?? '',
    unit: input.unit ?? 'mg',
    scheduleType: input.scheduleType ?? 'scheduled',
    frequency: input.frequency ?? (input.scheduleType === 'prn' ? 'PRN' : 'BID'),
    slots: Array.isArray(input.slots) ? input.slots : [],
    prnDose: input.prnDose ?? '',
    startDate: input.startDate ?? new Date().toISOString().slice(0, 10),
    endDate: null,
    status: 'active',
    changeType: input.changeType ?? 'initial',
    changeReason: input.changeReason ?? '',
    outcomeNotes: input.outcomeNotes ?? '',
    previousId: input.previousId ?? null,
    createdAt: now,
    updatedAt: now,
  };
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const tx = db.transaction([MEDICATIONS_STORE, TOMBSTONES_STORE], 'readwrite');
    tx.objectStore(MEDICATIONS_STORE).put(record);
    tx.objectStore(TOMBSTONES_STORE).delete(tombstoneKey(MEDICATIONS_STORE, record.id));
    tx.oncomplete = () => {
      notifyDiaryChanged({ store: MEDICATIONS_STORE, action: 'add', id: record.id });
      resolve(record);
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function getMedication(id, factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const req = db.transaction(MEDICATIONS_STORE, 'readonly').objectStore(MEDICATIONS_STORE).get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listMedications(factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const req = db.transaction(MEDICATIONS_STORE, 'readonly').objectStore(MEDICATIONS_STORE).getAll();
    req.onsuccess = () => {
      const items = req.result ?? [];
      items.sort((a, b) => (b.startDate || '').localeCompare(a.startDate || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function updateMedication(id, patch, factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const tx = db.transaction([MEDICATIONS_STORE, TOMBSTONES_STORE], 'readwrite');
    const store = tx.objectStore(MEDICATIONS_STORE);
    let updated;
    const req = store.get(id);
    req.onsuccess = () => {
      const existing = req.result;
      if (!existing) return;
      updated = {
        ...existing,
        ...patch,
        id: existing.id,
        createdAt: existing.createdAt,
        updatedAt: new Date().toISOString(),
      };
      store.put(updated);
      tx.objectStore(TOMBSTONES_STORE).delete(tombstoneKey(MEDICATIONS_STORE, id));
    };
    tx.oncomplete = () => {
      if (updated) {
        notifyDiaryChanged({ store: MEDICATIONS_STORE, action: 'update', id });
      }
      resolve(updated);
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Closes the existing medication record (status = 'discontinued', endDate =
// day before new startDate) and inserts a linked active successor record in
// one atomic transaction so historical slots remain intact.
export async function adjustMedicationDose(id, adjustment, factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const tx = db.transaction([MEDICATIONS_STORE, TOMBSTONES_STORE], 'readwrite');
    const store = tx.objectStore(MEDICATIONS_STORE);
    let created;
    const req = store.get(id);
    req.onsuccess = () => {
      const existing = req.result;
      if (!existing) return;
      const now = new Date().toISOString();
      const newStartDate = adjustment.startDate || now.slice(0, 10);
      const prevEndDate = newStartDate > existing.startDate ? previousDayIso(newStartDate) : existing.startDate;

      store.put({
        ...existing,
        status: 'discontinued',
        endDate: prevEndDate,
        updatedAt: now,
      });

      created = {
        ...existing,
        ...adjustment,
        id: crypto.randomUUID(),
        startDate: newStartDate,
        endDate: null,
        status: 'active',
        changeType: adjustment.changeType ?? 'increased',
        changeReason: adjustment.changeReason ?? '',
        outcomeNotes: adjustment.outcomeNotes ?? '',
        previousId: existing.id,
        createdAt: now,
        updatedAt: now,
      };
      store.put(created);
      tx.objectStore(TOMBSTONES_STORE).delete(tombstoneKey(MEDICATIONS_STORE, created.id));
    };
    tx.oncomplete = () => {
      if (created) {
        notifyDiaryChanged({ store: MEDICATIONS_STORE, action: 'adjust', id: created.id });
      }
      resolve(created);
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function stopMedication(id, { endDate, changeReason = '', outcomeNotes = '' } = {}, factory) {
  return updateMedication(
    id,
    {
      status: 'discontinued',
      endDate: endDate || new Date().toISOString().slice(0, 10),
      changeType: 'stopped',
      changeReason,
      outcomeNotes,
    },
    factory,
  );
}

export async function deleteMedication(id, factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const tx = db.transaction([MEDICATIONS_STORE, TOMBSTONES_STORE], 'readwrite');
    const store = tx.objectStore(MEDICATIONS_STORE);
    let existed = false;
    const req = store.get(id);
    req.onsuccess = () => {
      if (!req.result) return;
      existed = true;
      store.delete(id);
      tx.objectStore(TOMBSTONES_STORE).put({
        key: tombstoneKey(MEDICATIONS_STORE, id),
        id,
        store: MEDICATIONS_STORE,
        deletedAt: new Date().toISOString(),
      });
    };
    tx.oncomplete = () => {
      if (existed) {
        notifyDiaryChanged({ store: MEDICATIONS_STORE, action: 'delete', id });
      }
      resolve();
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
