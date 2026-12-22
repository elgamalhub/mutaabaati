/* Screen: one title — details, progress, plus/minus, rating */
(function (g) {
  'use strict';
  const U = g.U, UI = g.UI;
  let cur = null; /* {item, inList} */
  let descOpen = false;

  function sourceLabel(it) {
    if (it.source === 'tvmaze') return 'صفحة العمل على TVmaze';
    if (it.source === 'tmdb') return 'صفحة العمل على TMDB';
    return 'صفحة العمل على AniList';
  }

  function loadPreview(id) {
    if (id.indexOf('al-') === 0) return AL.preview(Number(id.slice(3)));
    if (id.indexOf('tm-tv-') === 0) return TMDB.detail('series', Number(id.slice(6)));
    if (id.indexOf('tm-movie-') === 0) return TMDB.detail('movie', Number(id.slice(9)));
    if (id.indexOf('tvz-') === 0) return TVMAZE.detail(Number(id.slice(4)));
    return Promise.reject(new Error('عنوان غير معروف'));
  }

  async function render(root, id) {
    descOpen = false;
    root.innerHTML = '<div class="details">' + UI.skeletonGrid(1) + '</div>';
    let item = null, inList = false;
    try {
      item = await DB.get('items', id);
      inList = !!item;
      if (!item) item = await loadPreview(id);
    } catch (e) {
      root.innerHTML = '<div class="notice"><h3>مش قادر أفتح العنوان</h3><p>' +
        U.esc(e.message === 'NO_KEY' ? 'المسلسلات والأفلام بتحتاج مفتاح TMDB من الإعدادات.' : (e.message || 'خطأ في الشبكة.')) +
        '</p><button class="btn" type="button" data-back>رجوع</button></div>';
      const b = root.querySelector('[data-back]');
      if (b) b.addEventListener('click', function () { history.length > 1 ? history.back() : UI.go('#/list'); });
      return;
    }
    cur = { item: item, inList: inList };
    paint(root);
    if (inList) silentRefresh(root);
  }

  async function silentRefresh(root) {
    const it = cur.item;
    const stale = Date.now() - (it.metaFetchedAt || it.fetchedAt || 0) > 10 * 60e3;
    if (!stale) return;
    try {
      const fresh = await Checker.refreshItem(it);
      fresh.updatedAt = it.updatedAt;
      await DB.put('items', fresh);
      cur.item = fresh;
      const y = window.scrollY;
      paint(root);
      window.scrollTo(0, y);
    } catch (e) { /* keep what we have */ }
  }

  function nextLine(it) {
    const nr = Progress.nextRelease(it);
    const caught = Progress.isCaughtUp(it);
    if (nr && nr.at) {
      const when = nr.dateOnly ? U.fmtDayMonth(nr.at) : U.fmtDateTime(nr.at);
      const what = nr.kind === 'chapter' ? ('الفصل ' + nr.episode) : ('الحلقة ' + nr.episode + ' من الموسم ' + nr.season);
      return '<div class="next-line live">الجاي: ' + what + ' — ' + when + '</div>';
    }
    if (caught) return '<div class="next-line">إنت متابع كل اللي نزل.</div>';
    return '';
  }

  function progressCard(it) {
    if (Progress.isReading(it.kind)) {
      const c = Number(it.progress && it.progress.chapter || 0);
      const total = it.totalChapters != null ? Number(it.totalChapters) : null;
      return '<div class="progress-top"><div><button class="progress-num" type="button" data-jump style="border:0;background:none;padding:0;color:inherit;text-align:start">الفصل <b>' + c + '</b>' +
        (total ? ' <span class="progress-sub">من ' + total + '</span>' : '') + '</button>' +
        '<div class="progress-sub">' + (it.status === 'airing' ? 'لسه بيتنزل' : 'خلص') + '</div></div>' +
        '<span class="tag ' + (it.status === 'airing' ? 'live' : '') + '">' + (it.listStatus === 'completed' ? 'خلصته' : 'بقرأ') + '</span></div>' +
        '<div class="bar"><i style="width:' + Progress.percent(it) + '%"></i></div>' + nextLine(it);
    }
    if (it.kind === 'movie') {
      return '<div class="progress-top"><div><div class="progress-num">' +
        (it.listStatus === 'completed' ? 'اتفرجت عليه' : 'لسه ما اتفرجتش') + '</div>' +
        '<div class="progress-sub">فيلم</div></div></div>';
    }
    const s = Number(it.progress && it.progress.season || 1);
    const e = Number(it.progress && it.progress.episode || 0);
    const info = Progress.seasonEntry(it, s);
    const eps = info && info.episodes != null ? info.episodes : null;
    return '<div class="progress-top"><div><button class="progress-num" type="button" data-jump style="border:0;background:none;padding:0;color:inherit;text-align:start">الموسم <b>' + s + '</b> • الحلقة <b>' + e + '</b></button>' +
      '<div class="progress-sub">' + (eps ? 'من ' + eps + ' حلقة' : 'عدد الحلقات مش معروف') +
      (Progress.seasonCount(it) > 1 ? ' • الموسم ' + s + ' من ' + Progress.seasonCount(it) : '') + '</div></div>' +
      '<span class="tag ' + (it.status === 'airing' ? 'live' : '') + '">' + (UI.statusLabel(it.status) || '') + '</span></div>' +
      '<div class="bar"><i style="width:' + Progress.percent(it) + '%"></i></div>' + nextLine(it);
  }

  function infoGrid(it) {
    const rows = [];
    rows.push(['النوع', UI.typeLabel(it.kind)]);
    if (it.year) rows.push(['السنة', String(it.year)]);
    if (it.status) rows.push(['الحالة', UI.statusLabel(it.status)]);
    if (it.score) rows.push(['التقييم العام', it.score + ' من 10']);
    if (it.kind === 'anime' || it.kind === 'series') {
      if (it.totalSeasons) rows.push(['المواسم', U.plural(it.totalSeasons, 'season')]);
    }
    if (Progress.isReading(it.kind) && it.totalChapters != null) rows.push(['الفصول', U.plural(it.totalChapters, 'chapter')]);
    if (it.totalEpisodes != null && (it.kind === 'anime' || it.kind === 'series')) rows.push(['الحلقات', U.plural(it.totalEpisodes, 'episode')]);
    if (it.studios && it.studios.length) rows.push(['الاستوديو', it.studios.slice(0, 2).join('، ')]);
    if (it.genres && it.genres.length) rows.push(['التصنيف', it.genres.slice(0, 3).join('، ')]);
    return '<div class="info-grid">' + rows.map(function (r) {
      return '<div class="info-item"><div class="k">' + U.esc(r[0]) + '</div><div class="v">' + U.esc(r[1]) + '</div></div>';
    }).join('') + '</div>';
  }

  function seasonsBlock(it) {
    if (!(it.kind === 'anime' || it.kind === 'series')) return '';
    const list = it.seasons || [];
    if (list.length < 1) return '';
    const cs = Number(it.progress && it.progress.season || 1);
    return '<div class="section"><h2>المواسم</h2><div class="card" style="padding:10px">' +
      list.map(function (s) {
        const rel = Progress.releasedInSeason(it, s.n);
        const meta = (s.episodes ? s.episodes + ' حلقة' : 'عدد غير معروف') +
          (rel != null && s.episodes != null && rel < s.episodes ? ' • نزل ' + rel : '');
        const finish = (cur.inList && rel != null && rel > 0)
          ? '<button class="mini-btn" type="button" data-finish="' + s.n + '">خلصت</button>'
          : '';
        return '<div class="season-row' + (Number(s.n) === cs && cur.inList ? ' current' : '') + '">' +
          '<span class="s-name">الموسم ' + s.n + (s.year ? ' <span class="s-meta">(' + s.year + ')</span>' : '') + '</span>' +
          '<span style="display:flex;align-items:center;gap:8px"><span class="s-meta">' + meta + '</span>' + finish + '</span></div>';
      }).join('') + '</div></div>';
  }

  function actionBar(it) {
    if (!cur.inList) return '';
    if (it.kind === 'movie') {
      const done = it.listStatus === 'completed';
      return '<div class="actionbar"><button class="step-plus" type="button" data-plus>' +
        (done ? 'اتفرجت عليه' : 'علّمه كمتفرج عليه') + '</button></div>';
    }
    const label = Progress.isReading(it.kind)
      ? ('فصل ' + Number(it.progress && it.progress.chapter || 0))
      : ('حلقة ' + Number(it.progress && it.progress.episode || 0));
    return '<div class="actionbar">' +
      '<button class="step-btn minus" type="button" data-minus aria-label="ناقص">−</button>' +
      '<button class="step-plus" type="button" data-plus>+<small>' +
      (Progress.isReading(it.kind) ? 'فصل' : 'حلقة') + '</small></button>' +
      '<span class="step-label">' + label + '</span></div>';
  }

  function paint(root) {
    const it = cur.item, inList = cur.inList;
    const hero = it.banner || it.cover || '';
    const heroBlur = !it.banner && !!it.cover;
    const alt = [it.titles && it.titles.english, it.titles && it.titles.romaji, it.titles && it.titles.native]
      .filter(Boolean).filter(function (t) { return t !== it.title; }).slice(0, 2).join(' • ');
    const tags = [];
    if (it.year) tags.push('<span class="tag">' + it.year + '</span>');
    tags.push('<span class="tag">' + U.esc(UI.typeLabel(it.kind)) + '</span>');
    if (it.status) tags.push('<span class="tag ' + (it.status === 'airing' ? 'live' : '') + '">' + U.esc(UI.statusLabel(it.status)) + '</span>');
    if (it.score) tags.push('<span class="tag hot">★ ' + it.score + '</span>');
    if (inList && it.rating) tags.push('<span class="tag hot">تقييمك ' + it.rating + '</span>');

    const rateBtns = Array.from({ length: 10 }, function (_, i) {
      return '<button class="rate-btn' + (Number(it.rating) === i + 1 ? ' on' : '') + '" type="button" data-rate="' + (i + 1) + '">' + (i + 1) + '</button>';
    }).join('');

    const desc = it.description || '';
    const longDesc = desc.length > 320;

    root.innerHTML =
      '<div class="details">' +
      '<div class="hero' + (heroBlur ? ' soft' : '') + '">' + (hero ? '<img class="' + (heroBlur ? 'blur' : '') + '" src="' + U.esc(hero) + '" alt="">' : '') +
      '<button class="back" type="button" data-back aria-label="رجوع">→</button></div>' +
      '<div class="head-row">' +
      '<div class="poster-lg">' + (it.cover ? '<img src="' + U.esc(it.cover) + '" alt="">' : '') + '</div>' +
      '<div class="head-info"><h1>' + U.esc(it.title) + '</h1>' +
      (alt ? '<div class="alt">' + U.esc(alt) + '</div>' : '') +
      '<div class="meta-row">' + tags.join('') + '</div></div></div>' +

      '<div class="section">' +
      (inList
        ? '<div class="card progress-card">' + progressCard(it) + '</div>'
        : '<div class="card" style="display:flex;flex-direction:column;gap:10px">' +
          '<p class="small" style="margin:0">العنوان ده مش في قائمتك. ضيفه عشان تتابع تقدمك وتاخد إشعارات.</p>' +
          '<div style="display:flex;gap:10px"><button class="btn btn-primary" style="flex:1" type="button" data-add="watching">أضف لقائمتي</button>' +
          '<button class="btn" type="button" data-add="planned">خطط له</button></div></div>') +
      '</div>' +

      (inList ? '<div class="section"><h2>تقييمك</h2><div class="card">' +
        '<div class="rate-row"><span class="small">إنت قيّمته بنفسك</span><span class="val" id="rate-val">' +
        (it.rating ? it.rating + ' من 10' : 'لسه ما قيّمتش') + '</span></div>' +
        '<div class="rating">' + rateBtns + '</div></div></div>' : '') +

      '<div class="section"><h2>معلومات</h2>' + infoGrid(it) + '</div>' +
      (it.source === 'tvmaze' ? '<div class="section"><div class="small">بيانات المسلسل من <a href="https://www.tvmaze.com/" target="_blank" rel="noopener">TVmaze</a> — مستخدمة حسب رخصة CC BY-SA 4.0.</div></div>' : '') +
      seasonsBlock(it) +
      (desc ? '<div class="section"><h2>القصة</h2><div class="card"><div class="desc' + (longDesc && !descOpen ? ' clamped' : '') + '" id="desc">' +
        U.esc(desc) + '</div>' + (longDesc ? '<button class="link-btn" type="button" data-desc>' + (descOpen ? 'أقل' : 'اقرأ أكتر') + '</button>' : '') +
        '</div></div>' : '') +

      '<div class="section"><h2>خيارات</h2><div class="set-group">' +
      (inList ? '<div class="set-row"><div><div class="label">حالته في قائمتك</div><div class="hint">' +
        U.esc(UI.listLabel(it.listStatus)) + '</div></div><button type="button" data-status>تغيير</button></div>' : '') +
      (inList && (it.kind === 'anime' || it.kind === 'series') ? '<div class="set-row"><div><div class="label">الحلقات والمواسم</div><div class="hint">ظبط الأرقام لو مش مظبوطة</div></div><button type="button" data-edit>تعديل</button></div>' : '') +
      (inList && Progress.isReading(it.kind) ? '<div class="set-row"><div><div class="label">عدد الفصول</div><div class="hint">' +
        (it.totalChapters != null ? it.totalChapters + ' فصل' : 'مش معروف') + '</div></div><button type="button" data-edit>تعديل</button></div>' : '') +
      (it.siteUrl ? '<div class="set-row"><div class="label">' + U.esc(sourceLabel(it)) + '</div><a href="' + U.esc(it.siteUrl) + '" target="_blank" rel="noopener">افتح</a></div>' : '') +
      (inList ? '<div class="set-row"><div class="label" style="color:var(--danger)">حذف من قائمتي</div><button type="button" style="color:var(--danger)" data-del>حذف</button></div>' : '') +
      '</div></div></div>' +
      actionBar(it);

    wire(root);
  }

  function wire(root) {
    const it = cur.item;
    const back = root.querySelector('[data-back]');
    if (back) back.addEventListener('click', function () { history.length > 1 ? history.back() : UI.go('#/list'); });

    const descBtn = root.querySelector('[data-desc]');
    if (descBtn) descBtn.addEventListener('click', function () {
      descOpen = !descOpen;
      const d = root.querySelector('#desc');
      d.classList.toggle('clamped', !descOpen);
      descBtn.textContent = descOpen ? 'أقل' : 'اقرأ أكتر';
    });

    root.querySelectorAll('[data-add]').forEach(function (b) {
      b.addEventListener('click', async function () { await addToList(b.dataset.add, root); });
    });

    root.querySelectorAll('[data-rate]').forEach(function (b) {
      b.addEventListener('click', async function () {
        const v = Number(b.dataset.rate);
        it.rating = (Number(it.rating) === v) ? 0 : v;
        it.updatedAt = Date.now();
        await DB.put('items', it);
        root.querySelectorAll('[data-rate]').forEach(function (x) {
          x.classList.toggle('on', Number(x.dataset.rate) === Number(it.rating));
        });
        const val = root.querySelector('#rate-val');
        if (val) val.textContent = it.rating ? it.rating + ' من 10' : 'لسه ما قيّمتش';
        UI.toast(it.rating ? 'سجلت تقييمك: ' + it.rating + ' من 10' : 'شلت التقييم', 'good');
      });
    });

    const plus = root.querySelector('[data-plus]');
    if (plus) plus.addEventListener('click', function () { onPlus(root); });
    const minus = root.querySelector('[data-minus]');
    if (minus) minus.addEventListener('click', function () { onMinus(root); });

    root.querySelectorAll('[data-finish]').forEach(function (b) {
      b.addEventListener('click', function () { finishSeasonSheet(root, Number(b.dataset.finish)); });
    });

    const jump = root.querySelector('[data-jump]');
    if (jump) jump.addEventListener('click', function () { jumpSheet(root); });

    const st = root.querySelector('[data-status]');
    if (st) st.addEventListener('click', function () { statusSheet(root); });
    const ed = root.querySelector('[data-edit]');
    if (ed) ed.addEventListener('click', function () { editSheet(root); });
    const del = root.querySelector('[data-del]');
    if (del) del.addEventListener('click', function () { deleteFlow(root); });
  }

  function repaint(root) {
    const y = window.scrollY;
    paint(root);
    window.scrollTo(0, y);
    /* the action bar may have just appeared or disappeared — keep the toast clear of it */
    if (UI.placeToast) UI.placeToast();
  }

  async function addToList(status, root) {
    const base = cur.item;
    const now = Date.now();
    const fresh = Object.assign({}, base, {
      progress: Progress.isReading(base.kind) ? { chapter: 0 } : (base.kind === 'movie' ? {} : { season: 1, episode: 0 }),
      rating: 0,
      listStatus: status || 'watching',
      addedAt: now,
      updatedAt: now,
      releasedKnown: Checker.latestReleased(base)
    });
    await DB.put('items', fresh);
    cur.item = fresh; cur.inList = true;
    UI.toast(status === 'planned' ? 'اتضاف في «مخطط له»' : 'اتضاف لقائمتك', 'good');
    repaint(root);
  }

  function onPlus(root) {
    const it = cur.item;
    const r = Progress.evaluate(it);
    if (!r.ok) {
      const dateLine = r.at
        ? '<span class="big-date">' + (r.dateOnly ? U.fmtDayMonth(r.at) : U.fmtDateTime(r.at)) + '</span>'
        : '';
      UI.sheet({
        title: 'استنى شوية',
        body: '<p>' + U.esc(r.message) + '</p>' + dateLine +
          '<p style="color:var(--muted);font-size:13px;margin-top:12px">مفيش حاجة اتغيرت في تقدمك. إنت لسه عند ' +
          U.esc(Progress.progressText(it)) + '.</p>',
        actions: [{ label: 'تمام', primary: true }]
      });
      return;
    }
    const wasSeason = Number(it.progress && it.progress.season || 1);
    it.progress = r.progress;
    it.updatedAt = Date.now();
    if (r.completed) {
      it.listStatus = 'completed';
      if (it.kind === 'movie') it.progress = it.progress || {};
    } else if (it.listStatus === 'planned') {
      it.listStatus = 'watching';
    }
    DB.put('items', it);
    repaint(root);
    if (r.completed) UI.toast(it.kind === 'movie' ? 'اتفرجت عليه، اتحفظ' : 'خلصت العمل كله 🎉', 'good');
    else if (r.crossedSeason) UI.toast('دخلت الموسم ' + (wasSeason + 1), 'good');
  }

  function onMinus(root) {
    const it = cur.item;
    const r = Progress.retreat(it);
    if (!r.ok) { UI.toast('إنت في أول حاجة، مفيش رجوع.', 'bad'); return; }
    it.progress = r.progress;
    if (it.listStatus === 'completed') it.listStatus = 'watching';
    it.updatedAt = Date.now();
    DB.put('items', it);
    repaint(root);
  }

  /* "خلصت الموسم": as far as what has released, never past it */
  function finishSeasonSheet(root, n) {
    const it = cur.item;
    const r = Progress.finishSeason(it, n);
    if (!r.ok) {
      const msg = r.reason === 'already-ahead'
        ? 'إنت أصلاً متقدم عن الموسم ده.'
        : (r.reason === 'not-released' ? 'الموسم ده لسه ما نزلش منه ولا حلقة.' : 'مفيش بيانات للموسم ده.');
      UI.toast(msg, 'bad');
      return;
    }
    const body = '<p>هعلّم <b>الموسم ' + n + '</b> لحد آخر حلقة نزلت: <b>الحلقة ' + r.progress.episode + '</b>' +
      (r.total ? ' من ' + r.total : '') + '.</p>' +
      (r.airing
        ? '<p style="color:var(--warn)">الموسم ده لسه بيتنزل، فمش هعدّي الحلقات اللي ما نزلتش — هعلّم اللي نزل بس (' + r.released + ' حلقة).</p>'
        : '') +
      (r.completed ? '<p>ده آخر موسم في العمل، فالعمل كله هيتعلّم «خلصته».</p>' : '') +
      '<p style="color:var(--muted);font-size:13px">تقدمك الحالي هيتغير، مش هيتزود. تقدر ترجّع بالزرار «−» بعدها.</p>';
    UI.confirm({
      title: 'تأكيد: الموسم ' + n + ' خلص؟',
      body: body,
      okLabel: 'أيوه، علّمه',
      cancelLabel: 'إلغاء',
      danger: true
    }).then(async function (yes) {
      if (!yes) return;
      it.progress = r.progress;
      if (r.completed) it.listStatus = 'completed';
      it.updatedAt = Date.now();
      await DB.put('items', it);
      repaint(root);
      UI.toast(r.airing
        ? 'اتعلم اللي نزل من الموسم ' + n + ' (' + r.released + ' حلقة)'
        : 'الموسم ' + n + ' اتعلم كامل', 'good');
    });
  }

  function jumpSheet(root) {
    const it = cur.item;
    if (Progress.isReading(it.kind)) {
      UI.sheet({
        title: 'إنت واقف فين؟',
        body: '<p class="small">اكتب رقم الفصل اللي وقفت عنده، وأنا أحسب الباقي.</p>' +
          '<input class="field" id="j-chap" type="number" inputmode="numeric" min="0" value="' +
          Number(it.progress && it.progress.chapter || 0) + '">',
        actions: [
          { label: 'إلغاء' },
          {
            label: 'حفظ', primary: true, onClick: async function () {
              const v = Number(document.getElementById('j-chap').value);
              if (!isFinite(v) || v < 0) { UI.toast('رقم غير صالح.', 'bad'); return false; }
              it.progress = { chapter: Math.floor(v) };
              if (it.listStatus === 'planned') it.listStatus = 'watching';
              it.updatedAt = Date.now();
              await DB.put('items', it);
              repaint(root);
              UI.toast('اتحفظ: الفصل ' + it.progress.chapter, 'good');
            }
          }
        ]
      });
      return;
    }
    const s = Number(it.progress && it.progress.season || 1);
    const e = Number(it.progress && it.progress.episode || 0);
    const maxS = Progress.seasonCount(it);
    UI.sheet({
      title: 'إنت واقف فين؟',
      body: '<p class="small">حدد الموسم والحلقة اللي وقفت عندهم.</p>' +
        '<div style="display:flex;gap:10px">' +
        '<label style="flex:1"><span class="small">الموسم</span>' +
        '<input class="field" id="j-season" type="number" inputmode="numeric" min="1" max="' + maxS + '" value="' + s + '"></label>' +
        '<label style="flex:1"><span class="small">الحلقة</span>' +
        '<input class="field" id="j-ep" type="number" inputmode="numeric" min="0" value="' + e + '"></label>' +
        '</div>',
      actions: [
        { label: 'إلغاء' },
        {
          label: 'حفظ', primary: true, onClick: async function () {
            const ns = Number(document.getElementById('j-season').value);
            const ne = Number(document.getElementById('j-ep').value);
            if (!isFinite(ns) || !isFinite(ne) || ns < 1 || ne < 0) { UI.toast('أرقام غير صالحة.', 'bad'); return false; }
            it.progress = { season: Math.min(Math.floor(ns), maxS), episode: Math.floor(ne) };
            if (it.listStatus === 'planned') it.listStatus = 'watching';
            it.updatedAt = Date.now();
            await DB.put('items', it);
            repaint(root);
            UI.toast('اتحفظ: الموسم ' + it.progress.season + ' • الحلقة ' + it.progress.episode, 'good');
          }
        }
      ]
    });
  }

  function statusSheet(root) {
    const it = cur.item;
    const opts = [['watching', 'بشاهد'], ['completed', 'خلصته'], ['planned', 'مخطط له']];
    UI.sheet({
      title: 'حالته في قائمتك',
      body: '<div style="display:flex;flex-direction:column;gap:8px">' + opts.map(function (o) {
        return '<button class="btn' + (it.listStatus === o[0] ? ' btn-primary' : '') + '" type="button" data-pick="' + o[0] + '">' + o[1] + '</button>';
      }).join('') + '</div>',
      actions: [{ label: 'إلغاء' }]
    });
    document.querySelectorAll('#sheet-body [data-pick]').forEach(function (b) {
      b.addEventListener('click', async function () {
        it.listStatus = b.dataset.pick;
        it.updatedAt = Date.now();
        await DB.put('items', it);
        UI.closeSheet();
        repaint(root);
      });
    });
  }

  function editSheet(root) {
    const it = cur.item;
    if (Progress.isReading(it.kind)) {
      UI.sheet({
        title: 'عدد الفصول',
        body: '<p class="small">اكتب عدد الفصول الكلي لو تعرفه. سيبه فاضي لو مش معروف.</p>' +
          '<input class="field" id="chap" type="number" inputmode="numeric" min="0" value="' + (it.totalChapters == null ? '' : it.totalChapters) + '">',
        actions: [
          { label: 'إلغاء' },
          {
            label: 'حفظ', primary: true, onClick: async function () {
              const v = document.getElementById('chap').value.trim();
              it.totalChapters = v === '' ? null : Number(v);
              it.chaptersReleased = it.totalChapters;
              it.manualChapters = true;
              it.updatedAt = Date.now();
              await DB.put('items', it);
              repaint(root);
            }
          }
        ]
      });
      return;
    }

    const list = (it.seasons && it.seasons.length) ? it.seasons : [{ n: 1, episodes: it.totalEpisodes }];
    UI.sheet({
      title: 'الحلقات والمواسم',
      body: '<p class="small">عدد الحلقات في كل موسم. سيبه فاضي لو مش معروف.</p>' +
        list.map(function (s, i) {
          return '<div class="set-row" style="border-radius:12px;margin-bottom:8px;border:1px solid var(--line)">' +
            '<span class="label">الموسم ' + (i + 1) + '</span>' +
            '<input class="field" style="width:96px;text-align:center" type="number" inputmode="numeric" min="0" data-se="' + i + '" value="' +
            (s.episodes == null ? '' : s.episodes) + '"></div>';
        }).join(''),
      actions: [
        {
          label: 'رجّع التلقائي', onClick: async function () {
            it.manualSeasons = false;
            try {
              const fresh = await Checker.refreshItem(it);
              fresh.updatedAt = it.updatedAt;
              await DB.put('items', fresh);
              cur.item = fresh;
              UI.toast('رجعت لبيانات المصدر.', 'good');
              repaint(root);
            } catch (e) { UI.toast('مش قادر أوصل للمصدر دلوقتي.', 'bad'); }
          }
        },
        {
          label: 'حفظ', primary: true, onClick: async function () {
            const inputs = document.querySelectorAll('#sheet-body [data-se]');
            const next = [];
            for (let i = 0; i < inputs.length; i++) {
              const v = inputs[i].value.trim();
              const old = list[i] || {};
              next.push(Object.assign({}, old, {
                n: i + 1,
                episodes: v === '' ? null : Number(v),
                released: v === '' ? null : Number(v),
                airingEpisode: null,
                airingAt: null
              }));
            }
            it.seasons = next;
            it.totalSeasons = next.length;
            it.manualSeasons = true;
            it.updatedAt = Date.now();
            await DB.put('items', it);
            UI.toast('اتحفظ.', 'good');
            repaint(root);
          }
        }
      ]
    });
  }

  function deleteFlow(root) {
    const it = cur.item;
    UI.confirm({
      title: 'تحذف «' + it.title + '»؟',
      body: '<p>هيتشال من قائمتك هو وتقدمك فيه. لو غلطت، تقدر ترجّع من النسخة الاحتياطية في الإعدادات.</p>',
      okLabel: 'حذف', danger: true
    }).then(async function (yes) {
      if (!yes) return;
      await Backup.snapshot('before-delete');
      await DB.del('items', it.id);
      try { await Gist.markDeleted(it.id); } catch (e) {}
      UI.toast('اتحذف من قائمتك.', 'bad');
      UI.go('#/list');
    });
  }

  g.Views = g.Views || {};
  g.Views.item = { render: render };
})(self);
