import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acknowledgeSync,
  addToQueue,
  isNewer,
  nextPending,
  normalizeNote,
  planSync,
  removeFromQueue,
  resolveNotes,
  sameNote,
} from '../public/core/sync.js';

function note(id, updatedAt, body = '', deleted = false) {
  return { id, title: `Title ${id}`, body, updatedAt, deleted };
}

test('normalizeNote produces a canonical shape and rejects bad input', () => {
  assert.deepEqual(normalizeNote({ id: ' a ', title: 'T', body: 42, updatedAt: '12', deleted: 1 }), {
    id: 'a',
    title: 'T',
    body: '',
    updatedAt: 12,
    deleted: true,
  });
  assert.equal(normalizeNote({ id: '', title: 'T', updatedAt: 1 }), null);
  assert.equal(normalizeNote({ id: 'a', title: 'T', updatedAt: 1.5 }), null);
  assert.equal(normalizeNote(null), null);
});

test('isNewer uses updatedAt then a deterministic tie-break', () => {
  assert.equal(isNewer(note('a', 2), note('a', 1)), true);
  assert.equal(isNewer(note('a', 1), note('a', 2)), false);
  assert.equal(isNewer(note('b', 5), note('a', 5)), true);
  assert.equal(isNewer(note('a', 5, 'z'), note('a', 5, 'a')), true);
  assert.equal(isNewer(note('a', 5, 'a'), note('a', 5, 'a')), false);
  assert.equal(isNewer(note('a', 5), null), true);
  assert.equal(sameNote(note('a', 5), note('a', 5)), true);
});

test('resolveNotes merges lists with last-write-wins and does not mutate inputs', () => {
  const local = Object.freeze([note('a', 100, 'old'), note('b', 200)]);
  const remote = Object.freeze([note('a', 300, 'new'), note('c', 150, '', true)]);
  const localSnapshot = JSON.parse(JSON.stringify(local));
  const remoteSnapshot = JSON.parse(JSON.stringify(remote));

  const merged = resolveNotes(local, remote);
  assert.deepEqual(
    merged.map((item) => item.id),
    ['a', 'b', 'c'],
  );
  assert.equal(merged[0].body, 'new');
  assert.equal(merged[2].deleted, true);
  assert.deepEqual(local, localSnapshot);
  assert.deepEqual(remote, remoteSnapshot);
});

test('planSync separates local uploads from remote downloads', () => {
  const local = [note('a', 200, 'mine'), note('b', 100, 'local only')];
  const remote = [note('a', 100, 'theirs'), note('c', 300, 'server only')];
  const plan = planSync(local, remote);

  assert.deepEqual(plan.notes.map((item) => item.id), ['c', 'a', 'b']);
  assert.deepEqual(plan.toPush.map((item) => item.id), ['a', 'b']);
  assert.deepEqual(plan.toPull.map((item) => item.id), ['c']);
  assert.deepEqual(planSync(local, local).toPush, []);
  assert.deepEqual(planSync(local, local).toPull, []);
});

test('queue dedupes by id, keeps the newest edit, and peeks without mutating', () => {
  const first = note('a', 100, 'one');
  const second = note('a', 200, 'two');
  const later = note('b', 300, 'three');

  const queue0 = addToQueue([], first);
  const queue1 = addToQueue(queue0, second);
  const queue2 = addToQueue(queue1, later);

  assert.deepEqual(queue0, [first]);
  assert.deepEqual(queue1, [second]);
  assert.deepEqual(queue2.map((item) => item.id), ['a', 'b']);
  assert.equal(nextPending(queue2).id, 'a');
  assert.equal(nextPending([]), null);
  assert.deepEqual(removeFromQueue(queue2, 'a'), [later]);
  assert.equal(queue2.length, 2);
});

test('acknowledgeSync removes the sent version but preserves a newer queued edit', () => {
  const sent = note('a', 100, 'old');
  const newer = note('a', 200, 'new');
  const queue = addToQueue([sent], newer);

  assert.deepEqual(acknowledgeSync(queue, sent), [newer]);
  assert.deepEqual(acknowledgeSync([sent], sent), []);
});
