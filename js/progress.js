/* The tracking rules — pure functions, no DOM, no network.
   Every rule the app applies to his progress lives here, so it can be tested. */
(function (g) {
  'use strict';

  const READING = ['manga', 'manhwa', 'manhua'];

  function isReading(kind) { return READING.indexOf(kind) >= 0; }
  function isShow(kind) { return !isReading(kind) && kind !== 'movie'; }

  function seasons(item) { return (item && item.seasons) || []; }

  function seasonEntry(item, n) {
    const list = seasons(item);
    for (let i = 0; i < list.length; i++) {
      if (Number(list[i].n) === Number(n)) return list[i];
    }
    return null;
  }

  function seasonCount(item) {
    const list = seasons(item);
    if (list.length) return list.length;
    return item && item.totalSeasons ? Number(item.totalSeasons) : 1;
  }

  /* What is available to watch/read right now. */
  function releasedInSeason(item, n) {
    const s = seasonEntry(item, n);
    if (!s) return null;
    if (s.released != null) return Number(s.released);
    if (s.airingEpisode != null) return Math.max(0, Number(s.airingEpisode) - 1);
    if (s.episodes != null) return Number(s.episodes);
    return null;
  }

  /* Returns the next release we know about, or null. */
  function nextRelease(item) {
    if (!item) return null;
    if (isReading(item.kind)) {
      if (item.nextRelease && item.nextRelease.at) return item.nextRelease;
      return null;
    }
    const list = seasons(item);
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.airingAt && s.airingEpisode) {
        return { kind: 'episode', season: Number(s.n), episode: Number(s.airingEpisode), at: Number(s.airingAt) };
      }
    }
    return item.nextRelease || null;
  }

  function progressText(item) {
    if (!item || !item.progress) return '';
    if (isReading(item.kind)) {
      const c = Number(item.progress.chapter || 0);
      const total = item.totalChapters != null ? Number(item.totalChapters) : null;
      return 'الفصل ' + c + (total ? ' من ' + total : '');
    }
    if (item.kind === 'movie') {
      return item.listStatus === 'completed' ? 'اتفرجت عليه' : 'لسه ما اتفرجتش';
    }
    const s = Number(item.progress.season || 1);
    const e = Number(item.progress.episode || 0);
    const info = seasonEntry(item, s);
    const eps = info && info.episodes != null ? Number(info.episodes) : null;
    return 'الموسم ' + s + ' • الحلقة ' + e + (eps ? ' من ' + eps : '');
  }

  /* Percent for the bar. */
  function percent(item) {
    if (!item) return 0;
    if (isReading(item.kind)) {
      const total = item.totalChapters != null ? Number(item.totalChapters) : null;
      const c = Number(item.progress && item.progress.chapter || 0);
      if (!total) return item.listStatus === 'completed' ? 100 : 0;
      return Math.max(0, Math.min(100, Math.round(c / total * 100)));
    }
    if (item.kind === 'movie') return item.listStatus === 'completed' ? 100 : 0;
    const s = Number(item.progress && item.progress.season || 1);
    const e = Number(item.progress && item.progress.episode || 0);
    const info = seasonEntry(item, s);
    const eps = info && info.episodes != null ? Number(info.episodes) : null;
    if (item.listStatus === 'completed') return 100;
    if (!eps) {
      const rel = releasedInSeason(item, s);
      if (rel && rel > 0) return Math.max(0, Math.min(100, Math.round(e / rel * 100)));
      return 0;
    }
    return Math.max(0, Math.min(100, Math.round(e / eps * 100)));
  }

  function refuse(code, message, extra) {
    return Object.assign({ ok: false, code: code, message: message }, extra || {});
  }

  /* ---------------- the plus button ---------------- */
  function evaluate(item) {
    if (!item) return refuse('no-item', 'مفيش عنوان.');
    if (isReading(item.kind)) return evalReading(item);
    if (item.kind === 'movie') {
      if (item.listStatus === 'completed') return refuse('movie-done', 'انت مسجّل إنك اتفرجت عليه خلاص.');
      return { ok: true, progress: item.progress || {}, completed: true };
    }
    return evalWatching(item);
  }

  function evalWatching(item) {
    const s = Number((item.progress && item.progress.season) || 1);
    const e = Number((item.progress && item.progress.episode) || 0);
    const cur = seasonEntry(item, s);
    const released = cur ? releasedInSeason(item, s) : null;
    const epCount = cur && cur.episodes != null ? Number(cur.episodes) : null;
    const airingEp = cur && cur.airingEpisode != null ? Number(cur.airingEpisode) : null;
    const airingAt = cur && cur.airingAt ? Number(cur.airingAt) : null;

    /* Rule: while the season is still airing, plus must not move forward. */
    if (released != null && e >= released) {
      const next = seasonEntry(item, s + 1);

      /* Season finished, next season already has episodes out: step across. */
      if (next && releasedInSeason(item, s + 1) > 0 && !(airingEp && airingAt)) {
        return { ok: true, progress: { season: s + 1, episode: 1 }, crossedSeason: true };
      }

      if (airingEp && airingAt) {
        return refuse('episode-unreleased',
          'الحلقة ' + airingEp + ' من الموسم ' + s + ' لسه ما نزلتش.',
          { at: airingAt, episode: airingEp, season: s, dateOnly: !!(cur && cur.atDateOnly) });
      }
      if (next) {
        const nextAt = next.airingAt || null;
        return refuse('next-season-waiting',
          'خلصت الموسم ' + s + '. الموسم ' + (s + 1) + ' لسه ما بدأش' + (nextAt ? '، هينزل ' + fmtWhen(nextAt, next.atDateOnly) + '.' : '.'),
          { at: nextAt, season: s + 1, episode: 1, dateOnly: !!next.atDateOnly });
      }
      if (epCount != null && e >= epCount) {
        return { ok: true, completed: true, progress: { season: s, episode: e } };
      }
      /* No airing info, nothing after this season: treat as finished. */
      return { ok: true, completed: true, progress: { season: s, episode: e } };
    }

    if (released == null && epCount != null && e >= epCount) {
      return { ok: true, completed: true, progress: { season: s, episode: e } };
    }

    return { ok: true, progress: { season: s, episode: e + 1 } };
  }

  function evalReading(item) {
    const c = Number((item.progress && item.progress.chapter) || 0);
    const total = item.totalChapters != null ? Number(item.totalChapters) : null;
    let released = item.chaptersReleased != null ? Number(item.chaptersReleased) : total;
    const next = nextRelease(item);

    if (released != null && c >= released) {
      if (item.status === 'airing') {
        const msg = next && next.at
          ? 'الفصل ' + (c + 1) + ' لسه ما نزلش، هينزل ' + fmtWhen(next.at, next.dateOnly) + '.'
          : 'الفصل ' + (c + 1) + ' لسه ما نزلش، ومفيش موعد معلن للفصل الجاي.';
        return refuse('chapter-unreleased', msg, { at: next && next.at || null, chapter: c + 1, dateOnly: !!(next && next.dateOnly) });
      }
      if (total != null && c >= total) {
        return { ok: true, completed: true, progress: { chapter: c } };
      }
    }
    return { ok: true, progress: { chapter: c + 1 } };
  }

  /* ---------------- the minus button ---------------- */
  function retreat(item) {
    if (!item) return { ok: false, progress: item && item.progress };
    if (isReading(item.kind)) {
      const c = Number((item.progress && item.progress.chapter) || 0);
      if (c <= 0) return { ok: false, progress: { chapter: 0 } };
      return { ok: true, progress: { chapter: c - 1 } };
    }
    if (item.kind === 'movie') {
      return { ok: false, progress: item.progress || {} };
    }
    const s = Number((item.progress && item.progress.season) || 1);
    const e = Number((item.progress && item.progress.episode) || 0);
    if (e > 1) return { ok: true, progress: { season: s, episode: e - 1 } };
    if (s > 1) {
      const prev = seasonEntry(item, s - 1);
      const eps = prev && prev.episodes != null ? Number(prev.episodes) : (prev ? releasedInSeason(item, s - 1) : 1);
      return { ok: true, progress: { season: s - 1, episode: Math.max(1, eps || 1) } };
    }
    return { ok: false, progress: { season: s, episode: e } };
  }


  /* ---------------- "خلصت الموسم" ---------------- */
  /* Marks a whole season watched, but never past what has actually released. */
  function finishSeason(item, n) {
    const s = Number(n);
    const entry = seasonEntry(item, s);
    if (!entry) return { ok: false, reason: 'no-season' };
    const released = releasedInSeason(item, s);
    if (released == null || released <= 0) return { ok: false, reason: 'not-released', released: released || 0 };
    const curS = Number((item.progress && item.progress.season) || 1);
    const curE = Number((item.progress && item.progress.episode) || 0);
    if (curS > s) return { ok: false, reason: 'already-ahead', current: { season: curS, episode: curE } };

    const total = entry.episodes != null ? Number(entry.episodes) : null;
    const target = total != null ? Math.min(released, total) : released;
    const episode = curS === s ? Math.max(curE, target) : target;
    const airing = (entry.airingEpisode != null && entry.airingAt != null) || (total != null && released < total);
    const lastSeason = s >= seasonCount(item);
    const completed = lastSeason && total != null && released >= total;
    return {
      ok: true, progress: { season: s, episode: episode },
      released: released, total: total, airing: airing, completed: completed
    };
  }

  /* ---------------- stats ---------------- */
  function watchedEpisodes(item) {
    if (!item) return 0;
    if (isReading(item.kind)) return 0;
    if (item.kind === 'movie') return item.listStatus === 'completed' ? 1 : 0;
    const list = seasons(item);
    const s = Number((item.progress && item.progress.season) || 1);
    const e = Number((item.progress && item.progress.episode) || 0);
    if (!list.length) return item.listStatus === 'completed' ? e : e;
    if (item.listStatus === 'completed') {
      let all = 0;
      for (let i = 0; i < list.length; i++) {
        const n = list[i].episodes != null ? Number(list[i].episodes) : (releasedInSeason(item, list[i].n) || 0);
        all += n;
      }
      return all;
    }
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      if (Number(list[i].n) < s) {
        const c = list[i].episodes != null ? Number(list[i].episodes) : (releasedInSeason(item, list[i].n) || 0);
        n += c;
      }
    }
    return n + e;
  }

  function watchedChapters(item) {
    if (!item || !isReading(item.kind)) return 0;
    const c = Number((item.progress && item.progress.chapter) || 0);
    if (item.listStatus === 'completed' && item.totalChapters != null) return Math.max(c, Number(item.totalChapters));
    return c;
  }

  function watchedMinutes(item) {
    const rt = item && item.runtime != null ? Number(item.runtime) : null;
    if (!rt) return 0;
    return watchedEpisodes(item) * rt;
  }

  /* Date text used inside messages (no Intl dependency: UTC-free, local tz). */
  function fmtWhen(ts, dateOnly) {
    try {
      const d = new Date(Number(ts));
      const opts = dateOnly
        ? { weekday: 'long', day: 'numeric', month: 'long' }
        : { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' };
      const s = new Intl.DateTimeFormat('ar-EG-u-nu-latn', opts).format(d);
      return s.replace(/[٠-٩]/g, function (x) { return String(x.charCodeAt(0) - 0x0660); });
    } catch (e) { return ''; }
  }

  /* Is the item fully caught up with what's released? */
  function isCaughtUp(item) {
    if (!item) return false;
    if (isReading(item.kind)) {
      const c = Number((item.progress && item.progress.chapter) || 0);
      const released = item.chaptersReleased != null ? Number(item.chaptersReleased) : (item.totalChapters != null ? Number(item.totalChapters) : null);
      return released != null && c >= released;
    }
    const s = Number((item.progress && item.progress.season) || 1);
    const e = Number((item.progress && item.progress.episode) || 0);
    const released = releasedInSeason(item, s);
    return released != null && e >= released;
  }

  g.Progress = {
    isReading: isReading, isShow: isShow, seasonEntry: seasonEntry, seasonCount: seasonCount,
    releasedInSeason: releasedInSeason, nextRelease: nextRelease, progressText: progressText,
    percent: percent, evaluate: evaluate, retreat: retreat, fmtWhen: fmtWhen, isCaughtUp: isCaughtUp,
    finishSeason: finishSeason, watchedEpisodes: watchedEpisodes, watchedChapters: watchedChapters,
    watchedMinutes: watchedMinutes
  };
})(self);
