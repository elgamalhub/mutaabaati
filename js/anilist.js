/* AniList GraphQL client — anime, manga, manhwa, manhua. No key, no signup. */
(function (g) {
  'use strict';

  const ENDPOINT = 'https://graphql.anilist.co';
  const TTL_SEARCH = 6 * 3600e3;
  const TTL_MEDIA = 15 * 60e3;
  const mem = new Map();

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  async function gql(query, variables, tries) {
    tries = tries == null ? 2 : tries;
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ query: query, variables: variables || {} })
    });
    if (res.status === 429) {
      if (tries > 0) {
        const wait = Number(res.headers.get('Retry-After') || 3) * 1000;
        await sleep(Math.min(wait, 8000));
        return gql(query, variables, tries - 1);
      }
      throw new Error('AniList بيقول استنى شوية (rate limit). جرّب تاني بعد دقيقة.');
    }
    if (!res.ok) throw new Error('AniList رجّع خطأ ' + res.status);
    const json = await res.json();
    if (json.errors && json.errors.length) {
      throw new Error(json.errors[0].message || 'خطأ من AniList');
    }
    return json.data;
  }

  /* ---------- caching ---------- */
  async function cached(key, ttl, loader) {
    if (mem.has(key)) {
      const hit = mem.get(key);
      if (Date.now() - hit.at < ttl) return hit.v;
    }
    try {
      const disk = await DB.cacheGet(key, ttl);
      if (disk) { mem.set(key, { v: disk, at: Date.now() }); return disk; }
    } catch (e) { /* ignore */ }
    try {
      const v = await loader();
      mem.set(key, { v: v, at: Date.now() });
      try { await DB.cachePut(key, v); } catch (e) {}
      return v;
    } catch (err) {
      /* offline / error: fall back to stale disk cache */
      const stale = await DB.cacheGet(key, null).catch(function () { return null; });
      if (stale) return stale;
      throw err;
    }
  }

  /* ---------- fragments ---------- */
  const TITLE = 'title{romaji english native} synonyms';
  const CARD = 'id idMal type format status seasonYear episodes chapters countryOfOrigin averageScore popularity ' +
    TITLE + ' coverImage{extraLarge large color}';
  const FULL = CARD + ' season description(asHtml:false) genres siteUrl bannerImage duration volumes ' +
    'startDate{year month day} endDate{year month day} ' +
    'studios(isMain:true){nodes{name}} ' +
    'nextAiringEpisode{episode airingAt timeUntilAiring} ' +
    'airingSchedule(notYetAired:true,perPage:50){nodes{episode airingAt}}';

  const RELATION_NODE = 'id type format status seasonYear episodes chapters countryOfOrigin ' +
    TITLE + ' coverImage{extraLarge large color} description(asHtml:false) genres ' +
    'nextAiringEpisode{episode airingAt} airingSchedule(notYetAired:true,perPage:50){nodes{episode airingAt}}';

  /* ---------- mapping ---------- */
  function hasAr(s) { return /[\u0600-\u06FF]/.test(String(s || '')); }

  function titlesOf(m) {
    const t = m.title || {};
    const syn = m.synonyms || [];
    let arabic = null;
    const pool = [t.native, t.english, t.romaji].concat(syn);
    for (let i = 0; i < pool.length; i++) {
      if (hasAr(pool[i])) { arabic = pool[i]; break; }
    }
    return {
      primary: arabic || t.english || t.romaji || t.native || 'بدون اسم',
      arabic: arabic,
      english: t.english || null,
      romaji: t.romaji || null,
      native: t.native || null
    };
  }

  function kindOf(m) {
    if (m.type === 'ANIME') return 'anime';
    if (m.countryOfOrigin === 'KR') return 'manhwa';
    if (m.countryOfOrigin === 'CN' || m.countryOfOrigin === 'TW') return 'manhua';
    return 'manga';
  }

  function normStatus(s) {
    if (s === 'RELEASING') return 'airing';
    if (s === 'FINISHED') return 'finished';
    if (s === 'NOT_YET_RELEASED') return 'upcoming';
    if (s === 'CANCELLED') return 'cancelled';
    if (s === 'HIATUS') return 'airing';
    return 'finished';
  }

  /* Released episodes for one season node. */
  function releaseOf(node) {
    const total = node.episodes != null ? Number(node.episodes) : null;
    const na = node.nextAiringEpisode;
    if (na && na.episode) {
      return {
        episodes: total,
        released: Math.max(0, Number(na.episode) - 1),
        airingEpisode: Number(na.episode),
        airingAt: na.airingAt ? Number(na.airingAt) * 1000 : null,
        atDateOnly: false
      };
    }
    if (node.status === 'NOT_YET_RELEASED') {
      return { episodes: total, released: 0, airingEpisode: null, airingAt: null, atDateOnly: false };
    }
    return { episodes: total, released: total != null ? total : 0, airingEpisode: null, airingAt: null, atDateOnly: false };
  }

  function cardFrom(m) {
    const t = titlesOf(m);
    return {
      id: 'al-' + m.id,
      source: 'anilist',
      remoteId: m.id,
      idMal: m.idMal || null,
      kind: kindOf(m),
      titles: t,
      title: t.primary,
      cover: (m.coverImage && (m.coverImage.extraLarge || m.coverImage.large)) || null,
      color: (m.coverImage && m.coverImage.color) || null,
      year: m.seasonYear || (m.startDate && m.startDate.year) || null,
      score: m.averageScore != null ? Math.round(m.averageScore) / 10 : null,
      popularity: m.popularity || 0,
      format: m.format || null,
      status: normStatus(m.status),
      statusRaw: m.status,
      siteUrl: m.siteUrl || ('https://anilist.co/' + (m.type === 'ANIME' ? 'anime' : 'manga') + '/' + m.id)
    };
  }


  /* a season the source already knows is coming but that has not aired yet */
  function announcementsFrom(m) {
    const out = [];
    const edges = (m && m.relations && m.relations.edges) || [];
    edges.forEach(function (e) {
      const n = e && e.node;
      if (!n || e.relationType !== 'SEQUEL') return;
      if (n.type !== 'ANIME' || n.status !== 'NOT_YET_RELEASED') return;
      const t = titlesOf(n);
      out.push({
        anilistId: n.id,
        title: t.primary,
        url: 'https://anilist.co/anime/' + n.id,
        format: n.format || null,
        label: n.format === 'MOVIE' ? 'فيلم جديد اتعلن' : 'موسم جديد اتعلن',
        at: 0
      });
    });
    return out;
  }

  /* Season chain: walk PREQUEL back to the first season, then SEQUEL forward.
     AniList relations are noisy (specials, spin-offs, side stories), so a node only
     joins the chain when it is a TV-family entry of the same franchise. */
  const SEASON_FORMATS = ['TV', 'TV_SHORT', 'ONA'];
  const STOPWORDS = { the: 1, and: 1, of: 1, no: 1, wa: 1, ga: 1, wo: 1, ni: 1, de: 1, to: 1,
    season: 1, seasons: 1, part: 1, movie: 1, film: 1, special: 1, specials: 1, ova: 1, ona: 1 };

  function tokensOf(node) {
    const t = (node && node.title) || {};
    const all = [t.romaji, t.english, t.native].filter(Boolean).join(' ');
    const out = {};
    String(all).toLowerCase().replace(/[^a-z0-9\u0600-\u06FF\s]/g, ' ')
      .split(/\s+/).forEach(function (w) {
        if (w.length >= 4 && !/^\d+$/.test(w) && !STOPWORDS[w]) out[w] = 1;
      });
    return out;
  }

  function sameFranchise(a, b) {
    const A = tokensOf(a), B = tokensOf(b);
    for (const k in A) if (B[k]) return true;
    return false;
  }

  function isSeasonNode(node) {
    if (!node || node.type !== 'ANIME') return false;
    if (SEASON_FORMATS.indexOf(node.format) < 0) return false;
    if (node.episodes === 1) return false; /* a one-episode special is not a season */
    return true;
  }

  function sequelEdges(node) {
    const edges = (node.relations && node.relations.edges) || [];
    const out = [];
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      const n = e.node;
      if (!n || n.type !== 'ANIME') continue;
      if (e.relationType !== 'SEQUEL' && e.relationType !== 'PREQUEL') continue;
      if (SEASON_FORMATS.indexOf(n.format) < 0) continue;
      out.push({ dir: e.relationType, node: n });
    }
    return out;
  }

  async function relationsOf(id) {
    return cached('al:rel:' + id, TTL_MEDIA, async function () {
      const data = await gql(
        'query($id:Int){Media(id:$id,type:ANIME){id relations{edges{relationType node{' + RELATION_NODE + '}}}}}',
        { id: id });
      return data.Media;
    });
  }

  async function buildChain(root) {
    const seen = {};
    seen[root.id] = root;

    /* 1. walk back to the earliest season */
    let first = root;
    let guard = 0;
    while (guard++ < 6) {
      const back = sequelEdges(first).filter(function (x) {
        return x.dir === 'PREQUEL' && !seen[x.node.id] && isSeasonNode(x.node) && sameFranchise(x.node, first);
      });
      let moved = false;
      if (back.length) {
        const cand = back[0].node;
        seen[cand.id] = cand;
        first = cand;
        moved = true;
      }
      if (!moved) break;
      if (!first.relations) {
        try { first = Object.assign({}, first, await relationsOf(first.id)); } catch (e) { break; }
      }
    }

    /* 2. walk forward through sequels */
    const chain = [first];
    let cur = first;
    guard = 0;
    while (guard++ < 10) {
      if (!cur.relations) {
        try { cur = Object.assign({}, cur, await relationsOf(cur.id)); } catch (e) { break; }
        chain[chain.length - 1] = cur;
      }
      const fwd = sequelEdges(cur).filter(function (x) {
        return x.dir === 'SEQUEL' && !seen[x.node.id] && isSeasonNode(x.node) && sameFranchise(x.node, cur);
      });
      let next = fwd.length ? fwd[0].node : null;
      if (!next) break;
      seen[next.id] = next;
      chain.push(next);
      cur = next;
    }
    /* safety: a chain that lost the title he opened is not a chain */
    if (!chain.some(function (n) { return Number(n.id) === Number(root.id); })) return [root];
    return chain;
  }

  function scheduleOf(node) {
    const nodes = (node && node.airingSchedule && node.airingSchedule.nodes) || [];
    return nodes.map(function (x) {
      return { episode: Number(x.episode), at: Number(x.airingAt) * 1000 };
    }).filter(function (x) { return x.at > 0; })
      .sort(function (a, b) { return a.at - b.at; });
  }

  function buildSchedule(seasons) {
    const out = [];
    (seasons || []).forEach(function (s) {
      (s.schedule || []).forEach(function (x) {
        out.push({ season: Number(s.n), episode: Number(x.episode), at: Number(x.at) });
      });
    });
    out.sort(function (a, b) { return a.at - b.at; });
    return out.slice(0, 120);
  }

  function seasonsFromChain(chain) {
    return chain.map(function (node, i) {
      const r = releaseOf(node);
      return {
        n: i + 1,
        anilistId: node.id,
        title: (titlesOf(node).primary) || null,
        episodes: r.episodes,
        released: r.released,
        airingEpisode: r.airingEpisode,
        airingAt: r.airingAt,
        atDateOnly: false,
        status: normStatus(node.status),
        year: node.seasonYear || null,
        schedule: scheduleOf(node)
      };
    });
  }

  function itemFromMedia(m, chain) {
    const _ann = announcementsFrom(m);
    const base = cardFrom(m);
    const kind = base.kind;
    const item = Object.assign({}, base, {
      banner: m.bannerImage || null,
      description: (m.description || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim(),
      genres: m.genres || [],
      studios: (m.studios && m.studios.nodes || []).map(function (s) { return s.name; }),
      totalChapters: m.chapters != null ? Number(m.chapters) : null,
      chaptersReleased: m.chapters != null ? Number(m.chapters) : null,
      totalEpisodes: m.episodes != null ? Number(m.episodes) : null,
      runtime: m.duration != null ? Number(m.duration) : null,
      seasons: [],
      schedule: [],
      nextRelease: null,
      announcements: _ann,
      fetchedAt: Date.now()
    });

    if (kind === 'anime') {
      const list = chain && chain.length ? seasonsFromChain(chain) : [Object.assign({ n: 1, anilistId: m.id, title: item.title }, releaseOf(m), { status: normStatus(m.status), year: item.year, schedule: scheduleOf(m) })];
      item.seasons = list;
      item.totalSeasons = list.length;
      item.schedule = buildSchedule(list);
      const airing = list.find(function (s) { return s.airingAt && s.airingEpisode; });
      if (airing) {
        item.nextRelease = { kind: 'episode', season: airing.n, episode: airing.airingEpisode, at: airing.airingAt, dateOnly: false };
      }
    }
    return item;
  }

  /* ---------- public API ---------- */
  const TYPE_FOR = { anime: 'ANIME', manga: 'MANGA', manhwa: 'MANGA', manhua: 'MANGA' };
  const COUNTRY_FOR = { manga: 'JP', manhwa: 'KR', manhua: 'CN' };

  async function searchKind(kind, q, page) {
    const type = TYPE_FOR[kind] || 'ANIME';
    const country = COUNTRY_FOR[kind];
    /* AniList treats an explicit null countryOfOrigin as "match nothing",
       so the filter is only written into the query when it exists. */
    const filter = country ? ',countryOfOrigin:"' + country + '"' : '';
    const query = 'query($q:String,$page:Int,$type:MediaType){' +
      'Page(page:$page,perPage:24){media(search:$q,type:$type' + filter + ',sort:SEARCH_MATCH){' + CARD + '}}}';
    const vars = { q: q, page: page || 1, type: type };
    const key = 'al:s:' + kind + ':' + q.toLowerCase() + ':' + (page || 1);
    const data = await cached(key, TTL_SEARCH, function () { return gql(query, vars); });
    return (data.Page.media || []).filter(Boolean).map(cardFrom);
  }

  async function search(kind, q, page) {
    if (kind === 'all') {
      const [anime, manga] = await Promise.all([searchKind('anime', q, page), searchKind('manga', q, page)]);
      const merged = anime.concat(manga).sort(function (a, b) { return (b.popularity || 0) - (a.popularity || 0); });
      return merged;
    }
    return searchKind(kind, q, page);
  }

  async function mediaFull(id) {
    return cached('al:m:' + id, TTL_MEDIA, async function () {
      const data = await gql('query($id:Int){Media(id:$id){' + FULL + ' relations{edges{relationType node{' + RELATION_NODE + '}}}}}', { id: id });
      return data.Media;
    });
  }

  async function getItem(id, opts) {
    const m = await mediaFull(id);
    let chain = null;
    if (m.type === 'ANIME') {
      try { chain = await buildChain(m); } catch (e) { chain = null; }
    }
    return itemFromMedia(m, chain);
  }

  async function preview(id) {
    const m = await mediaFull(id);
    const item = itemFromMedia(m, null);
    if (m.type === 'ANIME') {
      try {
        const chain = await buildChain(m);
        item.seasons = seasonsFromChain(chain);
        item.totalSeasons = item.seasons.length;
        item.schedule = buildSchedule(item.seasons);
        const airing = item.seasons.find(function (s) { return s.airingAt && s.airingEpisode; });
        if (airing) item.nextRelease = { kind: 'episode', season: airing.n, episode: airing.airingEpisode, at: airing.airingAt, dateOnly: false };
      } catch (e) { /* keep single season */ }
    }
    return item;
  }

  /* Batch lookup for release checks: returns {id: mediaNode} */
  async function mediaByIds(ids, type) {
    if (!ids.length) return [];
    const out = [];
    const chunks = [];
    for (let i = 0; i < ids.length; i += 40) chunks.push(ids.slice(i, i + 40));
    for (let i = 0; i < chunks.length; i++) {
      const data = await gql('query($ids:[Int],$type:MediaType){Page(perPage:50){media(id_in:$ids,type:$type){' + CARD +
        ' nextAiringEpisode{episode airingAt} description(asHtml:false) airingSchedule(notYetAired:true,perPage:50){nodes{episode airingAt}}}}}', { ids: chunks[i], type: type });
      const list = (data.Page && data.Page.media) || [];
      for (let j = 0; j < list.length; j++) out.push(list[j]);
    }
    return out;
  }

  g.AL = {
    gql: gql, search: search, getItem: getItem, preview: preview, mediaByIds: mediaByIds,
    releaseOf: releaseOf, normStatus: normStatus, titlesOf: titlesOf, cardFrom: cardFrom,
    itemFromMedia: itemFromMedia, announcementsFrom: announcementsFrom, seasonsFromChain: seasonsFromChain, kindOf: kindOf,
    scheduleOf: scheduleOf, buildSchedule: buildSchedule
  };
})(self);
