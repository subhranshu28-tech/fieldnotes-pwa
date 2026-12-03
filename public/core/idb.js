/**
 * Small IndexedDB wrapper shared by the browser app. The service worker keeps
 * its own minimal copy because classic service workers cannot use ESM imports
 * in every browser.
 */

export const DB_NAME = 'fieldnotes';
export const DB_VERSION = 1;
export const PENDING_KEY = 'pending';

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
  });
}

export function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('notes')) {
        db.createObjectStore('notes', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getAllNotes(db) {
  const request = db.transaction('notes', 'readonly').objectStore('notes').getAll();
  return requestToPromise(request);
}

export async function putNotes(db, notes) {
  const transaction = db.transaction('notes', 'readwrite');
  const store = transaction.objectStore('notes');
  for (const note of notes) store.put(note);
  await transactionDone(transaction);
}

export async function getPending(db) {
  const record = await requestToPromise(
    db.transaction('meta', 'readonly').objectStore('meta').get(PENDING_KEY),
  );
  return record && Array.isArray(record.value) ? record.value : [];
}

export async function setPending(db, queue) {
  const transaction = db.transaction('meta', 'readwrite');
  transaction.objectStore('meta').put({ key: PENDING_KEY, value: queue });
  await transactionDone(transaction);
}
