/* Rules tests for the plus/minus button. Run: node tests/progress.test.mjs */
import fs from 'node:fs';
import assert from 'node:assert/strict';

globalThis.self = globalThis;
const code = fs.readFileSync(new URL('../js/progress.js', import.meta.url), 'utf8');
(0, eval)(code);
const P = globalThis.Progress;

let pass = 0;
function ok(name, fn) {
  try { fn(); pass++; console.log('  ✓', name); }
  catch (e) { console.log('  ✗', name, '\n   ', e.message); process.exitCode = 1; }
}

function show(seasons, progress, extra) {
  return Object.assign({
    id: 'x', kind: 'anime', status: 'finished',
    progress, seasons
  }, extra || {});
}
const S = (n, episodes, released, airingEpisode, airingAt) => ({
  n, episodes, released,
  airingEpisode: airingEpisode ?? null,
  airingAt: airingAt ?? null, atDateOnly: false
});

console.log('\n— الأنمي —');

ok('حلقة عادية: بيمشي حلقة لقدام', () => {
  const it = show([S(1, 12, 12)], { season: 1, episode: 4 });
  const r = P.evaluate(it);
  assert.equal(r.ok, true);
  assert.deepEqual(r.progress, { season: 1, episode: 5 });
});

ok('آخر حلقة في موسم خلص، والموسم اللي بعده نزل: بينتقل S+1 E1', () => {
  const it = show([S(1, 12, 12), S(2, 12, 12)], { season: 1, episode: 12 });
  const r = P.evaluate(it);
  assert.equal(r.ok, true);
  assert.equal(r.crossedSeason, true);
  assert.deepEqual(r.progress, { season: 2, episode: 1 });
});

ok('الموسم شغال ولسه فيه حلقات ما نزلتش: بيرفض ومش بيغير حاجة', () => {
  const it = show([S(1, 24, 9, 10, 1790000000000)], { season: 1, episode: 9 }, { status: 'airing' });
  const before = JSON.stringify(it.progress);
  const r = P.evaluate(it);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'episode-unreleased');
  assert.ok(r.at, 'لازم يرجع موعد');
  assert.equal(JSON.stringify(it.progress), before, 'التقدم ما اتغيرش');
});

ok('الموسم شغال وهو لسه ورا: بيمشي عادي', () => {
  const it = show([S(1, 24, 9, 10, 1790000000000)], { season: 1, episode: 3 }, { status: 'airing' });
  const r = P.evaluate(it);
  assert.equal(r.ok, true);
  assert.deepEqual(r.progress, { season: 1, episode: 4 });
});

ok('آخر حلقة في الموسم، والموسم الجديد لسه ما بدأش: بيرفض', () => {
  const it = show([S(1, 12, 12), S(2, 12, 0, 1, 1800000000000)], { season: 1, episode: 12 }, { status: 'airing' });
  const r = P.evaluate(it);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'next-season-waiting');
});

ok('آخر حلقة في آخر موسم: بيعلّمه مكتمل من غير ما يزوّد رقم غلط', () => {
  const it = show([S(1, 12, 12)], { season: 1, episode: 12 });
  const r = P.evaluate(it);
  assert.equal(r.ok, true);
  assert.equal(r.completed, true);
  assert.deepEqual(r.progress, { season: 1, episode: 12 });
});

ok('عدد الحلقات مش معروف (ون بيس): 1180 نزل، 1179 ← 1180، و1180 ← رفض', () => {
  const it = show([S(1, null, 1180, 1181, 1798985760000)], { season: 1, episode: 1179 }, { status: 'airing' });
  assert.deepEqual(P.evaluate(it).progress, { season: 1, episode: 1180 });
  const at = show([S(1, null, 1180, 1181, 1798985760000)], { season: 1, episode: 1180 }, { status: 'airing' });
  const r = P.evaluate(at);
  assert.equal(r.ok, false);
  assert.equal(r.episode, 1181);
});

console.log('\n— المانجا والمانهوا —');

ok('مانجا شغالة ووصل لآخر فصل نزل: بيرفض', () => {
  const it = { id: 'm', kind: 'manhwa', status: 'airing', progress: { chapter: 200 }, totalChapters: 201, chaptersReleased: 200 };
  const r = P.evaluate(it);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'chapter-unreleased');
});

ok('مانجا: بيفتح فصل جديد', () => {
  const it = { id: 'm', kind: 'manga', status: 'airing', progress: { chapter: 41 }, totalChapters: 100, chaptersReleased: 60 };
  assert.deepEqual(P.evaluate(it).progress, { chapter: 42 });
});

