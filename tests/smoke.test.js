import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server.js';

const PREFERRED_TMP = process.env.TMPDIR || os.tmpdir();
const TMP_ROOT = fs.existsSync(PREFERRED_TMP) ? PREFERRED_TMP : os.tmpdir();

test('HTTP smoke test: PUT a note, GET it back, stop the server', async (t) => {
  const dir = fs.mkdtempSync(path.join(TMP_ROOT, 'fieldnotes-smoke-'));
  const dbPath = path.join(dir, 'notes.sqlite');
  const server = createServer({ dbPath });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  t.after(async () => {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const origin = `http://127.0.0.1:${server.address().port}`;
  const original = {
    id: 'smoke-1',
    title: 'Smoke test',
    body: 'Persisted through HTTP',
    updatedAt: Date.now(),
    deleted: false,
  };

  const put = await fetch(`${origin}/api/notes`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ note: original }),
  });
  assert.equal(put.status, 200);
  assert.deepEqual((await put.json()).note, original);

  const stale = await fetch(`${origin}/api/notes`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ note: { ...original, title: 'Stale write', updatedAt: original.updatedAt - 1000 } }),
  });
  assert.equal(stale.status, 200);
  assert.equal((await stale.json()).note.title, 'Smoke test');

  const get = await fetch(`${origin}/api/notes`);
  assert.equal(get.status, 200);
  const { notes } = await get.json();
  assert.deepEqual(notes.find((note) => note.id === 'smoke-1'), original);

  const appShell = await fetch(`${origin}/`);
  assert.equal(appShell.status, 200);
  assert.match(await appShell.text(), /<title>Fieldnotes/);
  assert.ok(fs.existsSync(dbPath), 'SQLite file was created at the configured DB_PATH');
});
