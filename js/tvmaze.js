/* TVmaze client — TV series. Free, no key, no registration. CORS enabled.
   Data by TVmaze (https://www.tvmaze.com) — used under their CC BY-SA licence,
   so the app links back to them wherever their data is shown. */
(function (g) {
  'use strict';

  const BASE = 'https://api.tvmaze.com';
  const TTL_SEARCH = 6 * 3600e3;
  const TTL_MEDIA = 20 * 60e3;

  async function get(path, params) {
    const url = new URL(BASE + path);
    Object.keys(params || {}).forEach(function (k) {
      const v = params[k];
      if (Array.isArray(v)) v.forEach(function (x) { url.searchParams.append(k, x); });
      else url.searchParams.set(k, v);
    });
    const res = await fetch(url.toString(), { headers: { 'Accept': 'application/json' } });
    if (res.status === 404) throw new Error('مش لاقي العمل ده على TVmaze.');
    if (res.status === 429) throw new Error('TVmaze بيقول استنى شوية. جرّب بعد دقيقة.');
    if (!res.ok) throw new Error('TVmaze رجّع خطأ ' + res.status);
    return res.json();
  }

  async function cachedCall(key, ttl, loader) {
    try {
      const disk = await DB.cacheGet(key, ttl);
      if (disk) return disk;
    } catch (e) {}
    try {
      const v = await loader();
      try { await DB.cachePut(key, v); } catch (e) {}
      return v;
    } catch (err) {
      const stale = await DB.cacheGet(key, null).catch(function () { return null; });
      if (stale) return stale;
      throw err;
    }
  }

  function strip(html) {
    return String(html || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .trim();
  }

  function normStatus(s) {
    if (s === 'Running') return 'airing';
    if (s === 'Ended' || s === 'Canceled') return 'finished';
    if (s === 'To Be Determined') return 'airing';
    if (s === 'In Development') return 'upcoming';
    return 'finished';
  }

  function yearOf(dateStr) {
    const y = Number(String(dateStr || '').slice(0, 4));
    return y || null;
  }

  function cardFrom(show) {
    return {
      id: 'tvz-' + show.id,
      source: 'tvmaze',
      remoteId: show.id,
      kind: 'series',
      titles: { primary: show.name, arabic: null, english: show.name, romaji: null, native: null },
      title: show.name,
      cover: (show.image && (show.image.original || show.image.medium)) || null,
      banner: null,
      color: null,
      year: yearOf(show.premiered),
      score: show.rating && show.rating.average != null ? show.rating.average : null,
      popularity: show.weight || 0,
      format: show.type || null,
      status: normStatus(show.status),
      statusRaw: show.status || null,
      siteUrl: show.url,
      attribution: 'TVmaze'
    };
  }

  async function search(q, page) {
    const key = 'tvz:s:' + q.toLowerCase() + ':' + (page || 1);
    const data = await cachedCall(key, TTL_SEARCH, function () {
      return get('/search/shows', { q: q });
    });
    return (data || [])
      .map(function (r) { return r && r.show; })
      .filter(Boolean)
      .map(cardFrom);
  }

  function episodeTime(ep) {
    if (ep.airstamp) {
      const t = Date.parse(ep.airstamp);
      if (!isNaN(t)) return t;
    }
    if (ep.airdate) {
      const t = Date.parse(ep.airdate + 'T00:00:00');
      if (!isNaN(t)) return t;
    }
    return null;
  }

  async function detail(id) {
    const key = 'tvz:d:' + id;
    const show = await cachedCall(key, TTL_MEDIA, function () {
      return get('/shows/' + id, { 'embed[]': ['seasons', 'episodes'] });
    });

    const base = cardFrom(show);
    const emb = show._embedded || {};
    const seasonRows = (emb.seasons || []).filter(function (s) { return Number(s.number) >= 1; })
      .sort(function (a, b) { return a.number - b.number; });
    const episodes = (emb.episodes || []).filter(function (e) {
      return e && e.number != null && Number(e.season) >= 1;
    });
    const now = Date.now();

    const seasons = seasonRows.map(function (s) {
      const list = episodes.filter(function (e) { return Number(e.season) === Number(s.number); })
        .sort(function (a, b) { return (a.number || 0) - (b.number || 0); });
      const releasedList = list.filter(function (e) {
        const t = episodeTime(e);
        return t != null && t <= now;
      });
      const upcoming = list.filter(function (e) {
        const t = episodeTime(e);
        return t != null && t > now;
      }).sort(function (a, b) { return episodeTime(a) - episodeTime(b); });
      const nextEp = upcoming[0] || null;
      const order = s.episodeOrder != null ? Number(s.episodeOrder) : (list.length || null);
      return {
        n: Number(s.number),
        title: show.name + ' — الموسم ' + s.number,
        episodes: order && order >= releasedList.length ? order : (list.length || order),
        released: releasedList.length,
        airingEpisode: nextEp ? Number(nextEp.number) : null,
        airingAt: nextEp ? episodeTime(nextEp) : null,
        atDateOnly: false,
        status: nextEp ? 'airing' : (s.endDate && Date.parse(s.endDate) < now ? 'finished' : (releasedList.length ? 'airing' : 'upcoming')),
        year: yearOf(s.premiereDate)
      };
    });

    const item = Object.assign({}, base, {
      description: strip(show.summary),
      genres: show.genres || [],
      studios: [(show.network && show.network.name) || (show.webChannel && show.webChannel.name)].filter(Boolean),
      runtime: show.averageRuntime || show.runtime || null,
      language: show.language || null,
      seasons: seasons,
      totalSeasons: seasons.length,
      totalEpisodes: episodes.filter(function (e) { const t = episodeTime(e); return t != null && t <= now; }).length,
      nextRelease: null,
      fetchedAt: Date.now(),
      attribution: 'TVmaze',
      attributionUrl: 'https://www.tvmaze.com/'
    });

    const upcomingAll = episodes.map(function (e) { return { e: e, t: episodeTime(e) }; })
      .filter(function (x) { return x.t != null && x.t > now; })
      .sort(function (a, b) { return a.t - b.t; });

    item.schedule = upcomingAll.slice(0, 120).map(function (x) {
      return { season: Number(x.e.season), episode: Number(x.e.number), at: x.t };
    });
    if (upcomingAll.length) {
      const n = upcomingAll[0];
      item.nextRelease = {
        kind: 'episode', season: Number(n.e.season), episode: Number(n.e.number),
        at: n.t, dateOnly: false
      };
    }
    return item;
  }

  g.TVMAZE = { search: search, detail: detail, cardFrom: cardFrom, strip: strip };
})(self);
