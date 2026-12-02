// ============================================================
// IndexedDB 持久化:无第三方依赖的薄封装
// 库:aircraft / seatSpecs / layouts / luminaires / scenarios / meta
// ============================================================

const DB_NAME = 'cabin-moodlight-studio';
const DB_VERSION = 1;

export type StoreName =
  | 'aircraft'
  | 'seatSpecs'
  | 'layouts'
  | 'luminaires'
  | 'scenarios'
  | 'meta';

const STORES: StoreName[] = ['aircraft', 'seatSpecs', 'layouts', 'luminaires', 'scenarios', 'meta'];

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const idb = {
  async getAll<T>(store: StoreName): Promise<T[]> {
    return tx(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
  },

  async get<T>(store: StoreName, id: string): Promise<T | undefined> {
    return tx(store, 'readonly', (s) => s.get(id) as IDBRequest<T | undefined>);
  },

  async put<T extends { id: string }>(store: StoreName, value: T): Promise<void> {
    await tx(store, 'readwrite', (s) => s.put(value));
  },

  async putAll<T extends { id: string }>(store: StoreName, items: T[]): Promise<void> {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction(store, 'readwrite');
      const s = t.objectStore(store);
      for (const item of items) s.put(item);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  },

  async remove(store: StoreName, id: string): Promise<void> {
    await tx(store, 'readwrite', (s) => s.delete(id));
  },

  async clear(store: StoreName): Promise<void> {
    await tx(store, 'readwrite', (s) => s.clear());
  },

  async count(store: StoreName): Promise<number> {
    return tx(store, 'readonly', (s) => s.count());
  },
};
