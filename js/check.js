/* Release checking: refreshes what has come out and records notifications.
   Runs both in the app and in the service worker (periodic background sync). */
(function (g) {
  'use strict';

  const USER_FIELDS = ['progress', 'rating', 'listStatus', 'addedAt', 'releasedKnown', 'notes', 'manualSeasons'];

  function mergeMeta(oldItem, fresh) {
    const out = Object.assign({}, oldItem, fresh);
    USER_FIELDS.forEach(function (f) {
      if (oldItem[f] !== undefined) out[f] = oldItem[f];
      else if (fresh[f] !== undefined) out[f] = fresh[f];
    });
    out.id = oldItem.id;
    if (oldItem.manualSeasons && oldItem.seasons && oldItem.seasons.length) out.seasons = oldItem.seasons;
    return out;
  }

  function mapById(nodes) {
    const m = {};
    (nodes || []).forEach(function (n) { if (n && n.id != null) m[n.id] = n; });
    return m;
  }

  /* Update an item's season numbers from a fresh AniList node. */
  function applyNode(item, node) {
    if (!node) return item;
    const r = AL.releaseOf(node);
    const sched = AL.scheduleOf(node);
    const seasons = (item.seasons || []).map(function (s) {
      if (Number(s.anilistId) !== Number(node.id)) return s;
      return Object.assign({}, s, {
        episodes: r.episodes != null ? r.episodes : s.episodes,
        released: r.released,
        airingEpisode: r.airingEpisode,
        airingAt: r.airingAt,
        atDateOnly: false,
        status: AL.normStatus(node.status),
        schedule: sched.length ? sched : (s.schedule || [])
      });
    });
    item.seasons = seasons;
    if (AL.buildSchedule) item.schedule = AL.buildSchedule(seasons);
    item.status = AL.normStatus(node.status);
    item.statusRaw = node.status;
    item.totalEpisodes = node.episodes != null ? Number(node.episodes) : item.totalEpisodes;
    if (item.kind !== 'anime') {
      item.totalChapters = node.chapters != null ? Number(node.chapters) : item.totalChapters;
      item.chaptersReleased = node.chapters != null ? Number(node.chapters) : item.chaptersReleased;
    }
    const airing = seasons.find(function (s) { return s.airingAt && s.airingEpisode; });
    item.nextRelease = airing
      ? { kind: 'episode', season: airing.n, episode: airing.airingEpisode, at: airing.airingAt, dateOnly: false }
      : (item.kind === 'anime' ? null : item.nextRelease || null);
    item.metaFetchedAt = Date.now();
    return item;
  }

  /* Full refresh of one item (details screen). Keeps his progress, rating and status. */
  async function refreshItem(item) {
    if (item.source === 'anilist') {
      const fresh = await AL.getItem(item.remoteId);
      const merged = mergeMeta(item, fresh);
      if (item.kind === 'anime' && !item.manualSeasons && fresh.seasons && fresh.seasons.length) {
        merged.seasons = fresh.seasons;
        merged.totalSeasons = fresh.seasons.length;
      }
      return merged;
    }
    if (item.source === 'tmdb') {
      const fresh = await TMDB.detail(item.kind, item.remoteId);
      return mergeMeta(item, fresh);
    }
    if (item.source === 'tvmaze') {
      const fresh = await TVMAZE.detail(item.remoteId);
      return mergeMeta(item, fresh);
    }
    return item;
  }

  function latestReleased(item) {
    if (Progress.isReading(item.kind)) {
      const released = item.chaptersReleased != null ? Number(item.chaptersReleased)
        : (item.totalChapters != null ? Number(item.totalChapters) : null);
      return released == null ? null : { chapter: released };
    }
    if (item.kind === 'movie') return null;
    const seasons = item.seasons || [];
    if (!seasons.length) return null;
    const last = seasons[seasons.length - 1];
    const rel = Progress.releasedInSeason(item, last.n);
    if (rel == null) return null;
    return { season: Number(last.n), episode: rel };
  }

  function isNewer(cur, known) {
    if (!cur) return false;
    if (!known) return false;
    if (cur.chapter != null) return Number(cur.chapter) > Number(known.chapter || 0);
    const cs = Number(cur.season || 1), ce = Number(cur.episode || 0);
    const ks = Number(known.season || 0), ke = Number(known.episode || 0);
    if (cs > ks) return true;
    if (cs === ks && ce > ke) return true;
    return false;
  }

  function labelFor(item, cur, known) {
    if (cur.chapter != null) {
      const from = Number(known.chapter || 0) + 1;
      const to = Number(cur.chapter);
      if (to - from <= 0) return 'الفصل ' + to + ' نزل';
      return 'الفصول ' + from + '–' + to + ' نزلت';
    }
    const to = Number(cur.episode);
    const from = Number(known.season) === Number(cur.season) ? Number(known.episode || 0) + 1 : 1;
    if (to - from <= 0) return 'الحلقة ' + to + ' من الموسم ' + cur.season + ' نزلت';
    return 'الحلقات ' + from + '–' + to + ' من الموسم ' + cur.season + ' نزلت';
  }

  /* ---------- batch check ---------- */
  async function runCheck(opts) {
    opts = opts || {};
    const items = await DB.all('items');
    const settings = await DB.settings();
    const now = Date.now();
    const result = { checked: 0, created: 0, errors: [] };

    if (!items.length) {
      await DB.saveSettings({ lastCheckAt: now });
      return result;
    }

    const animeIds = new Set(), mangaIds = new Set(), tmdbItems = [], tvmazeItems = [];
    items.forEach(function (it) {
      if (it.source === 'anilist') {
        if (it.kind === 'anime') {
          const ids = (it.seasons && it.seasons.length)
            ? it.seasons.map(function (s) { return s.anilistId || it.remoteId; })
            : [it.remoteId];
          ids.forEach(function (id) { if (id) animeIds.add(Number(id)); });
        } else {
          mangaIds.add(Number(it.remoteId));
        }
      } else if (it.source === 'tmdb' && it.listStatus !== 'completed') {
        tmdbItems.push(it);
      } else if (it.source === 'tvmaze' && it.listStatus !== 'completed') {
        tvmazeItems.push(it);
      }
    });

    let animeNodes = {}, mangaNodes = {};
    try {
      const [a, m] = await Promise.all([
        animeIds.size ? AL.mediaByIds(Array.from(animeIds), 'ANIME') : [],
        mangaIds.size ? AL.mediaByIds(Array.from(mangaIds), 'MANGA') : []
      ]);
      animeNodes = mapById(a);
      mangaNodes = mapById(m);
    } catch (e) {
      result.errors.push(String(e.message || e));
    }

    /* TMDB: only in the foreground app, and only a few per run (rate friendly). */
    const tmdbFresh = {};
    if (opts.includeTmdb && tmdbItems.length) {
      try {
        if (await TMDB.hasKey()) {
          const slice = tmdbItems.slice(0, 12);
          for (let i = 0; i < slice.length; i++) {
            try { tmdbFresh[slice[i].id] = await TMDB.detail(slice[i].kind, slice[i].remoteId); }
            catch (e) { /* ignore one item */ }
          }
        }
      } catch (e) { result.errors.push(String(e.message || e)); }
    }

    /* TVmaze: one call per series, in parallel. */
    const tvzFresh = {};
    if (tvmazeItems.length) {
      const slice = tvmazeItems.slice(0, 12);
      await Promise.all(slice.map(async function (it) {
        try { tvzFresh[it.id] = await TVMAZE.detail(it.remoteId); } catch (e) {}
      }));
    }

    const notifications = [];
    const toSave = [];

    for (let i = 0; i < items.length; i++) {
      let it = items[i];
      if (it.source === 'anilist') {
        if (it.kind === 'anime') {
          const ids = (it.seasons && it.seasons.length)
            ? it.seasons.map(function (s) { return s.anilistId || it.remoteId; })
            : [it.remoteId];
          ids.forEach(function (id) { if (animeNodes[Number(id)]) it = applyNode(it, animeNodes[Number(id)]); });
        } else if (mangaNodes[Number(it.remoteId)]) {
          it = applyNode(it, mangaNodes[Number(it.remoteId)]);
        }
      } else if (it.source === 'tmdb' && tmdbFresh[it.id]) {
        const fresh = mergeMeta(it, tmdbFresh[it.id]);
        fresh.releasedKnown = it.releasedKnown;
        it = fresh;
      } else if (it.source === 'tvmaze' && tvzFresh[it.id]) {
        const fresh = mergeMeta(it, tvzFresh[it.id]);
        fresh.releasedKnown = it.releasedKnown;
        it = fresh;
      }

      const cur = latestReleased(it);
      if (isNewer(cur, it.releasedKnown)) {
        const label = labelFor(it, cur, it.releasedKnown);
        notifications.push({
          ts: now, itemId: it.id, title: it.title, cover: it.cover || null,
          kind: cur.chapter != null ? 'chapter' : 'episode',
          season: cur.season || null, episode: cur.episode || null, chapter: cur.chapter || null,
          label: label, read: false
        });
        it.releasedKnown = cur;
      }
      result.checked++;
      toSave.push(it);
    }

    for (let i = 0; i < toSave.length; i++) {
      try { await DB.put('items', toSave[i]); } catch (e) { result.errors.push('save failed'); }
    }
    for (let i = 0; i < notifications.length; i++) {
      try { await DB.put('notifications', notifications[i]); } catch (e) {}
    }
    result.created = notifications.length;
    result.notifications = notifications;

    await DB.saveSettings({ lastCheckAt: now });
    try { await DB.cachePrune(); } catch (e) {}
    return result;
  }

  async function unreadCount() {
    const all = await DB.all('notifications');
    return all.filter(function (n) { return !n.read; }).length;
  }

  g.Checker = {
    runCheck: runCheck, refreshItem: refreshItem, mergeMeta: mergeMeta,
    latestReleased: latestReleased, unreadCount: unreadCount
  };
})(self);
