/**
 * Pure, environment-agnostic sync logic for Fieldnotes.
 *
 * No DOM, IndexedDB, fetch, or Node APIs are used here, so the same module can
 * be imported by the browser app, the Node server, and node --test.
 *
 * Conflict rule: last write wins by `updatedAt`. Ties are broken
 * deterministically by note id, then by a canonical payload string, so every
 * client reaches the same result without needing a central coordinator.
 */

const FIELDS = ['id', 'title', 'body', 'updatedAt', 'deleted'];

/** Validate and normalize a note. Returns null instead of throwing on bad input. */
export function normalizeNote(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  if (typeof input.id !== 'string' || input.id.trim().length === 0) return null;

  const updatedAt = Number(input.updatedAt);
  if (!Number.isSafeInteger(updatedAt)) return null;

  return {
    id: input.id.trim(),
    title: typeof input.title === 'string' ? input.title : '',
    body: typeof input.body === 'string' ? input.body : '',
    updatedAt,
    deleted: input.deleted === true || input.deleted === 1,
  };
}

function compareStrings(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** Canonical payload used for deterministic tie-breaking. */
function payloadKey(note) {
  return JSON.stringify([note.deleted ? 1 : 0, note.title, note.body]);
}

/** True when `candidate` should replace `current` under last-write-wins. */
export function isNewer(candidate, current) {
  if (!current) return true;
  if (candidate.updatedAt !== current.updatedAt) {
    return candidate.updatedAt > current.updatedAt;
  }
  const byId = compareStrings(candidate.id, current.id);
  if (byId !== 0) return byId > 0;
  return compareStrings(payloadKey(candidate), payloadKey(current)) > 0;
}

export function sameNote(a, b) {
  if (!a || !b) return false;
  return FIELDS.every((field) => a[field] === b[field]);
}

/** Merge any number of note lists into one resolved, sorted list. Never mutates inputs. */
export function resolveNotes(...lists) {
  const winners = new Map();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const note = normalizeNote(raw);
      if (!note) continue;
      const current = winners.get(note.id);
      if (!current || isNewer(note, current)) winners.set(note.id, note);
    }
  }
  return Array.from(winners.values()).sort(
    (a, b) => b.updatedAt - a.updatedAt || compareStrings(a.id, b.id),
  );
}

/**
 * Decide what a client should upload and what it should download.
 * Returns { notes, toPush, toPull } with all arrays freshly allocated.
 */
export function planSync(localNotes, remoteNotes) {
  const local = new Map(
    (Array.isArray(localNotes) ? localNotes : [])
      .map(normalizeNote)
      .filter(Boolean)
      .map((note) => [note.id, note]),
  );
  const remote = new Map(
    (Array.isArray(remoteNotes) ? remoteNotes : [])
      .map(normalizeNote)
      .filter(Boolean)
      .map((note) => [note.id, note]),
  );

  const notes = resolveNotes(localNotes, remoteNotes);
  const toPush = [];
  const toPull = [];

  for (const note of notes) {
    const localVersion = local.get(note.id);
    const remoteVersion = remote.get(note.id);
    if (sameNote(localVersion, note) && !sameNote(remoteVersion, note)) {
      toPush.push(note);
    } else if (sameNote(remoteVersion, note) && !sameNote(localVersion, note)) {
      toPull.push(note);
    }
  }
  return { notes, toPush, toPull };
}

/** Add a note to a pending-upload queue, deduping by id and keeping the newest version. */
export function addToQueue(queue, note) {
  const normalized = normalizeNote(note);
  const next = new Map();
  if (Array.isArray(queue)) {
    for (const raw of queue) {
      const item = normalizeNote(raw);
      if (item) next.set(item.id, item);
    }
  }
  if (normalized) {
    const existing = next.get(normalized.id);
    if (!existing || isNewer(normalized, existing)) next.set(normalized.id, normalized);
  }
  return Array.from(next.values()).sort(
    (a, b) => a.updatedAt - b.updatedAt || compareStrings(a.id, b.id),
  );
}

/** Return a new queue without the given id. */
export function removeFromQueue(queue, id) {
  return (Array.isArray(queue) ? queue : []).filter((note) => note.id !== id);
}

/**
 * Acknowledge one uploaded note. Removes that exact version, but preserves a
 * newer queued edit that happened while the request was in flight.
 */
export function acknowledgeSync(queue, sentNote) {
  const sent = normalizeNote(sentNote);
  if (!sent) return Array.isArray(queue) ? [...queue] : [];
  return (Array.isArray(queue) ? queue : []).filter((note) => {
    if (note.id !== sent.id) return true;
    return isNewer(note, sent);
  });
}

/** Peek at the next pending note without mutating the queue. */
export function nextPending(queue) {
  return Array.isArray(queue) && queue.length > 0 ? queue[0] : null;
}
