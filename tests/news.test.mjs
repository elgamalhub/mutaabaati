/* Tests for the news feed helpers — pure functions, no network. */
import assert from 'node:assert/strict';

globalThis.self = globalThis;
await import('../js/news.js');
const N = globalThis.News;

let pass = 0;
function t(name, fn) { fn(); pass++; console.log('  ✓ ' + name); }
const day = 864e5;

t('a news row without a title is dropped', () => {
  assert.equal(N.normalize({ url: 'x' }), null);
  assert.equal(N.normalize(null), null);
});

t('a news row keeps title, link, date and a trimmed excerpt', () => {
  const n = N.normalize({ title: '  خبر  ', url: 'https://a/1', date: '2026-12-01T10:00:00+00:00', excerpt: 'x'.repeat(400) });
  assert.equal(n.title, 'خبر');
  assert.equal(n.url, 'https://a/1');
  assert.equal(n.at, Date.parse('2026-12-01T10:00:00+00:00'));
  assert.equal(n.excerpt.length, 260);
});

t('the feed is newest first', () => {
  const now = Date.now();
  const feed = N.buildFeed([
    { url: 'a', at: now - 3 * day },
    { url: 'b', at: now - 1 * day },
    { url: 'c', at: now - 2 * day }
  ], now);
  assert.deepEqual(feed.map(x => x.url), ['b', 'c', 'a']);
});

t('the same link never shows twice', () => {
  const now = Date.now();
  const feed = N.buildFeed([{ url: 'a', at: now }, { url: 'a', at: now - day }], now);
  assert.equal(feed.length, 1);
});

t('anything older than the window is left out', () => {
  const now = Date.now();
  const feed = N.buildFeed([{ url: 'old', at: now - 200 * day }, { url: 'new', at: now - day }], now);
  assert.deepEqual(feed.map(x => x.url), ['new']);
});

t('the feed is capped', () => {
  const now = Date.now();
  const many = [];
  for (let i = 0; i < 200; i++) many.push({ url: 'u' + i, at: now - i * 1000 });
  assert.equal(N.buildFeed(many, now).length, 60);
});

t('a title with news is not asked again for 12 hours', () => {
  const now = Date.now();
  assert.equal(N.needsFetch(null, now), true);
  assert.equal(N.needsFetch({ at: now - 3600e3, items: [{ title: 'x' }] }, now), false);
  assert.equal(N.needsFetch({ at: now - 13 * 3600e3, items: [{ title: 'x' }] }, now), true);
});

t('a title with no news is left alone for 3 days', () => {
  const now = Date.now();
  assert.equal(N.needsFetch({ at: now - 3600e3, items: [] }, now), false);
  assert.equal(N.needsFetch({ at: now - 4 * day, items: [] }, now), true);
});

t('only anime and manga with a MAL id are asked about, freshest first, within the cap', () => {
  const now = Date.now();
  const items = [
    { id: 'a', kind: 'anime', idMal: 21, updatedAt: 100 },
    { id: 'b', kind: 'manga', idMal: 13, updatedAt: 300 },
    { id: 'c', kind: 'movie', idMal: 5, updatedAt: 400 },
    { id: 'd', kind: 'anime', idMal: null, updatedAt: 500 },
    { id: 'e', kind: 'manhwa', idMal: 121496, updatedAt: 200 }
  ];
  const picked = N.pickTargets(items, {}, 2);
  assert.deepEqual(picked.map(x => x.id), ['b', 'e']);
});

t('a title cached recently is skipped', () => {
  const now = Date.now();
  const items = [{ id: 'a', kind: 'anime', idMal: 21, updatedAt: 1 }];
  const cached = { a: { at: now - 3600e3, items: [{ title: 'x', url: 'u' }] } };
  assert.equal(N.pickTargets(items, cached).length, 0);
});

console.log('\n' + pass + ' اختبار عدّى');
