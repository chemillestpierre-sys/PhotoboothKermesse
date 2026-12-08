import {LogoSide, PhotoRecord, PrintFormat} from '../types';

const DB_NAME = 'kermesse_photobooth_db';
const DB_VERSION = 2;
const PHOTOS_STORE = 'photos';
const LOGOS_STORE = 'logos';
export const DEFAULT_LEGACY_EVENT_ID = 'kermesse-2027';

interface StoredLogoRecord {
  key: string;
  eventId: string;
  side: LogoSide;
  blob: Blob;
  updatedAt: number;
}

function makeLogoKey(eventId: string, side: LogoSide): string {
  return `${eventId}:${side}`;
}

function openRawDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      const tx = request.transaction;

      let photosStore: IDBObjectStore;
      if (!db.objectStoreNames.contains(PHOTOS_STORE)) {
        photosStore = db.createObjectStore(PHOTOS_STORE, {keyPath: 'id'});
        photosStore.createIndex('createdAt', 'createdAt', {unique: false});
        photosStore.createIndex('eventId', 'eventId', {unique: false});
      } else if (tx) {
        photosStore = tx.objectStore(PHOTOS_STORE);
        if (!photosStore.indexNames.contains('createdAt')) {
          photosStore.createIndex('createdAt', 'createdAt', {unique: false});
        }
        if (!photosStore.indexNames.contains('eventId')) {
          photosStore.createIndex('eventId', 'eventId', {unique: false});
        }
      }

      if (!db.objectStoreNames.contains(LOGOS_STORE)) {
        const logosStore = db.createObjectStore(LOGOS_STORE, {keyPath: 'key'});
        logosStore.createIndex('eventId', 'eventId', {unique: false});
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Erreur IndexedDB'));
  });
}

let migrationPromise: Promise<void> | null = null;

async function ensureLegacyPhotosMigrated(): Promise<void> {
  if (migrationPromise) {
    return migrationPromise;
  }

  migrationPromise = (async () => {
    const db = await openRawDB();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(PHOTOS_STORE, 'readwrite');
        const store = tx.objectStore(PHOTOS_STORE);
        const req = store.getAll();
        req.onsuccess = () => {
          const rows = (req.result as Partial<PhotoRecord>[]) || [];
          for (const row of rows) {
            if (!row.eventId && row.id) {
              store.put({
                ...row,
                eventId: DEFAULT_LEGACY_EVENT_ID,
              });
            }
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () =>
          reject(tx.error ?? new Error('Erreur de migration des photos'));
      });
    } finally {
      db.close();
    }
  })().catch(() => {
    migrationPromise = null;
  });

  return migrationPromise;
}

async function openDB(): Promise<IDBDatabase> {
  await ensureLegacyPhotosMigrated();
  return openRawDB();
}

export async function savePhoto(record: PhotoRecord): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTOS_STORE, 'readwrite');
    tx.objectStore(PHOTOS_STORE).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Impossible d’enregistrer la photo'));
    };
  });
}

export async function getPhotosByEvent(eventId: string): Promise<PhotoRecord[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTOS_STORE, 'readonly');
    const store = tx.objectStore(PHOTOS_STORE);
    const index = store.index('eventId');
    const request = index.getAll(IDBKeyRange.only(eventId));
    request.onsuccess = () => {
      db.close();
      const rows = (request.result as PhotoRecord[]) || [];
      rows.sort((a, b) => b.createdAt - a.createdAt);
      resolve(rows);
    };
    request.onerror = () => {
      db.close();
      reject(request.error ?? new Error('Impossible de lire les photos'));
    };
  });
}

export async function getPhotoCountByEvent(eventId: string): Promise<number> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTOS_STORE, 'readonly');
    const store = tx.objectStore(PHOTOS_STORE);
    const index = store.index('eventId');
    const request = index.count(IDBKeyRange.only(eventId));
    request.onsuccess = () => {
      db.close();
      resolve(request.result || 0);
    };
    request.onerror = () => {
      db.close();
      reject(request.error ?? new Error('Impossible de compter les photos'));
    };
  });
}

export async function incrementPhotoPrintCount(
  id: string,
  format: PrintFormat = 'single',
): Promise<number> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTOS_STORE, 'readwrite');
    const store = tx.objectStore(PHOTOS_STORE);
    const getReq = store.get(id);
    let updatedCount = 1;

    getReq.onsuccess = () => {
      const existing = getReq.result as PhotoRecord | undefined;
      if (existing) {
        if (format === 'miniatures4') {
          updatedCount = (existing.miniaturesPrintCount || 0) + 1;
          store.put({...existing, miniaturesPrintCount: updatedCount});
        } else {
          updatedCount = (existing.printCount || 0) + 1;
          store.put({...existing, printCount: updatedCount});
        }
      }
    };
    tx.oncomplete = () => {
      db.close();
      resolve(updatedCount);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Erreur de mise à jour'));
    };
  });
}

export async function deletePhoto(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTOS_STORE, 'readwrite');
    tx.objectStore(PHOTOS_STORE).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Impossible de supprimer la photo'));
    };
  });
}

export async function clearPhotosForEvent(eventId: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTOS_STORE, 'readwrite');
    const store = tx.objectStore(PHOTOS_STORE);
    const index = store.index('eventId');
    const cursorReq = index.openKeyCursor(IDBKeyRange.only(eventId));
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        store.delete(cursor.primaryKey);
        cursor.continue();
      }
    };
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Impossible de tout effacer'));
    };
  });
}

export async function saveEventLogo(
  eventId: string,
  side: LogoSide,
  blob: Blob,
): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LOGOS_STORE, 'readwrite');
    const record: StoredLogoRecord = {
      key: makeLogoKey(eventId, side),
      eventId,
      side,
      blob,
      updatedAt: Date.now(),
    };
    tx.objectStore(LOGOS_STORE).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Impossible d’enregistrer le logo'));
    };
  });
}

export async function getEventLogo(
  eventId: string,
  side: LogoSide,
): Promise<Blob | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LOGOS_STORE, 'readonly');
    const req = tx.objectStore(LOGOS_STORE).get(makeLogoKey(eventId, side));
    req.onsuccess = () => {
      db.close();
      const row = req.result as StoredLogoRecord | undefined;
      resolve(row?.blob ?? null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error ?? new Error('Impossible de lire le logo'));
    };
  });
}

export async function deleteEventLogo(
  eventId: string,
  side: LogoSide,
): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LOGOS_STORE, 'readwrite');
    tx.objectStore(LOGOS_STORE).delete(makeLogoKey(eventId, side));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Impossible de supprimer le logo'));
    };
  });
}

export async function copyEventLogos(
  fromEventId: string,
  toEventId: string,
): Promise<void> {
  const [leftBlob, rightBlob] = await Promise.all([
    getEventLogo(fromEventId, 'left'),
    getEventLogo(fromEventId, 'right'),
  ]);
  const tasks: Promise<void>[] = [];
  if (leftBlob) tasks.push(saveEventLogo(toEventId, 'left', leftBlob));
  if (rightBlob) tasks.push(saveEventLogo(toEventId, 'right', rightBlob));
  await Promise.all(tasks);
}

export async function deleteAllDataForEvent(eventId: string): Promise<void> {
  await clearPhotosForEvent(eventId);
  await Promise.all([
    deleteEventLogo(eventId, 'left'),
    deleteEventLogo(eventId, 'right'),
  ]);
}
