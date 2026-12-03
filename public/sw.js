/* Classic service worker (no ESM imports) for maximum browser compatibility. */

const CACHE_NAME = 'fieldnotes-shell-v1';
const APP_SHELL = [
  '/',
  '/index.html',
  '/app.js',
  '/styles.css',
  '/core/sync.js',
  '/core/idb.js',
  '/manifest.webmanifest',
  '/icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    event.respondWith(handleApi(request));
    return;
  }
  if (request.method === 'GET') {
    event.respondWith(handleAppShell(request));
  }
});

async function handleAppShell(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') cache.put(request, response.clone());
    return response;
  } catch (error) {
    if (request.mode === 'navigate') {
      const fallback = await cache.match('/index.html');
      if (fallback) return fallback;
    }
    return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
  }
}

async function handleApi(request) {
  if (request.method === 'GET') {
    try {
      const response = await fetch(request);
      if (!response.ok) throw new Error(`API returned ${response.status}`);
      // Do not overwrite IndexedDB here: local edits may be queued and newer.
      return response;
    } catch {
      const notes = await readLocalNotes();
      return jsonResponse({ notes });
    }
  }

  try {
    return await fetch(request);
  } catch {
    return jsonResponse({ error: 'Offline: write is not possible right now.' }, 503);
  }
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/* Minimal IDB helpers: the app has a richer shared wrapper in /core/idb.js. */
function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('fieldnotes', 1);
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

async function readLocalNotes() {
  try {
    const db = await openDb();
    const notes = await new Promise((resolve, reject) => {
      const request = db.transaction('notes', 'readonly').objectStore('notes').getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return notes;
  } catch {
    return [];
  }
}
