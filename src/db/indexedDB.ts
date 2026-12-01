/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ActivityRecord,
  ConsumptionRecord,
  IdempotencyReceipt,
  LedgerTransaction,
  PointsEngineSettings,
  UserPreferences,
} from '../types';

const DB_NAME = 'nasha_ledger_db';
const DB_VERSION = 2;

export const STORES = {
  ACTIVITIES: 'activities',
  CONSUMPTIONS: 'consumptions',
  TRANSACTIONS: 'transactions',
  SETTINGS: 'settings',
  IDEMPOTENCY_RECEIPTS: 'idempotency_receipts',
} as const;

let dbInstance: IDBDatabase | null = null;
let isIndexedDBSupported = true;

/**
 * Reset database instance (useful for clean reconnections in tests or migrations)
 */
export function resetDBInstanceForTesting(): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {}
    dbInstance = null;
  }
}

function getGlobalIndexedDB(): IDBFactory | undefined {
  if (typeof window !== 'undefined' && window.indexedDB) return window.indexedDB;
  if (typeof globalThis !== 'undefined' && globalThis.indexedDB) return globalThis.indexedDB;
  return undefined;
}

function getGlobalLocalStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    if (typeof globalThis !== 'undefined' && (globalThis as any).localStorage) return (globalThis as any).localStorage;
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {}
  return null;
}

/**
 * Initializes and opens the IndexedDB database.
 */
export async function getDB(): Promise<IDBDatabase> {
  if (dbInstance) return dbInstance;

  const idb = getGlobalIndexedDB();
  if (!idb) {
    isIndexedDBSupported = false;
    throw new Error('IndexedDB is not supported in this environment.');
  }

  return new Promise((resolve, reject) => {
    try {
      const request = idb.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        const transaction = (event.target as IDBOpenDBRequest).transaction;

        if (!db.objectStoreNames.contains(STORES.ACTIVITIES)) {
          const actStore = db.createObjectStore(STORES.ACTIVITIES, { keyPath: 'id' });
          actStore.createIndex('timestamp', 'timestamp', { unique: false });
          actStore.createIndex('transactionId', 'transactionId', { unique: false });
        }

        if (!db.objectStoreNames.contains(STORES.CONSUMPTIONS)) {
          const conStore = db.createObjectStore(STORES.CONSUMPTIONS, { keyPath: 'id' });
          conStore.createIndex('timestamp', 'timestamp', { unique: false });
          conStore.createIndex('category', 'category', { unique: false });
        }

        let txStore: IDBObjectStore | null = null;
        if (!db.objectStoreNames.contains(STORES.TRANSACTIONS)) {
          txStore = db.createObjectStore(STORES.TRANSACTIONS, { keyPath: 'id' });
          txStore.createIndex('timestamp', 'timestamp', { unique: false });
          txStore.createIndex('activityId', 'activityId', { unique: false });
          txStore.createIndex('status', 'status', { unique: false });
          txStore.createIndex('clientRequestId', 'clientRequestId', { unique: false });
        } else if (transaction) {
          txStore = transaction.objectStore(STORES.TRANSACTIONS);
          if (txStore && !txStore.indexNames.contains('clientRequestId')) {
            txStore.createIndex('clientRequestId', 'clientRequestId', { unique: false });
          }
        }

        if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
          db.createObjectStore(STORES.SETTINGS, { keyPath: 'key' });
        }

        if (!db.objectStoreNames.contains(STORES.IDEMPOTENCY_RECEIPTS)) {
          const receiptStore = db.createObjectStore(STORES.IDEMPOTENCY_RECEIPTS, { keyPath: 'clientRequestId' });
          receiptStore.createIndex('createdAt', 'createdAt', { unique: false });
          receiptStore.createIndex('transactionId', 'transactionId', { unique: false });
        }
      };

      request.onsuccess = (event) => {
        dbInstance = (event.target as IDBOpenDBRequest).result;
        resolve(dbInstance);
      };

      request.onerror = (event) => {
        console.warn('IndexedDB failed to open, falling back to LocalStorage', event);
        isIndexedDBSupported = false;
        reject((event.target as IDBOpenDBRequest).error);
      };
    } catch (err) {
      console.warn('Error opening IndexedDB, falling back to LocalStorage', err);
      isIndexedDBSupported = false;
      reject(err);
    }
  });
}

