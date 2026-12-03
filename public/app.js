import {
  acknowledgeSync,
  addToQueue,
  nextPending,
  normalizeNote,
  planSync,
  resolveNotes,
} from './core/sync.js';
import { getAllNotes, getPending, openDb, putNotes, setPending } from './core/idb.js';

const els = {
  form: document.querySelector('#note-form'),
  title: document.querySelector('#title-input'),
  body: document.querySelector('#body-input'),
  cancelEdit: document.querySelector('#cancel-edit'),
  submit: document.querySelector('#note-form button[type="submit"]'),
  list: document.querySelector('#notes-list'),
  message: document.querySelector('#message'),
  statusPill: document.querySelector('#status-pill'),
  statusLabel: document.querySelector('#status-label'),
  offlineBanner: document.querySelector('#offline-banner'),
  syncButton: document.querySelector('#sync-button'),
  pendingCount: document.querySelector('#pending-count'),
  lastSync: document.querySelector('#last-sync'),
};

let db;
let notes = [];
let queue = [];
let editingId = null;
let syncing = false;
let online = navigator.onLine;
let lastSync = null;

function showMessage(text, isError = false) {
  els.message.textContent = text;
  els.message.classList.toggle('error', isError);
}

function formatDate(timestamp) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(timestamp));
}

function renderStatus() {
  els.statusPill.classList.toggle('online', online);
  els.statusPill.classList.toggle('offline', !online);
  els.statusLabel.textContent = syncing ? 'Syncing…' : online ? 'Online' : 'Offline';
  els.syncButton.disabled = syncing || !online;
  els.offlineBanner.hidden = online;
}

function renderNotes() {
  const pendingIds = new Set(queue.map((note) => note.id));
  const visible = notes
    .filter((note) => !note.deleted)
    .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));

  els.list.replaceChildren();

  if (visible.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty-state';
    empty.textContent = 'No notes yet. Write one above — it works offline too.';
    els.list.append(empty);
    return;
  }

  for (const note of visible) {
    const isPending = pendingIds.has(note.id);
    const card = document.createElement('li');
    card.className = isPending ? 'note-card pending' : 'note-card';

    const content = document.createElement('div');
    const title = document.createElement('h3');
    title.className = 'note-title';
    title.textContent = note.title || 'Untitled note';
    const body = document.createElement('p');
    body.className = 'note-body';
    body.textContent = note.body || '(empty note)';
    const meta = document.createElement('p');
    meta.className = 'note-meta';
    meta.textContent = `Updated ${formatDate(note.updatedAt)}${isPending ? ' · pending sync' : ''}`;
    content.append(title, body, meta);

    const actions = document.createElement('div');
    actions.className = 'note-actions';

    const edit = document.createElement('button');
    edit.type = 'button';
    edit.textContent = 'Edit';
    edit.addEventListener('click', () => startEdit(note));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'delete';
    remove.textContent = 'Delete';
    remove.addEventListener('click', () => deleteNote(note));

    actions.append(edit, remove);
    card.append(content, actions);
    els.list.append(card);
  }
}

function render() {
  renderNotes();
  renderStatus();
  els.pendingCount.textContent = String(queue.length);
  els.cancelEdit.hidden = editingId === null;
  els.submit.textContent = editingId ? 'Update note' : 'Save note';
  els.lastSync.textContent = lastSync ? `Last sync ${formatDate(lastSync)}` : 'Never synced';
}

async function persist() {
  await putNotes(db, notes);
  await setPending(db, queue);
}

function nextTimestamp(existing) {
  return Math.max(Date.now(), (existing ? existing.updatedAt : 0) + 1);
}

function resetForm() {
  editingId = null;
  els.form.reset();
  els.title.focus();
}

function startEdit(note) {
  editingId = note.id;
  els.title.value = note.title;
  els.body.value = note.body;
  render();
  els.title.focus();
}

async function saveFromForm(event) {
  event.preventDefault();
  const title = els.title.value.trim();
  if (!title) {
    showMessage('Please add a title before saving.', true);
    return;
  }

  const existing = editingId ? notes.find((note) => note.id === editingId) : null;
  const id = existing
    ? existing.id
    : `note_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const note = normalizeNote({
    id,
    title,
    body: els.body.value,
    updatedAt: nextTimestamp(existing),
    deleted: false,
  });
  if (!note) {
    showMessage('The note could not be saved.', true);
    return;
  }

  notes = resolveNotes(notes, [note]);
  queue = addToQueue(queue, note);
  resetForm();
  try {
    await persist();
    render();
    showMessage('Saved locally. Queued for sync when online.');
    if (online) await syncNow();
  } catch (error) {
    showMessage(`Local save failed: ${error.message}`, true);
  }
}

async function deleteNote(existing) {
  if (!window.confirm(`Delete “${existing.title || 'Untitled note'}”?`)) return;
  const tombstone = normalizeNote({
    ...existing,
    deleted: true,
    updatedAt: nextTimestamp(existing),
  });
  notes = resolveNotes(notes, [tombstone]);
  queue = addToQueue(queue, tombstone);
  try {
    await persist();
    render();
    showMessage('Deleted locally. The delete is queued for sync.');
    if (online) await syncNow();
  } catch (error) {
    showMessage(`Local delete failed: ${error.message}`, true);
  }
}

async function syncNow() {
  if (syncing) return;
  if (!online) {
    showMessage('You’re offline. Changes stay queued in this browser.');
    return;
  }
  syncing = true;
  renderStatus();
  showMessage('Syncing…');

  try {
    const response = await fetch('/api/notes', {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`GET /api/notes returned ${response.status}`);
    const payload = await response.json();
    const remote = Array.isArray(payload.notes) ? payload.notes : [];

    const plan = planSync(notes, remote);
    notes = plan.notes;
    for (const note of plan.toPush) queue = addToQueue(queue, note);
    await persist();
    render();

    while (online) {
      const pending = nextPending(queue);
      if (!pending) break;
      const upload = await fetch('/api/notes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: pending }),
      });
      if (!upload.ok) throw new Error(`PUT /api/notes returned ${upload.status}`);
      queue = acknowledgeSync(queue, pending);
      await setPending(db, queue);
      render();
    }

    lastSync = Date.now();
    showMessage('Synced with the server.');
  } catch (error) {
    showMessage(`Sync failed: ${error.message}. Changes remain queued.`, true);
  } finally {
    syncing = false;
    render();
  }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    showMessage('Service workers are unavailable; offline caching is disabled.');
    return;
  }
  navigator.serviceWorker
    .register('/sw.js')
    .catch((error) => showMessage(`Service worker registration failed: ${error.message}`, true));
}

async function init() {
  try {
    db = await openDb();
    const [storedNotes, storedQueue] = await Promise.all([getAllNotes(db), getPending(db)]);
    notes = resolveNotes(storedNotes);
    queue = addToQueue(storedQueue);
    render();
    showMessage('Ready. Notes are stored locally.');
    registerServiceWorker();
    if (online) await syncNow();
  } catch (error) {
    showMessage(`Could not open local storage: ${error.message}`, true);
  }
}

els.form.addEventListener('submit', saveFromForm);
els.cancelEdit.addEventListener('click', () => {
  resetForm();
  render();
});
els.syncButton.addEventListener('click', syncNow);
window.addEventListener('offline', () => {
  online = false;
  render();
  showMessage('You’re offline. Changes are saved locally and queued.');
});
window.addEventListener('online', () => {
  online = true;
  render();
  syncNow();
});

init();
