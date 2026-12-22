/* Screen: search */
(function (g) {
  'use strict';
  const U = g.U, UI = g.UI;

  const state = { q: '', filter: 'all', results: [], loading: false, error: null, seq: 0, hasKey: true };
  const FILTERS = [
    { k: 'all', l: 'الكل' }, { k: 'anime', l: 'أنمي' }, { k: 'manga', l: 'مانجا' },
    { k: 'manhwa', l: 'مانهوا' }, { k: 'series', l: 'مسلسلات' }, { k: 'movie', l: 'أفلام' }
  ];

  async function needsKey() {
    if (state.filter === 'movie') return !(await TMDB.hasKey());
    return false;
  }

  function resultsHTML() {
    const keyBlocked = state.filter === 'movie' && !state.hasKey;
    if (keyBlocked) return '';
    if (state.loading) return UI.skeletonGrid(6);
    if (state.error) {
      return '<div class="notice"><h3>حصلت مشكلة</h3><p>' + U.esc(state.error) + '</p></div>';
    }
    if (!state.q.trim()) {
      return UI.empty('🔍', 'اكتب اسم الأنمي أو المانجا أو المسلسل. العربي والإنجليزي والروماجي كلهم بيشتغلوا.');
    }
    if (!state.results.length) return UI.empty('🤷', 'مفيش نتائج لـ «' + U.esc(state.q) + '». جرّب اسم تاني أو بالإنجليزي.');
    return '<div class="grid">' + state.results.map(function (r) {
      return UI.cardHTML(r, {
        subtitle: (r.year ? r.year + ' • ' : '') + UI.typeLabel(r.kind) + (r.score ? ' • ' + r.score : ''),
        noBar: true
      });
    }).join('') + '</div>';
  }

  async function doSearch(root) {
    const q = state.q.trim();
    if (q.length < 2) { state.results = []; state.error = null; state.loading = false; paint(root); return; }
    const my = ++state.seq;
    state.loading = true; state.error = null;
    paint(root);
    try {
      let out = [];
      if (state.filter === 'movie') {
        if (!(await TMDB.hasKey())) { state.loading = false; paint(root); return; }
        out = await TMDB.search('movie', q);
      } else if (state.filter === 'series') {
        out = await TVMAZE.search(q);
      } else if (state.filter === 'all') {
        const jobs = [AL.search('all', q, 1), TVMAZE.search(q).catch(function () { return []; })];
        if (await TMDB.hasKey()) jobs.push(TMDB.search('movie', q).catch(function () { return []; }));
        const parts = await Promise.all(jobs);
        /* take turns between the sources so a series is never buried under a wall of anime */
        const lists = parts.map(function (p) { return (p || []).slice(); });
        out = [];
        let moved = true;
        while (moved) {
          moved = false;
          for (let i = 0; i < lists.length; i++) {
            if (lists[i].length) { out.push(lists[i].shift()); moved = true; }
          }
        }
      } else {
        out = await AL.search(state.filter, q, 1);
      }
      if (my !== state.seq) return;
      state.results = out;
      state.loading = false;
    } catch (e) {
      if (my !== state.seq) return;
      state.loading = false;
      state.results = [];
      state.error = e.message === 'NO_KEY' ? 'المسلسلات والأفلام بتحتاج مفتاح TMDB من الإعدادات.' : (e.message || 'فشل البحث.');
    }
    paint(root);
  }

  const debounced = U.debounce(function (root) { doSearch(root); }, 420);

  async function paint(root) {
    const box = root.querySelector('#search-results');
    if (!box) return render(root);
    box.innerHTML = resultsHTML();
    wireResults(root);
  }

  function wireResults(root) {
    root.querySelectorAll('[data-open]').forEach(function (b) {
      b.addEventListener('click', function () { UI.go('#/item/' + b.dataset.open); });
    });
  }

  async function render(root) {
    const keyMissing = await needsKey();
    state.hasKey = !keyMissing;
    const chips = FILTERS.map(function (f) {
      return '<button type="button" class="chip' + (f.k === state.filter ? ' active' : '') + '" data-filter="' + f.k + '">' + f.l + '</button>';
    }).join('');

    let keyNotice = '';
    if (keyMissing) {
      keyNotice = '<div class="notice"><h3>الأفلام بس هي اللي بتحتاج مفتاح TMDB</h3>' +
        '<p>الأنمي والمانجا والمانهوا شغالين من غير أي مفتاح (AniList)، والمسلسلات كمان شغالة من غير مفتاح (TVmaze). الأفلام هي اللي بتيجي من TMDB ومحتاجة مفتاح مجاني بتجيبه في دقيقة وتحطه في الإعدادات مرة واحدة.</p>' +
        '<button class="btn btn-primary" type="button" data-nav="#/settings">افتح الإعدادات</button></div>';
    }

    root.innerHTML =
      '<div class="view-head"><h1>بحث</h1></div>' +
      '<div class="searchbox">' +
      '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M10 4a6 6 0 1 1 0 12 6 6 0 0 1 0-12zm0-2a8 8 0 1 0 4.9 14.3l4.4 4.4 1.4-1.4-4.4-4.4A8 8 0 0 0 10 2z" fill="currentColor"/></svg>' +
      '<input id="q" type="search" inputmode="search" autocomplete="off" enterkeyhint="search" placeholder="اكتب اسم العمل…" value="' + U.esc(state.q) + '">' +
      (state.q ? '<button class="clear" type="button" id="q-clear" aria-label="مسح">✕</button>' : '') +
      '</div>' +
      '<div class="chips">' + chips + '</div>' +
      keyNotice +
      '<div id="search-results">' + resultsHTML() + '</div>';

    const input = root.querySelector('#q');
    input.addEventListener('input', function () {
      state.q = input.value;
      const clr = root.querySelector('#q-clear');
      if (!clr && state.q) {
        const b = document.createElement('button');
        b.className = 'clear'; b.id = 'q-clear'; b.type = 'button'; b.textContent = '✕';
        b.addEventListener('click', function () { state.q = ''; state.results = []; render(root); });
        root.querySelector('.searchbox').appendChild(b);
      } else if (clr && !state.q) clr.remove();
      debounced(root);
    });
    const clr = root.querySelector('#q-clear');
    if (clr) clr.addEventListener('click', function () { state.q = ''; state.results = []; render(root); });

    root.querySelectorAll('[data-filter]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.filter = b.dataset.filter;
        state.results = [];
        render(root);
        if (state.q.trim().length >= 2) doSearch(root);
      });
    });
    root.querySelectorAll('[data-nav]').forEach(function (b) {
      b.addEventListener('click', function () { UI.go(b.dataset.nav); });
    });
    wireResults(root);
    const activeChip = root.querySelector('.chips .chip.active');
    if (activeChip && activeChip.scrollIntoView) {
      try { activeChip.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch (e) {}
    }

    if (state.q.trim().length >= 2 && !state.results.length && !state.loading && !state.error) {
      doSearch(root);
    }
    if (state.q) {
      try { input.focus({ preventScroll: true }); input.setSelectionRange(input.value.length, input.value.length); } catch (e) {}
    }
  }

  g.Views = g.Views || {};
  g.Views.search = { render: render };
})(self);