ok('مانجا خلصت وآخر فصل: بيعلّمها مكتملة', () => {
  const it = { id: 'm', kind: 'manga', status: 'finished', progress: { chapter: 201 }, totalChapters: 201, chaptersReleased: 201 };
  const r = P.evaluate(it);
  assert.equal(r.completed, true);
});

console.log('\n— زرار الناقص —');

ok('ناقص من S2E1 بيرجع لآخر حلقة في الموسم الأول', () => {
  const it = show([S(1, 12, 12), S(2, 12, 3)], { season: 2, episode: 1 });
  assert.deepEqual(P.retreat(it).progress, { season: 1, episode: 12 });
});

ok('ناقص في أول حلقة: مفيش تغيير', () => {
  const it = show([S(1, 12, 12)], { season: 1, episode: 0 });
  assert.equal(P.retreat(it).ok, false);
});

ok('ناقص في المانجا عند صفر: مفيش تغيير', () => {
  const it = { kind: 'manga', progress: { chapter: 0 } };
  assert.equal(P.retreat(it).ok, false);
});

console.log('\n— فيلم —');
ok('فيلم: الزائد بيعلّمه متفرج عليه', () => {
  const it = { kind: 'movie', listStatus: 'watching', progress: {} };
  const r = P.evaluate(it);
  assert.equal(r.ok, true);
  assert.equal(r.completed, true);
});


console.log('\n— خلصت الموسم —');

ok('موسم لسه بيتنزل: بيعلّم اللي نزل بس', () => {
  const it = show([S(1, 24, 9, 10, 1790000000000)], { season: 1, episode: 2 }, { status: 'airing' });
  const r = P.finishSeason(it, 1);
  assert.equal(r.ok, true);
  assert.deepEqual(r.progress, { season: 1, episode: 9 });
  assert.equal(r.airing, true);
  assert.equal(r.completed, false);
});

ok('آخر موسم خلص: بيعلّمه مكتمل', () => {
  const it = show([S(1, 12, 12)], { season: 1, episode: 3 });
  const r = P.finishSeason(it, 1);
  assert.deepEqual(r.progress, { season: 1, episode: 12 });
  assert.equal(r.completed, true);
});

ok('موسم لسه ما بدأش: بيرفض', () => {
  const it = show([S(1, 12, 12), S(2, 12, 0)], { season: 1, episode: 5 });
  assert.equal(P.finishSeason(it, 2).ok, false);
});

ok('إنت متقدم عن الموسم: بيرفض ومش بيرجّعك', () => {
  const it = show([S(1, 12, 12), S(2, 12, 12)], { season: 2, episode: 5 });
  const r = P.finishSeason(it, 1);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'already-ahead');
});

ok('موسم ورا: بيقدّمك لآخر حلقة نزلت فيه', () => {
  const it = show([S(1, 12, 12), S(2, 12, 3)], { season: 1, episode: 2 });
  assert.deepEqual(P.finishSeason(it, 2).progress, { season: 2, episode: 3 });
});

ok('لو إنت جوّه الموسم، بياخد الأبعد (مش بيرجّعك)', () => {
  const it = show([S(1, 12, 12)], { season: 1, episode: 11 });
  assert.deepEqual(P.finishSeason(it, 1).progress, { season: 1, episode: 12 });
});

console.log('\n— الإحصائيات —');

ok('الحلقات اللي اتفرجت عليها بتتحسب عبر المواسم', () => {
  const it = show([S(1, 12, 12), S(2, 12, 12)], { season: 2, episode: 5 });
  assert.equal(P.watchedEpisodes(it), 17);
});

ok('لو معلّم مكتمل، بيتحسب كل حلقات المواسم', () => {
  const it = show([S(1, 12, 12), S(2, 10, 10)], { season: 2, episode: 3 }, { listStatus: 'completed' });
  assert.equal(P.watchedEpisodes(it), 22);
});

ok('الفصول بتتحسب، والساعات من المدة', () => {
  const manga = { kind: 'manga', progress: { chapter: 40 }, totalChapters: 200, listStatus: 'watching' };
  assert.equal(P.watchedChapters(manga), 40);
  const anime = show([S(1, 12, 12)], { season: 1, episode: 6 }, { runtime: 24 });
  assert.equal(P.watchedMinutes(anime), 144);
});

console.log('\n' + pass + ' اختبار عدّى\n');
