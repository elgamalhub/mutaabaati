/* Screen: my list — with sorting and a type filter that are remembered */
(function (g) {
  'use strict';
  const U = g.U, UI = g.UI;

  let tab = 'watching';
  let sortKey = 'updated';
  let filterKind = 'all';
  let prefsLoaded = false;

  const TABS = [
    { k: 'watching', l: 'بشاهد' },
    { k: 'completed', l: 'خلصته' },
    { k: 'planned', l: 'مخطط له' }
  ];
  const SORTS = [
    { k: 'updated', l: 'آخر تحديث' },
    { k: 'rating', l: 'تقييمي' },
    { k: 'next', l: 'الجاي' },
    { k: 'title', l: 'الاسم' }
  ];
  const KINDS = [
    { k: 'all', l: 'كل الأنواع' }, { k: 'anime', l: 'أنمي' }, { k: 'manga', l: 'مانجا' },
    { k: 'manhwa', l: 'مانهوا' }, { k: 'series', l: 'مسلسلات' }, { k: 'movie', l: 'أفلام' }
  ];

  async function loadPrefs() {
    if (prefsLoaded) return;
    const s = await DB.settings();
    sortKey = s.listSort || 'updated';
    filterKind = s.listFilter || 'all';
    prefsLoaded = true;
  }

  function nextAt(it) {
    const now = Date.now();
    const s = (it.schedule || []).filter(function (x) { return x.at && x.at > now; })
      .sort(function (a, b) { return a.at - b.at; })[0];
    if (s) return s.at;
    const nr = Progress.nextRelease(it);
    return nr && nr.at > now ? nr.at : null;
  }

  function sortList(list) {
    const out = list.slice();
    if (sortKey === 'rating') {
      out.sort(function (a, b) { return (b.rating || 0) - (a.rating || 0) || (b.updatedAt || 0) - (a.updatedAt || 0); });
    } else if (sortKey === 'title') {
      out.sort(function (a, b) { return String(a.title).localeCompare(String(b.title), 'ar'); });
    } else if (sortKey === 'next') {
      out.sort(function (a, b) {
        const x = nextAt(a), y = nextAt(b);
        if (x && y) return x - y;
        if (x) return -1;
        if (y) return 1;
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });
    } else {
      out.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    }
    return out;
  }

  function labelOf(list, key) {
    for (let i = 0; i < list.length; i++) if (list[i].k === key) return list[i].l;
    return list[0].l;
  }

  function pickSheet(root, title, options, current, onPick) {
    UI.sheet({
      title: title,
      body: '<div style="display:flex;flex-direction:column;gap:8px">' + options.map(function (o) {
        return '<button class="btn' + (o.k === current ? ' btn-primary' : '') + '" type="button" data-pick="' + o.k + '">' + o.l + '</button>';
      }).join('') + '</div>',
      actions: [{ label: 'إلغاء' }]
    });
    document.querySelectorAll('#sheet-body [data-pick]').forEach(function (b) {
      b.addEventListener('click', function () {
        UI.closeSheet();
        onPick(b.dataset.pick);
      });
    });
  }

  async function render(root) {
    await loadPrefs();
    const items = await DB.all('items');
    const settings = await DB.settings();
    /* honest warning: the browser is allowed to drop this data, and nothing off-device holds a copy */
    const atRisk = items.length > 0 && !settings.gistToken && !settings.persistNoticeDismissed &&
      !(g.Persist ? await Persist.persisted().catch(function () { return false; }) : true);
    const counts = { watching: 0, completed: 0, planned: 0 };
    items.forEach(function (i) {
      const k = i.listStatus || 'watching';
      counts[k] = (counts[k] || 0) + 1;
    });

    const byStatus = items.filter(function (i) { return (i.listStatus || 'watching') === tab; });
    const byKind = filterKind === 'all' ? byStatus : byStatus.filter(function (i) { return i.kind === filterKind; });
    const list = sortList(byKind);

    const chips = TABS.map(function (t) {
      return '<button type="button" class="chip' + (t.k === tab ? ' active' : '') + '" data-tab="' + t.k + '">' +
        t.l + ' <span style="opacity:.65">(' + (counts[t.k] || 0) + ')</span></button>';
    }).join('');

    const toolbar = '<div class="toolbar">' +
      '<button class="tb" type="button" id="tb-sort"><span>ترتيب</span><b>' + labelOf(SORTS, sortKey) + ' ▾</b></button>' +
      '<button class="tb" type="button" id="tb-kind"><span>النوع</span><b>' + labelOf(KINDS, filterKind) + ' ▾</b></button>' +
      '</div>';

    let body;
    if (!items.length) {
      /* a wiped browser lands here with no list and no token: say how the backup comes back */
      const recover = settings.gistToken ? '' :
        '<div class="card" style="margin-top:12px;line-height:1.85">' +
        '<div class="small">لو كنت فعّلت النسخة على GitHub قبل كده والمتصفح مسح بياناتك: افتح الإعدادات والصق التوكن تاني. ' +
        'التطبيق هيلاقي النسخة اللي على حسابك لوحده ويرجّعها — مش هيعمل نسخة جديدة.</div>' +
        '<div style="margin-top:10px"><button class="btn" type="button" data-nav="#/settings">الإعدادات</button></div></div>';
      body = UI.empty('🍿', 'قائمتك فاضية. ابحث عن أي أنمي أو مانجا أو مسلسل وضيفه.',
        '<button class="btn btn-primary" type="button" data-nav="#/search">ابدأ بحث</button>') + recover;
    } else if (!list.length) {
      body = UI.empty('🗂️', filterKind === 'all' ? 'مفيش عناوين في القسم ده.' : 'مفيش عناوين من النوع ده في القسم ده.',
        '<button class="btn" type="button" data-nav="#/search">ضيف عنوان</button>');
    } else {
      body = '<div class="grid">' + list.map(function (i) { return UI.cardHTML(i); }).join('') + '</div>';
    }

    const riskCard = atRisk
      ? '<div class="card" id="risk-card" style="margin-bottom:10px;border-color:rgba(255,209,102,.35)">' +
        '<div class="small" style="line-height:1.85">متصفحك مش بيضمن يحفظ قائمتك لو قعدت فترة من غير ما تفتح التطبيق. ' +
        'فعّل <b>المزامنة على GitHub</b> من الإعدادات (دقيقة واحدة) عشان يبقى عندك نسخة برة التليفون.</div>' +
        '<div style="display:flex;gap:8px;margin-top:10px">' +
        '<button class="btn btn-primary" style="flex:1" type="button" data-nav="#/settings">افتح الإعدادات</button>' +
        '<button class="btn" type="button" id="risk-x">تمام</button></div></div>'
      : '';

    root.innerHTML =
      '<div class="view-head"><h1>قائمتي</h1><span class="sub">' +
      (items.length ? U.plural(list.length, 'title') : '') + '</span></div>' +
      riskCard + '<div class="chips">' + chips + '</div>' + toolbar + body;

    const riskX = root.querySelector('#risk-x');
    if (riskX) riskX.addEventListener('click', async function () {
      await DB.saveSettings({ persistNoticeDismissed: true });
      render(root);
    });
    root.querySelectorAll('[data-tab]').forEach(function (b) {
      b.addEventListener('click', function () { tab = b.dataset.tab; render(root); });
    });
    root.querySelectorAll('[data-nav]').forEach(function (b) {
      b.addEventListener('click', function () { UI.go(b.dataset.nav); });
    });
    root.querySelectorAll('[data-open]').forEach(function (b) {
      b.addEventListener('click', function () { UI.go('#/item/' + b.dataset.open); });
    });

    const sBtn = root.querySelector('#tb-sort');
    if (sBtn) sBtn.addEventListener('click', function () {
      pickSheet(root, 'ترتيب القائمة', SORTS, sortKey, async function (k) {
        sortKey = k;
        await DB.saveSettings({ listSort: k });
        render(root);
      });
    });
    const kBtn = root.querySelector('#tb-kind');
    if (kBtn) kBtn.addEventListener('click', function () {
      pickSheet(root, 'فلتر النوع', KINDS, filterKind, async function (k) {
        filterKind = k;
        await DB.saveSettings({ listFilter: k });
        render(root);
      });
    });
  }

  g.Views = g.Views || {};
  g.Views.list = { render: render, getTab: function () { return tab; } };
})(self);
