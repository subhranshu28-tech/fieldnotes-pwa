import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { normalizeNote, resolveNotes } from './public/core/sync.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const DEFAULT_DB_PATH = process.env.DB_PATH || path.join(ROOT, 'fieldnotes.sqlite');
const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || '0.0.0.0';
const MAX_BODY_BYTES = 64 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, 'Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text.trim() === '' ? {} : JSON.parse(text));
      } catch {
        reject(new HttpError(400, 'Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function readNotes(db) {
  const rows = db
    .prepare('SELECT id, title, body, updatedAt, deleted FROM notes')
    .all();
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    updatedAt: row.updatedAt,
    deleted: row.deleted === 1,
  }));
}

function upsertNote(db, note) {
  db.prepare(
    `INSERT INTO notes (id, title, body, updatedAt, deleted)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title,
       body = excluded.body,
       updatedAt = excluded.updatedAt,
       deleted = excluded.deleted`,
  ).run(note.id, note.title, note.body, note.updatedAt, note.deleted ? 1 : 0);
}

function resolveStaticPath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  if (relative === '' || relative.endsWith('/')) return null;
  const filePath = path.resolve(PUBLIC_DIR, relative);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) return null;
  return filePath;
}

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    throw new HttpError(405, 'Method not allowed');
  }
  const filePath = resolveStaticPath(pathname);
  if (!filePath) {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }
  let content;
  try {
    content = fs.readFileSync(filePath);
  } catch {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }
  const headers = {
    'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
    'Content-Length': content.length,
    'Cache-Control': 'no-cache',
  };
  if (filePath.endsWith('sw.js')) headers['Service-Worker-Allowed'] = '/';
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : content);
}

async function handleApi(req, res, db) {
  if (req.method === 'GET') {
    sendJson(res, 200, { notes: readNotes(db) });
    return;
  }
  if (req.method !== 'PUT') {
    res.setHeader('Allow', 'GET, PUT');
    throw new HttpError(405, 'Method not allowed');
  }

  const body = await readJson(req);
  const incoming = normalizeNote(body.note !== undefined ? body.note : body);
  if (!incoming) {
    sendJson(res, 400, {
      error: 'A note needs an id, string title/body, integer updatedAt, and boolean deleted.',
    });
    return;
  }

  const current = readNotes(db).find((note) => note.id === incoming.id);
  const winner = resolveNotes(current ? [current] : [], [incoming])[0];
  upsertNote(db, winner);
  sendJson(res, 200, { note: winner });
}

/** Create an isolated server. Pass a fresh dbPath per test run. */
export function createServer({ dbPath = DEFAULT_DB_PATH } = {}) {
  const db = new DatabaseSync(dbPath);
  db.exec(
    `CREATE TABLE IF NOT EXISTS notes (
       id TEXT PRIMARY KEY,
       title TEXT NOT NULL,
       body TEXT NOT NULL,
       updatedAt INTEGER NOT NULL,
       deleted INTEGER NOT NULL DEFAULT 0
     )`,
  );

  const server = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url || '/', 'http://localhost').pathname;
      if (pathname === '/api/notes') {
        await handleApi(req, res, db);
      } else {
        serveStatic(req, res, pathname);
      }
    } catch (error) {
      if (!res.headersSent) {
        const status = error instanceof HttpError ? error.status : 500;
        sendJson(res, status, { error: error.message || 'Internal server error' });
      } else {
        res.end();
      }
    }
  });

  server.once('close', () => {
    try {
      db.close();
    } catch {
      // The database may already be closed by the process shutdown path.
    }
  });
  return server;
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log(`Fieldnotes listening on http://localhost:${PORT} (DB: ${DEFAULT_DB_PATH})`);
  });
}
