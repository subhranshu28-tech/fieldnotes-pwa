# Fieldnotes PWA — offline-first notes with sync

A zero-dependency, portfolio-grade notes PWA. It writes to IndexedDB first, queues edits while offline, and reconciles with a tiny Node HTTP + SQLite API using deterministic last-write-wins conflict resolution.

## Problem

Note-taking apps often lose edits when a connection drops, or silently overwrite newer changes during sync. Fieldnotes keeps the local copy authoritative for the user, records a timestamp for every change, and resolves conflicts the same way on every client.

## Features

- Create, edit, and delete notes (deletes are tombstones so they sync too)
- IndexedDB persistence with a pending-sync queue
- Offline banner, sync status, pending count, and last-sync timestamp
- Service worker: cache-first app shell, network-first API GET with IndexedDB fallback
- Shared pure sync core: last-write-wins by `updatedAt`, deterministic tie-break by id and canonical payload
- Zero npm dependencies; REST API persisted with built-in `node:sqlite`
- Responsive, accessible UI with no external assets or fonts

## Stack

- Node 22.5+ built-ins only: `node:http`, `node:fs`, `node:path`, `node:url`, `node:sqlite`
- Browser APIs: IndexedDB, Service Workers, Web App Manifest, `fetch`
- ESM modules shared between browser, server, and tests
- Node built-in test runner (`node --test`)

## Exact quickstart commands

From this directory (no `npm install` needed):

```bash
node server.js
# Then open http://localhost:5173
```

Optional configuration:

```bash
PORT=8080 HOST=127.0.0.1 DB_PATH=/absolute/path/notes.sqlite node server.js
```

Tests:

```bash
node --test
```

## File map / architecture

```text
fieldnotes-pwa/
├── server.js                   # Zero-dependency HTTP server + SQLite API (GET/PUT /api/notes)
├── package.json                # ESM config, start/test scripts, no dependencies
├── README.md
├── .gitignore
├── public/
│   ├── index.html              # App markup, manifest link, module entry
│   ├── app.js                  # UI state, IndexedDB writes, sync orchestration
│   ├── styles.css              # Responsive styling
│   ├── sw.js                   # Classic service worker: shell cache + API fallback
│   ├── manifest.webmanifest    # Installable PWA metadata
│   ├── icon.svg                # Real SVG app icon
│   └── core/
│       ├── sync.js             # Pure LWW conflict resolution + queue logic (browser/server/tests)
│       └── idb.js              # Small IndexedDB wrapper used by app.js
└── tests/
    ├── sync.test.js            # Pure sync/queue unit tests
    └── smoke.test.js           # Starts server with temp DB, PUTs, GETs, stops server
```

### Data flow

1. Editing a note writes a canonical note (`id`, `title`, `body`, `updatedAt`, `deleted`) to IndexedDB and adds it to the pending queue.
2. When online, the app fetches `/api/notes` (service worker tries the network first).
3. `planSync(local, remote)` returns merged notes plus `toPush` and `toPull`.
4. Queued notes are PUT one at a time; successful uploads are acknowledged. A newer edit made during an in-flight upload stays queued.
5. Deletes are stored as tombstones and synced like any other note.

The service worker deliberately does **not** overwrite IndexedDB on a successful API GET, because the browser may hold newer unsynced edits. The app merges and persists instead.

## Offline flow and limitations

- Offline edits work normally; the UI shows an offline banner and pending count.
- On reconnect, the `online` event triggers sync automatically; **Sync now** is also available.
- Conflict rule: higher `updatedAt` wins. Equal timestamps break ties by larger note id, then larger canonical payload string. This is deterministic but not collaborative merging.
- Deletes can resurrect a note if another client edits it later (tombstones are ordinary LWW notes).
- No authentication, user accounts, permissions, or server-side validation of ownership. Anyone who can reach the API can read/write all notes.
- Clock skew between devices can make an older real-world edit win; a server-assigned timestamp would be needed for production.
- Service workers require `localhost` or HTTPS. Opening `index.html` via `file://` will not register the worker.
- SQLite uses `node:sqlite`; Node 22.5+ is required. The API is suitable for a demo, not high-concurrency production use.
- Changing app shell files requires bumping `CACHE_NAME` in `public/sw.js` to force a cache refresh.

## Environment verification notes

- **Verified here:** `node --test` passes for both pure sync tests and the HTTP/SQLite smoke test with a temporary database.
- **Not verifiable here:** browser execution, IndexedDB behavior, service worker registration, installability, and offline toggling. No browser automation or network calls were used.
- Static assets and JS were reviewed for obvious syntax issues; only Node-testable pieces have executable verification.

## Realistic next steps

1. Add authentication and per-user note ownership on the API.
2. Replace LWW with per-field conflict resolution or CRDT merges.
3. Add rich text, tags, search, and pagination for large note collections.
4. Add server-assigned revision tokens to remove clock-skew dependence.
5. Add browser E2E tests that simulate offline/online transitions and installability.