/**
 * LocalStorage Fallback Helpers
 */
const LS_KEYS = {
  [STORES.ACTIVITIES]: 'nasha_ls_activities',
  [STORES.CONSUMPTIONS]: 'nasha_ls_consumptions',
  [STORES.TRANSACTIONS]: 'nasha_ls_transactions',
  [STORES.SETTINGS]: 'nasha_ls_settings',
  [STORES.IDEMPOTENCY_RECEIPTS]: 'nasha_ls_idempotency_receipts',
};

function readFromLocalStorage<T>(key: string, defaultValue: T): T {
  try {
    const ls = getGlobalLocalStorage();
    if (!ls) return defaultValue;
    const raw = ls.getItem(key);
    return raw ? JSON.parse(raw) : defaultValue;
  } catch (e) {
    console.error('LocalStorage read error:', e);
    return defaultValue;
  }
}

function writeToLocalStorage<T>(key: string, value: T): void {
  try {
    const ls = getGlobalLocalStorage();
    if (!ls) return;
    ls.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.error('LocalStorage write error:', e);
  }
}

/**
 * Generic GetAll from Object Store
 */
export async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  try {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const request = store.getAll();

      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    // LocalStorage fallback
    const lsKey = LS_KEYS[storeName as keyof typeof LS_KEYS];
    if (lsKey) {
      return readFromLocalStorage<T[]>(lsKey, []);
    }
    return [];
  }
}

/**
 * Generic Put into Object Store
 */
export async function putIntoStore<T extends { id?: string; key?: string }>(
  storeName: string,
  item: T
): Promise<void> {
  try {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const request = store.put(item);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    // LocalStorage fallback
    const lsKey = LS_KEYS[storeName as keyof typeof LS_KEYS];
    if (lsKey) {
      const list = readFromLocalStorage<any[]>(lsKey, []);
      const idKey = item.id !== undefined ? 'id' : 'key';
      const existingIdx = list.findIndex((x) => x[idKey] === (item as any)[idKey]);
      if (existingIdx >= 0) {
        list[existingIdx] = item;
      } else {
        list.push(item);
      }
      writeToLocalStorage(lsKey, list);
    }
  }
}

/**
 * Generic Delete from Object Store
 */
export async function deleteFromStore(storeName: string, key: string): Promise<void> {
  try {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const request = store.delete(key);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    // LocalStorage fallback
    const lsKey = LS_KEYS[storeName as keyof typeof LS_KEYS];
    if (lsKey) {
      const list = readFromLocalStorage<any[]>(lsKey, []);
      const filtered = list.filter((x) => x.id !== key && x.key !== key);
      writeToLocalStorage(lsKey, filtered);
    }
  }
}

/**
 * Bulk Put into Object Store
 */
export async function bulkPutIntoStore<T>(storeName: string, items: T[]): Promise<void> {
  try {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);

      items.forEach((item) => store.put(item));

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    const lsKey = LS_KEYS[storeName as keyof typeof LS_KEYS];
    if (lsKey) {
      writeToLocalStorage(lsKey, items);
    }
  }
}

/**
 * Clear Object Store
 */
export async function clearStore(storeName: string): Promise<void> {
  try {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const request = store.clear();

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    const lsKey = LS_KEYS[storeName as keyof typeof LS_KEYS];
    if (lsKey) {
      writeToLocalStorage(lsKey, []);
    }
  }
}

/**
 * Clear All Stores (Full Reset)
 */
