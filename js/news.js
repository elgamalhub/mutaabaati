/* What's new: news and announcements about the titles in the list.
   Sources, all free and keyless: Jikan v4 (news for anime and manga, needs the MAL id that
   AniList gives us as idMal) and AniList itself (a new season that has been announced). */
(function (g) {
  'use strict';

  const JIKAN = 'https://api.jikan.moe/v4';
  const NEWS_TTL = 12 * 3600e3;      /* a title's news is reused for 12 hours */
  const EMPTY_TTL = 3 * 864e5;       /* a title with no news is not asked again for 3 days */
  const REFRESH_GAP = 2 * 3600e3;    /* no full refresh more often than every 2 hours */
  const PER_RUN = 6;                 /* how many titles one refresh may ask about */
  const GAP_MS = 450;                /* Jikan allows ~3 requests a second, 60 a minute */
  const FEED_MAX = 60;
  const FEED_DAYS = 120;

  let running = false;

  function key(id) { return 'news:' + id; }

  /* ---------- pure helpers (tested) ---------- */
  function normalize(raw) {
    if (!raw || !raw.title) return null;
    const at = raw.date ? Date.parse(raw.date) : 0;
    return {
      id: raw.url || raw.title,
      title: String(raw.title).trim(),
      url: raw.url || '',
      at: at && !isNaN(at) ? at : 0,
      excerpt: String(raw.excerpt || '').replace(/\s+/g, ' ').trim().slice(0, 260),
      author: raw.author ? String(raw.author).trim() : ''
    };
  }

  /* merge per-title caches into one feed: newest first, no duplicate links, nothing ancient */
  function buildFeed(entries, now) {
    const t = now || Date.now();
    const seen = {};
    const out = [];
    (entries || []).forEach(function (e) {
      if (!e || !e.url) return;
      if (e.at && t - e.at > FEED_DAYS * 864e5) return;
      if (seen[e.url]) return;
      seen[e.url] = 1;
      out.push(e);
    });
    out.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    return out.slice(0, FEED_MAX);
  }

  function needsFetch(row, now) {
    const t = now || Date.now();
    if (!row) return true;
    if (row.blockedAt && t - row.blockedAt < EMPTY_TTL) return false;
    if (row.at && t - row.at < (row.items && row.items.length ? NEWS_TTL : EMPTY_TTL)) return false;
    return true;
  }

  /* which titles to ask about: ones with a MAL id first, freshest list entries first */
  function pickTargets(items, cached, limit) {
    const out = [];
    (items || []).forEach(function (it) {
      if (!it || !it.idMal) return;
      if (it.kind !== 'anime' && it.kind !== 'manga' && it.kind !== 'manhwa') return;
      const row = cached[it.id];
      if (!needsFetch(row)) return;
      out.push(it);
    });
    out.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    return out.slice(0, limit || PER_RUN);
  }

  /* ---------- network ---------- */
  async function jikanNews(kind, idMal) {
    const type = kind === 'anime' ? 'anime' : 'manga';
    const res = await fetch(JIKAN + '/' + type + '/' + idMal + '/news?page=1', { cache: 'no-store' });
    if (res.status === 404) return { items: [], blocked: true };
    if (res.status === 429) { const e = new Error('rate'); e.code = 429; throw e; }
    if (!res.ok) throw new Error('Jikan ' + res.status);
    const j = await res.json();
    const list = (j && j.data) || [];
    return { items: list.map(normalize).filter(Boolean) };
  }

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /* one refresh pass: a few titles, spaced out, everything cached */
  async function refresh(items, opts) {
    const o = opts || {};
    if (running) return { skipped: 'busy' };
    const s = await DB.settings();
    const now = Date.now();
    if (!o.force && s.newsAt && now - s.newsAt < REFRESH_GAP) {
      return { skipped: 'fresh', at: s.newsAt };
    }

    const cached = {};
    for (let i = 0; i < (items || []).length; i++) {
      const row = await DB.cacheGet(key(items[i].id), null);
      if (row) cached[items[i].id] = row;
    }
    const targets = pickTargets(items, cached, o.limit || PER_RUN);
    if (!targets.length) {
      await DB.saveSettings({ newsAt: now });
      return { fetched: 0, total: feed(items, cached).length };
    }

    running = true;
    let ok = 0, failed = 0, rateLimited = false;
    try {
      for (let i = 0; i < targets.length; i++) {
        const it = targets[i];
        try {
          const r = await jikanNews(it.kind, it.idMal);
          await DB.cachePut(key(it.id), { at: Date.now(), items: r.items, blocked: !!r.blocked });
          ok++;
        } catch (e) {
          failed++;
          if (e.code === 429) { rateLimited = true; break; }
        }
        if (i < targets.length - 1) await wait(GAP_MS);
      }
    } finally {
      running = false;
    }
    await DB.saveSettings({ newsAt: Date.now(), newsError: rateLimited ? 'rate' : (ok ? '' : 'failed') });
    return { fetched: ok, failed: failed, rateLimited: rateLimited, targets: targets.length };
  }

  /* ---------- reading ---------- */
  async function cachedAll(items) {
    const cached = {};
    for (let i = 0; i < (items || []).length; i++) {
      const row = await DB.cacheGet(key(items[i].id), null);
      if (row) cached[items[i].id] = row;
    }
    return cached;
  }

  function feed(items, cached) {
    const byId = {};
    (items || []).forEach(function (it) { byId[it.id] = it; });
    const entries = [];
    Object.keys(cached || {}).forEach(function (itemId) {
      const row = cached[itemId];
      const it = byId[itemId];
      if (!row || !row.items || !it) return;
      row.items.forEach(function (n) {
        entries.push(Object.assign({}, n, {
          itemId: itemId,
          itemTitle: it.title,
          kind: it.kind,
          source: 'jikan'
        }));
      });
    });
    return buildFeed(entries);
  }

  /* a new season that AniList already knows about but has not aired */
  function announcements(items) {
    const out = [];
    (items || []).forEach(function (it) {
      (it.announcements || []).forEach(function (a) {
        out.push({
          id: 'ann-' + it.id + '-' + (a.anilistId || a.title),
          title: a.title,
          url: a.url || it.siteUrl,
          at: a.at || 0,
          itemId: it.id,
          itemTitle: it.title,
          kind: it.kind,
          source: 'anilist',
          label: a.label || 'موسم جديد اتعلن'
        });
      });
    });
    out.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    return out;
  }

  g.News = {
    refresh: refresh, cachedAll: cachedAll, feed: feed, announcements: announcements,
    buildFeed: buildFeed, normalize: normalize, needsFetch: needsFetch, pickTargets: pickTargets,
    JIKAN: JIKAN
  };
})(self);
