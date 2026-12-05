import type { DocJsonSnapshot } from './conflicts';

export interface OfflineBaseSnapshotRecord {
  key: string;
  userId: string;
  projectId: string;
  savedAt: number;
  binaryUpdate: number[];
  jsonState: DocJsonSnapshot;
}

export interface VersionHistorySnapshot {
  id: string;
  projectId: string;
  userId: string;
  label: string;
  createdAt: number;
  binaryUpdate: number[];
  jsonState: DocJsonSnapshot;
}

const DB_NAME = 'devstudio_offline_snapshots_v1';
const DB_VERSION = 1;
const BASE_STORE = 'base_snapshots';
const VERSION_STORE = 'version_snapshots';

const memoryBaseStore = new Map<string, OfflineBaseSnapshotRecord>();
const memoryVersionStore = new Map<string, VersionHistorySnapshot[]>();

function makeBaseKey(userId: string, projectId: string): string {
  return `${userId}::${projectId}`;
}

function openSnapshotDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(BASE_STORE)) {
          db.createObjectStore(BASE_STORE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(VERSION_STORE)) {
          const store = db.createObjectStore(VERSION_STORE, { keyPath: 'id' });
          store.createIndex('by_project', 'projectId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveOfflineBaseSnapshot(params: {
  userId: string;
  projectId: string;
  binaryUpdate: Uint8Array;
  jsonState: DocJsonSnapshot;
}): Promise<OfflineBaseSnapshotRecord> {
  const key = makeBaseKey(params.userId, params.projectId);
  const record: OfflineBaseSnapshotRecord = {
    key,
    userId: params.userId,
    projectId: params.projectId,
    savedAt: Date.now(),
    binaryUpdate: Array.from(params.binaryUpdate),
    jsonState: params.jsonState,
  };
  memoryBaseStore.set(key, record);

  const db = await openSnapshotDb();
  if (!db) return record;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BASE_STORE, 'readwrite');
      tx.objectStore(BASE_STORE).put(record);
      tx.oncomplete = () => {
        db.close();
        resolve(record);
      };
      tx.onerror = () => {
        db.close();
        resolve(record);
      };
    } catch {
      db.close();
      resolve(record);
    }
  });
}

export async function loadOfflineBaseSnapshot(
  userId: string,
  projectId: string,
): Promise<OfflineBaseSnapshotRecord | null> {
  const key = makeBaseKey(userId, projectId);
  const db = await openSnapshotDb();
  if (!db) {
    return memoryBaseStore.get(key) ?? null;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BASE_STORE, 'readonly');
      const req = tx.objectStore(BASE_STORE).get(key);
      req.onsuccess = () => {
        const res = (req.result as OfflineBaseSnapshotRecord | undefined) ?? null;
        db.close();
        resolve(res ?? memoryBaseStore.get(key) ?? null);
      };
      req.onerror = () => {
        db.close();
        resolve(memoryBaseStore.get(key) ?? null);
      };
    } catch {
      db.close();
      resolve(memoryBaseStore.get(key) ?? null);
    }
  });
}

export async function clearOfflineBaseSnapshot(
  userId: string,
  projectId: string,
): Promise<void> {
  const key = makeBaseKey(userId, projectId);
  memoryBaseStore.delete(key);

  const db = await openSnapshotDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BASE_STORE, 'readwrite');
      tx.objectStore(BASE_STORE).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function saveVersionSnapshot(params: {
  userId: string;
  projectId: string;
  label: string;
  binaryUpdate: Uint8Array;
  jsonState: DocJsonSnapshot;
}): Promise<VersionHistorySnapshot> {
  const snapshot: VersionHistorySnapshot = {
    id: `${params.projectId}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`,
    projectId: params.projectId,
    userId: params.userId,
    label: params.label,
    createdAt: Date.now(),
    binaryUpdate: Array.from(params.binaryUpdate),
    jsonState: params.jsonState,
  };

  const list = memoryVersionStore.get(params.projectId) ?? [];
  memoryVersionStore.set(params.projectId, [snapshot, ...list].slice(0, 40));

  const db = await openSnapshotDb();
  if (!db) return snapshot;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(VERSION_STORE, 'readwrite');
      tx.objectStore(VERSION_STORE).put(snapshot);
      tx.oncomplete = () => {
        db.close();
        resolve(snapshot);
      };
      tx.onerror = () => {
        db.close();
        resolve(snapshot);
      };
    } catch {
      db.close();
      resolve(snapshot);
    }
  });
}

export async function listVersionSnapshots(
  projectId: string,
): Promise<VersionHistorySnapshot[]> {
  const db = await openSnapshotDb();
  if (!db) {
    return memoryVersionStore.get(projectId) ?? [];
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(VERSION_STORE, 'readonly');
      const index = tx.objectStore(VERSION_STORE).index('by_project');
      const req = index.getAll(projectId);
      req.onsuccess = () => {
        const items = (req.result as VersionHistorySnapshot[] | undefined) ?? [];
        items.sort((a, b) => b.createdAt - a.createdAt);
        db.close();
        resolve(items);
      };
      req.onerror = () => {
        db.close();
        resolve(memoryVersionStore.get(projectId) ?? []);
      };
    } catch {
      db.close();
      resolve(memoryVersionStore.get(projectId) ?? []);
    }
  });
}