export async function clearAllStores(): Promise<void> {
  for (const store of Object.values(STORES)) {
    await clearStore(store);
  }
}

/**
 * Settings helpers
 */
export async function loadSetting<T>(key: string, defaultValue: T): Promise<T> {
  try {
    const db = await getDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORES.SETTINGS, 'readonly');
      const store = tx.objectStore(STORES.SETTINGS);
      const request = store.get(key);

      request.onsuccess = () => {
        if (request.result && request.result.value !== undefined) {
          resolve(request.result.value);
        } else {
          resolve(defaultValue);
        }
      };
      request.onerror = () => resolve(defaultValue);
    });
  } catch (err) {
    const ls = getGlobalLocalStorage();
    const lsVal = ls ? ls.getItem(`nasha_setting_${key}`) : null;
    return lsVal ? JSON.parse(lsVal) : defaultValue;
  }
}

export async function saveSetting<T>(key: string, value: T): Promise<void> {
  try {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORES.SETTINGS, 'readwrite');
      const store = tx.objectStore(STORES.SETTINGS);
      const request = store.put({ key, value });

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    try {
      const ls = getGlobalLocalStorage();
      if (ls) {
        ls.setItem(`nasha_setting_${key}`, JSON.stringify(value));
      }
    } catch (e) {
      console.error(e);
    }
  }
}

export interface AtomicEntryResult {
  receipt: IdempotencyReceipt;
  isDuplicate: boolean;
}

/**
 * Executes an atomic readwrite transaction across the target record store,
 * the transactions ledger store, and the idempotency_receipts store.
 *
 * Guarantees:
 * 1. If clientRequestId was already processed, returns the exact original receipt
 *    with isDuplicate = true without creating duplicate records or modifying balance.
 * 2. If clientRequestId is fresh, atomically inserts record, transaction, and receipt.
 * 3. If an error or abort occurs, all changes roll back together.
 * 4. Resolves exactly once without conflicting resolution paths.
 */
export async function executeAtomicEntry(params: {
  clientRequestId: string;
  record: ActivityRecord | ConsumptionRecord;
  transaction: LedgerTransaction;
  storeName: typeof STORES.ACTIVITIES | typeof STORES.CONSUMPTIONS;
  currentBalance: number;
}): Promise<AtomicEntryResult> {
  const { clientRequestId, record, transaction, storeName, currentBalance } = params;

  if (!clientRequestId || typeof clientRequestId !== 'string') {
    throw new Error('clientRequestId is required for atomic entries');
  }

  try {
    const db = await getDB();

    return new Promise<AtomicEntryResult>((resolve, reject) => {
      let settled = false;

      const safeResolve = (result: AtomicEntryResult) => {
        if (!settled) {
          settled = true;
          resolve(result);
        }
      };

      const safeReject = (err: any) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      };

      const tx = db.transaction([storeName, STORES.TRANSACTIONS, STORES.IDEMPOTENCY_RECEIPTS], 'readwrite');
      const receiptsStore = tx.objectStore(STORES.IDEMPOTENCY_RECEIPTS);

      let existingReceipt: IdempotencyReceipt | null = null;
      let newReceipt: IdempotencyReceipt | null = null;

      // 1. Query idempotency store inside the single atomic transaction
      const checkReq = receiptsStore.get(clientRequestId);

      checkReq.onsuccess = () => {
        if (checkReq.result) {
          // Duplicate detected: capture the original receipt and queue no writes.
          existingReceipt = checkReq.result as IdempotencyReceipt;
          return;
        }

        // 2. Fresh entry: calculate authoritative balance immediately after this transaction
        const resultingBalance = Math.round((currentBalance + transaction.points + Number.EPSILON) * 100) / 100;
        newReceipt = {
          clientRequestId,
          status: 'completed',
          actionType: storeName === STORES.ACTIVITIES ? 'activity' : 'consumption',
          recordId: record.id,
          transactionId: transaction.id,
          pointsAwarded: transaction.points,
          resultingBalance,
          createdAt: new Date().toISOString(),
        };

        const recordStore = tx.objectStore(storeName);
        const txStore = tx.objectStore(STORES.TRANSACTIONS);

        recordStore.put(record);
        txStore.put(transaction);
        receiptsStore.put(newReceipt);
      };

      checkReq.onerror = () => {
        safeReject(checkReq.error || new Error('Failed to query idempotency receipt'));
      };

      tx.oncomplete = () => {
        if (existingReceipt) {
          safeResolve({ receipt: existingReceipt, isDuplicate: true });
        } else if (newReceipt) {
          safeResolve({ receipt: newReceipt, isDuplicate: false });
        } else {
          safeReject(new Error('Transaction completed without creating or locating receipt'));
        }
      };

      tx.onerror = () => {
        safeReject(tx.error || new Error('IndexedDB atomic transaction failed'));
      };

      tx.onabort = () => {
        if (!settled) {
          safeReject(tx.error || new Error('IndexedDB atomic transaction was aborted'));
        }
      };
    });
  } catch (err) {
    // LocalStorage Fallback for non-browser or non-IndexedDB environments
    return executeAtomicEntryLocalStorage(params);
  }
}

