/* Tests for the gist merge rules — pure functions, no network, no IndexedDB. */
import assert from 'node:assert/strict';

globalThis.self = globalThis;
await import('../js/gist.js');
const G = globalThis.Gist;

const it = (id, updatedAt, extra) => Object.assign({ id, updatedAt, title: id }, extra || {});

let pass = 0;
function t(name, fn) {
  fn();
  pass++;
  console.log('  ✓ ' + name);
}

t('newer edit on the server wins', () => {
  const local = [it('a', 100)];
  const remote = [it('a', 200, { title: 'من السيرفر' })];
  const r = G.mergeItems(local, remote, {});
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].title, 'من السيرفر');
});

t('newer edit on the phone wins', () => {
  const local = [it('a', 300, { title: 'من التليفون' })];
  const remote = [it('a', 200)];
  const r = G.mergeItems(local, remote, {});
  assert.equal(r.items[0].title, 'من التليفون');
});

t('both sides keep their own titles', () => {
  const r = G.mergeItems([it('a', 1)], [it('b', 1)], {});
  assert.deepEqual(r.items.map(x => x.id).sort(), ['a', 'b']);
});

t('a delete beats an older edit on the other side', () => {
  const r = G.mergeItems([], [it('a', 100)], { a: 200 });
  assert.equal(r.items.length, 0);
  assert.equal(r.dropped, 1);
});

t('a later edit brings a deleted title back', () => {
  const r = G.mergeItems([], [it('a', 300)], { a: 200 });
  assert.equal(r.items.length, 1);
});

t('tombstones keep the latest time from either side', () => {
  const m = G.mergeTomb({ a: 10, b: 50 }, { a: 40, c: 5 });
  assert.deepEqual(m, { a: 40, b: 50, c: 5 });
});

t('a duplicate id never appears twice', () => {
  const r = G.mergeItems([it('a', 5), it('a', 5)], [it('a', 5), it('a', 5)], {});
  assert.equal(r.items.length, 1);
});

t('the payload carries the list, the tombstones and safe settings only', () => {
  const p = G.payloadFor([it('a', 1)], { b: 9 }, { tmdbKey: 'k', listSort: 'rating', gistToken: 'SECRET', gistId: 'x' });
  assert.equal(p.app, 'mutaabaati');
  assert.equal(p.count, 1);
  assert.deepEqual(p.tombstones, { b: 9 });
  assert.equal(p.settings.listSort, 'rating');
  assert.ok(!JSON.stringify(p).includes('SECRET'), 'the token must never be written into the gist');
  assert.ok(!('gistId' in p.settings));
});

t('no API key ever reaches the gist', () => {
  const p = G.payloadFor([it('a', 1)], {}, { tmdbKey: 'TMDB-KEY-1234', listSort: 'rating' });
  assert.ok(!('tmdbKey' in p.settings), 'the tmdb key must not be in the payload');
  assert.ok(!JSON.stringify(p).includes('TMDB-KEY-1234'), 'the key must not appear anywhere in the payload');
});

t('only the allowlisted device settings are shared', () => {
  const s = G.safeSettings({ snapshotHours: 6, listSort: 'title', listFilter: 'anime', tmdbKey: 'k', gistToken: 't', anythingElse: 1 });
  assert.deepEqual(Object.keys(s).sort(), ['listFilter', 'listSort', 'snapshotHours']);
});

t('a gist is matched by its file name, newest marked one first', () => {
  const list = [
    { id: 'nofile', description: 'متابعتي — نسخة تلقائية', updated_at: '2026-12-23T10:00:00Z', files: { 'notes.txt': {} } },
    { id: 'old', description: 'متابعتي — نسخة تلقائية (a)', updated_at: '2026-01-01T00:00:00Z', files: { 'mutaabaati.json': {} } },
    { id: 'new', description: 'متابعتي — نسخة تلقائية (a)', updated_at: '2026-12-20T00:00:00Z', files: { 'mutaabaati.json': {} } },
    { id: 'unmarked', description: '', updated_at: '2026-12-22T00:00:00Z', files: { 'mutaabaati.json': {} } }
  ];
  const ids = G.candidates(list).map(g => g.id);
  assert.deepEqual(ids, ['new', 'old', 'unmarked'], 'marked gists first, newest first, and no gist without our file');
});

t('old tombstones get pruned', () => {
  const now = Date.now();
  const out = G.pruneTomb({ fresh: now, stale: now - 200 * 864e5 });
  assert.deepEqual(Object.keys(out), ['fresh']);
});

console.log('\n' + pass + ' اختبار عدّى');
