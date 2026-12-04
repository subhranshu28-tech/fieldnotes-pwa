# Fieldnotes PWA

**An offline-first notes app with a service worker, a sync queue, and last-write-wins conflict resolution.**

![Node](https://img.shields.io/badge/node-%3E%3D22.5-339933?logo=node.js&logoColor=white)
![Runtime dependencies](https://img.shields.io/badge/runtime%20deps-0-2ea44f)
![Tests](https://img.shields.io/badge/tests-node%20--test-4c1)

Fieldnotes is a small Progressive Web App that keeps working when the network does not. Notes are stored locally in the browser, queued while offline, and reconciled against a SQLite-backed server using deterministic last-write-wins. Deletions are tombstones, so a note removed on one device does not reappear from another.

## Highlights

- Installable PWA with a manifest and service worker
- Notes stored in IndexedDB, with the app shell cached for offline use
- Local-first editing that survives reloads and offline periods
- Background sync queue for pending changes
- Last-write-wins merge keyed by `updatedAt`, with deterministic tie-breaking
- Tombstones (`deleted: true`) so deletions propagate instead of resurrecting notes
- Small Node server with SQLite persistence
- Shared sync module usable by the browser, the server, and tests
- Zero runtime dependencies

## Quick start

Requires **Node.js 22.5+** (for the built-in `node:sqlite` module).

```bash
npm start
# Fieldnotes listening on http://localhost:5173
```

Open <http://localhost:5173>, then try adding notes with the network disabled in DevTools. The service worker serves the shell offline and the queue flushes when connectivity returns.

No `npm install` is required. Run the tests with:

```bash
npm test
```

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/notes` | Return all stored notes |
| `PUT` | `/api/notes` | Upsert one note (or `{ "note": ... }`) |

A note is:

```json
{
  "id": "note-1",
  "title": "Packing list",
  "body": "Tent, stove, headlamp",
  "updatedAt": 1764800000000,
  "deleted": false
}
```

The server normalizes the payload, compares it with the stored note using the same rules as the client, keeps the newer version, and returns the winning note. Invalid payloads get a `400` with an explanatory error.

## Conflict resolution

`public/core/sync.js` is pure and environment-agnostic — no DOM, no `fetch`, no Node APIs. Given two versions of a note:

1. The higher `updatedAt` wins.
2. On a tie, the larger note `id` wins.
3. If the ids also match, a canonical payload string breaks the tie.

Because the rule is total and deterministic, every client converges on the same result without a central coordinator.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `5173` | HTTP port |
| `HOST` | `0.0.0.0` | Bind address |
| `DB_PATH` | `./fieldnotes.sqlite` | SQLite database file |

## Project layout

```
fieldnotes-pwa/
├── server.js              # Static file server + notes API
├── public/
│   ├── index.html         # App shell
│   ├── app.js             # UI, local storage, sync orchestration
│   ├── sw.js              # Service worker / offline cache
│   ├── manifest.webmanifest
│   ├── core/idb.js        # IndexedDB wrapper
│   └── core/sync.js       # Pure normalization + merge logic (shared)
└── tests/
    ├── sync.test.js       # Merge, queue, and normalization rules
    └── smoke.test.js      # Server smoke test
```

## Notes and limitations

- The server is single-user: there is no authentication or per-user partitioning.
- "Offline-first" here means local persistence plus a sync queue, not peer-to-peer sync.
- The service worker is intentionally simple; bump the cache name when shipping new static assets.
- SQLite is local to the server process, so this is a single-host design.

---

Part of [@subhranshu28-tech](https://github.com/subhranshu28-tech)'s project collection.