/**
 * LocalStorage atomic fallback helper
 */
function executeAtomicEntryLocalStorage(params: {
  clientRequestId: string;
  record: ActivityRecord | ConsumptionRecord;
  transaction: LedgerTransaction;
  storeName: typeof STORES.ACTIVITIES | typeof STORES.CONSUMPTIONS;
  currentBalance: number;
}): AtomicEntryResult {
  const { clientRequestId, record, transaction, storeName, currentBalance } = params;
  const receiptsKey = LS_KEYS[STORES.IDEMPOTENCY_RECEIPTS];
  const receipts = readFromLocalStorage<IdempotencyReceipt[]>(receiptsKey, []);

  const existing = receipts.find((r) => r.clientRequestId === clientRequestId);
  if (existing) {
    return { receipt: existing, isDuplicate: true };
  }

  const resultingBalance = Math.round((currentBalance + transaction.points + Number.EPSILON) * 100) / 100;
  const newReceipt: IdempotencyReceipt = {
    clientRequestId,
    status: 'completed',
    actionType: storeName === STORES.ACTIVITIES ? 'activity' : 'consumption',
    recordId: record.id,
    transactionId: transaction.id,
    pointsAwarded: transaction.points,
    resultingBalance,
    createdAt: new Date().toISOString(),
  };

  const recordKey = LS_KEYS[storeName];
  const records = readFromLocalStorage<any[]>(recordKey, []);
  records.push(record);

  const txKey = LS_KEYS[STORES.TRANSACTIONS];
  const txs = readFromLocalStorage<any[]>(txKey, []);
  txs.push(transaction);

  receipts.push(newReceipt);

  writeToLocalStorage(recordKey, records);
  writeToLocalStorage(txKey, txs);
  writeToLocalStorage(receiptsKey, receipts);

  return { receipt: newReceipt, isDuplicate: false };
}

/**
 * Query an idempotency receipt by clientRequestId.
 */
export async function getIdempotencyReceipt(clientRequestId: string): Promise<IdempotencyReceipt | null> {
  try {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORES.IDEMPOTENCY_RECEIPTS, 'readonly');
      const store = tx.objectStore(STORES.IDEMPOTENCY_RECEIPTS);
      const req = store.get(clientRequestId);
      req.onsuccess = () => resolve((req.result as IdempotencyReceipt) || null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    const receiptsKey = LS_KEYS[STORES.IDEMPOTENCY_RECEIPTS];
    const receipts = readFromLocalStorage<IdempotencyReceipt[]>(receiptsKey, []);
    return receipts.find((r) => r.clientRequestId === clientRequestId) || null;
  }
}

