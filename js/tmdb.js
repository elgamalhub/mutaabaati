/* TMDB client — movies and series. Needs a free API key he puts in settings. */
(function (g) {
  'use strict';

  const BASE = 'https://api.themoviedb.org/3';
  const IMG = 'https://image.tmdb.org/t/p/';
  const TTL_SEARCH = 6 * 3600e3;
  const TTL_MEDIA = 30 * 60e3;

  async function key() {
    const s = await DB.settings();
    return (s.tmdbKey || '').trim();
  }
  async function hasKey() { return !!(await key()); }

  async function call(path, params) {
    const k = await key();
    if (!k) throw new Error('NO_KEY');
    const url = new URL(BASE + path);
    url.searchParams.set('api_key', k);
    url.searchParams.set('language', 'ar-SA');
    Object.keys(params || {}).forEach(function (p) { url.searchParams.set(p, params[p]); });
    const res = await fetch(url.toString(), { headers: { 'Accept': 'application/json' } });
    if (res.status === 401) throw new Error('المفتاح مش مقبول. اتأكد إنه مفتاح TMDB v3 (API Key) مش Read Access Token.');
    if (res.status === 429) throw new Error('TMDB بيقول استنى شوية. جرّب بعد دقيقة.');
    if (!res.ok) throw new Error('TMDB رجّع خطأ ' + res.status);
    return res.json();
  }

  async function cachedCall(keyStr, ttl, loader) {
    try {
      const disk = await DB.cacheGet(keyStr, ttl);
      if (disk) return disk;
    } catch (e) {}
    try {
      const v = await loader();
      try { await DB.cachePut(keyStr, v); } catch (e) {}
      return v;
    } catch (err) {
      const stale = await DB.cacheGet(keyStr, null).catch(function () { return null; });
      if (stale) return stale;
      throw err;
    }
  }

  function img(path, size) {
    if (!path) return null;
    return IMG + (size || 'w342') + path;
  }

  function hasAr(s) { return /[\u0600-\u06FF]/.test(String(s || '')); }

  function cardFrom(r, kind) {
    const isTv = kind === 'series';
    const arName = isTv ? r.name : r.title;
    const orig = isTv ? r.original_name : r.original_title;
    const primary = hasAr(arName) ? arName : (orig || arName || 'بدون اسم');
    return {
      id: 'tm-' + (isTv ? 'tv' : 'movie') + '-' + r.id,
      source: 'tmdb',
      remoteId: r.id,
      kind: kind,
      titles: { primary: primary, arabic: hasAr(arName) ? arName : null, english: isTv ? null : (r.title || null), romaji: null, native: orig || null },
      title: primary,
      cover: img(r.poster_path),
      banner: img(r.backdrop_path, 'w780'),
      year: Number(String(isTv ? r.first_air_date : r.release_date || '').slice(0, 4)) || null,
      score: r.vote_average ? Math.round(r.vote_average * 10) / 10 : null,
      popularity: r.popularity || 0,
      status: 'finished',
      statusRaw: null,
      siteUrl: 'https://www.themoviedb.org/' + (isTv ? 'tv' : 'movie') + '/' + r.id
    };
  }

  async function search(kind, q, page) {
    const isTv = kind === 'series';
    const path = isTv ? '/search/tv' : '/search/movie';
    const keyStr = 'tm:s:' + kind + ':' + q.toLowerCase() + ':' + (page || 1);
    const data = await cachedCall(keyStr, TTL_SEARCH, function () {
      return call(path, { query: q, page: page || 1, include_adult: 'false' });
    });
    return (data.results || []).map(function (r) { return cardFrom(r, kind); });
  }

  function tmdbStatus(s) {
    if (s === 'Returning Series' || s === 'In Production' || s === 'Planned' || s === 'Pilot') return 'airing';
    if (s === 'Ended' || s === 'Canceled' || s === 'Released') return 'finished';
    if (s === 'Post Production' || s === 'Rumored') return 'upcoming';
    return 'finished';
  }

  function dayTs(dateStr) {
    if (!dateStr) return null;
    const parts = String(dateStr).split('-').map(Number);
    if (parts.length < 3 || !parts[0]) return null;
    return new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1, 12, 0, 0).getTime();
  }

  async function detail(kind, id) {
    const isTv = kind === 'series';
    const path = isTv ? '/tv/' + id : '/movie/' + id;
    const keyStr = 'tm:d:' + kind + ':' + id;
    const r = await cachedCall(keyStr, TTL_MEDIA, function () { return call(path, {}); });
    const base = cardFrom(r, kind);
    const item = Object.assign({}, base, {
      description: r.overview || '',
      genres: (r.genres || []).map(function (x) { return x.name; }),
      studios: (r.production_companies || []).slice(0, 3).map(function (x) { return x.name; }),
      runtime: r.runtime || (r.episode_run_time && r.episode_run_time[0]) || null,
      tagline: r.tagline || null,
      seasons: [],
      nextRelease: null,
      fetchedAt: Date.now(),
      status: tmdbStatus(r.status),
      statusRaw: r.status || null
    });

    if (isTv) {
      const last = r.last_episode_to_air || null;
      const next = r.next_episode_to_air || null;
      const list = (r.seasons || []).filter(function (s) { return Number(s.season_number) >= 1; })
        .sort(function (a, b) { return a.season_number - b.season_number; });
      item.seasons = list.map(function (s, i) {
        const n = Number(s.season_number);
        const eps = s.episode_count != null ? Number(s.episode_count) : null;
        let released = 0;
        if (last) {
          if (n < Number(last.season_number)) released = eps || 0;
          else if (n === Number(last.season_number)) released = Number(last.episode_number) || 0;
          else released = 0;
        } else if (s.air_date && dayTs(s.air_date) <= Date.now()) {
          released = eps || 0;
        }
        const isNext = next && Number(next.season_number) === n;
        return {
          n: n,
          title: s.name || ('الموسم ' + n),
          episodes: eps,
          released: released,
          airingEpisode: isNext ? Number(next.episode_number) : null,
          airingAt: isNext ? dayTs(next.air_date) : null,
          atDateOnly: true,
          status: (released > 0 && eps && released >= eps) ? 'finished' : (released > 0 ? 'airing' : 'upcoming'),
          year: Number(String(s.air_date || '').slice(0, 4)) || null
        };
      });
      item.totalSeasons = item.seasons.length;
      if (next) {
        item.nextRelease = {
          kind: 'episode', season: Number(next.season_number), episode: Number(next.episode_number),
          at: dayTs(next.air_date), dateOnly: true
        };
        item.schedule = [{ season: Number(next.season_number), episode: Number(next.episode_number), at: dayTs(next.air_date) }];
      }
    }
    return item;
  }

  g.TMDB = { hasKey: hasKey, search: search, detail: detail, img: img };
})(self);
