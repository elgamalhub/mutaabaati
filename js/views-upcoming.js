/* Screen: الجاي — what's coming, a month calendar, and stats */
(function (g) {
  'use strict';
  const U = g.U, UI = g.UI;

  let seg = 'next';
  let monthOffset = 0;
  let selKey = null;
  let calInit = false;

  const pad = function (n) { return (n < 10 ? '0' : '') + n; };
  function dayKey(ts) {
    const d = new Date(ts);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  /* the next thing coming for one title */
  function futureOf(item) {
    const now = Date.now();
    const sched = (item.schedule || []).filter(function (x) { return x.at && x.at > now; })
      .sort(function (a, b) { return a.at - b.at; });
    if (sched.length) return sched[0];
    const nr = Progress.nextRelease(item);
    if (nr && nr.at && nr.at > now) {
      return { season: nr.season, episode: nr.episode, at: nr.at, dateOnly: nr.dateOnly };
    }
    return null;
  }

  function upcoming(items) {
    const out = [];
    items.forEach(function (it) {
      const n = futureOf(it);
      if (n) out.push({ item: it, next: n });
    });
    out.sort(function (a, b) { return a.next.at - b.next.at; });
    return out;
  }

  function epLabel(n) {
    const s = n.season ? 'الموسم ' + n.season + ' • ' : '';
    return s + 'الحلقة ' + n.episode;
  }

  function rowHTML(entry) {
    const it = entry.item, n = entry.next;
    const time = n.dateOnly ? '' : ' • ' + U.fmtTime(n.at);
    return '<button class="note-item" type="button" data-open="' + U.esc(it.id) + '" style="width:100%;text-align:start">' +
      '<span class="thumb">' + (it.cover ? '<img loading="lazy" src="' + U.esc(it.cover) + '" alt="">' : '') + '</span>' +
      '<span class="txt"><b>' + U.esc(it.title) + '</b>' +
      '<p>' + U.esc(epLabel(n)) + U.esc(time) + '</p>' +
      '<span class="when">' + U.esc(U.relFuture(n.at)) + '</span></span></button>';
  }

  function nextHTML(items) {
    const list = upcoming(items);
    if (!items.length) {
      return UI.empty('📅', 'قائمتك فاضية لسه. ضيف أي حاجة بتتفرج عليها أو بتقراها، وهتلاقي هنا مواعيد اللي جاي.',
        '<button class="btn btn-primary" type="button" data-nav="#/search">ابدأ بحث</button>');
    }
    if (!list.length) {
      return UI.empty('✅', 'مفيش حاجة جاية الفترة الجاية. كل اللي في قائمتك خلص أو مفيش له موعد معلن.');
    }
    let html = '', lastDay = null;
    list.forEach(function (e) {
      const k = dayKey(e.next.at);
      if (k !== lastDay) {
        html += '<div class="day-head">' + U.esc(U.fmtDayMonth(e.next.at)) + '</div>';
        lastDay = k;
      }
      html += rowHTML(e);
    });
    return html;
  }

  /* ---------- calendar ---------- */
  function collect(items) {
    const map = {};
    items.forEach(function (it) {
      (it.schedule || []).forEach(function (x) {
        if (!x.at) return;
        const k = dayKey(x.at);
        (map[k] = map[k] || []).push({ item: it, season: x.season, episode: x.episode, at: x.at });
      });
    });
    Object.keys(map).forEach(function (k) { map[k].sort(function (a, b) { return a.at - b.at; }); });
    return map;
  }

  function monthLabel(y, m) {
    try {
      const s = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' }).format(new Date(y, m, 1));
      return s.replace(/[٠-٩]/g, function (x) { return String(x.charCodeAt(0) - 0x0660); });
    } catch (e) { return (m + 1) + '/' + y; }
  }

  const DOW = ['سبت', 'أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة'];

  function calendarHTML(items) {
    const rel = collect(items);
    if (!Object.keys(rel).length) {
      return UI.empty('🗓️', 'مفيش مواعيد نازلة معلنة للي في قائمتك. أول ما يبقى فيه موعد، هتلاقيه هنا في التقويم.');
    }
    const now = new Date();
    /* first visit: if this month has nothing, open on the month that does */
    if (!calInit) {
      calInit = true;
      const keys = Object.keys(rel).sort();
      const prefix = now.getFullYear() + '-' + pad(now.getMonth() + 1);
      if (keys.length && !keys.some(function (k) { return k.indexOf(prefix) === 0; })) {
        const d = new Date(keys[0] + 'T12:00:00');
        monthOffset = (d.getFullYear() - now.getFullYear()) * 12 + (d.getMonth() - now.getMonth());
      }
    }
    const base = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
    const y = base.getFullYear(), m = base.getMonth();
    const firstDow = (new Date(y, m, 1).getDay() + 1) % 7; /* Saturday = column 0 */
    const days = new Date(y, m + 1, 0).getDate();
    const todayKey = dayKey(now.getTime());

    let cells = '';
    for (let i = 0; i < firstDow; i++) cells += '<div class="cal-day out"></div>';
    for (let d = 1; d <= days; d++) {
      const k = y + '-' + pad(m + 1) + '-' + pad(d);
      const n = rel[k] ? rel[k].length : 0;
      const cls = 'cal-day' + (n ? ' has' : '') + (k === todayKey ? ' today' : '') + (k === selKey ? ' sel' : '');
      cells += '<button class="' + cls + '" type="button" data-day="' + k + '">' +
        '<span>' + d + '</span>' +
        (n ? '<span class="cnt">' + (n > 9 ? '9+' : n) + '</span>' : '') + '</button>';
    }

    /* default selection: today if it has something, else the first day with releases in this month */
    if (!selKey) {
      if (rel[todayKey]) selKey = todayKey;
      else {
        const first = Object.keys(rel).filter(function (k) { return k.indexOf(y + '-' + pad(m + 1)) === 0; }).sort()[0];
        selKey = first || todayKey;
      }
    }

    const dayList = rel[selKey] || [];
    const dayTitle = selKey === todayKey ? 'نازل النهارده' : 'نازل يوم ' + U.fmtDayMonth(new Date(selKey + 'T12:00:00').getTime());
    const headTitle = dayList.length ? dayTitle : (selKey === todayKey ? 'النهارده' : U.fmtDayMonth(new Date(selKey + 'T12:00:00').getTime()));
    const dayHTML = dayList.length
      ? dayList.map(function (x) {
          return '<button class="note-item" type="button" data-open="' + U.esc(x.item.id) + '" style="width:100%;text-align:start">' +
            '<span class="thumb">' + (x.item.cover ? '<img loading="lazy" src="' + U.esc(x.item.cover) + '" alt="">' : '') + '</span>' +
            '<span class="txt"><b>' + U.esc(x.item.title) + '</b><p>' + U.esc(epLabel(x)) + ' • ' + U.esc(U.fmtTime(x.at)) + '</p></span></button>';
        }).join('')
      : '<div class="small" style="text-align:center;padding:14px 0">مفيش حاجة نازلة اليوم ده.</div>';

    return '<div class="card" style="padding:12px">' +
      '<div class="cal-head">' +
      '<button class="cal-nav" type="button" data-mv="-1" aria-label="الشهر السابق">‹</button>' +
      '<span class="cal-title">' + U.esc(monthLabel(y, m)) + '</span>' +
      '<button class="cal-nav" type="button" data-mv="1" aria-label="الشهر الجاي">›</button>' +
      '</div>' +
      '<div class="cal-grid">' + DOW.map(function (d) { return '<div class="cal-dow">' + d + '</div>'; }).join('') + '</div>' +
      '<div class="cal-grid" style="margin-top:2px">' + cells + '</div>' +
      '</div>' +
      '<div class="section"><h2>' + U.esc(headTitle) + '</h2>' +
      dayHTML + '</div>';
  }

  /* ---------- stats ---------- */
  function statsHTML(items) {
    if (!items.length) {
      return UI.empty('📊', 'لسه مفيش أرقام. ضيف عناوين وعلّم تقدمك، وبعدها هنا هتلاقي حصيلتك.');
    }
    let eps = 0, chaps = 0, mins = 0, missingRuntime = 0;
    const byType = {};
    const rated = [];
    items.forEach(function (it) {
      const e = Progress.watchedEpisodes(it);
      eps += e;
      chaps += Progress.watchedChapters(it);
      mins += Progress.watchedMinutes(it);
      if (!it.runtime && e > 0) missingRuntime++;
      if (it.rating) rated.push(it);
      const t = byType[it.kind] || (byType[it.kind] = { total: 0, done: 0 });
      t.total++;
      if (it.listStatus === 'completed') t.done++;
    });
    const hours = Math.round(mins / 60);
    rated.sort(function (a, b) { return b.rating - a.rating; });

    const typeRows = Object.keys(byType).map(function (k) {
      const t = byType[k];
      return '<div class="season-row"><span class="s-name">' + U.esc(UI.typeLabel(k)) + '</span>' +
        '<span class="s-meta">' + U.plural(t.total, 'title') + (t.done ? ' • خلصت ' + t.done : '') + '</span></div>';
    }).join('');

    const topHTML = rated.length
      ? '<div class="top-rated">' + rated.slice(0, 8).map(function (it) {
          return '<button class="tr" type="button" data-open="' + U.esc(it.id) + '">' +
            '<span class="tr-poster">' + (it.cover ? '<img loading="lazy" src="' + U.esc(it.cover) + '" alt="">' : '') + '</span>' +
            '<span class="tr-name">' + U.esc(it.title) + '</span>' +
            '<span class="tr-rate">' + it.rating + ' من 10</span></button>';
        }).join('') + '</div>'
      : '<div class="small">لسه ما قيّمتش حاجة. افتح أي عنوان ودوس على رقم من ١ لـ ١٠.</div>';

    return '<div class="stats-3">' +
      '<div class="stat"><b>' + eps + '</b><span>حلقة</span></div>' +
      '<div class="stat"><b>' + chaps + '</b><span>فصل</span></div>' +
      '<div class="stat"><b>' + hours + '</b><span>ساعة تقديري</span></div>' +
      '</div>' +
      '<p class="small" style="margin:10px 2px 0">الساعات تقديرية: بتحسبها من مدة الحلقة اللي المصدر بيقولها × عدد الحلقات اللي شفتها' +
      (missingRuntime ? '، و' + missingRuntime + ' عنوان مالوش مدة مسجلة فمش داخل في الحساب' : '') +
      '. الفصول مش داخلة في حساب الساعات لأن مفيش مدة للفصل في المصادر.</p>' +
      '<div class="section"><h2>التوزيع</h2><div class="card" style="padding:10px">' + typeRows + '</div></div>' +
      '<div class="section"><h2>أعلى تقييماتك</h2>' + topHTML + '</div>';
  }

  /* ---------- render ---------- */
  async function render(root) {
    const items = await DB.all('items');
    const upCount = upcoming(items).length;

    const segBtn = function (k, l) {
      return '<button type="button" class="' + (seg === k ? 'on' : '') + '" data-seg="' + k + '">' + l + '</button>';
    };

    let body = '';
    if (seg === 'cal') body = calendarHTML(items);
    else if (seg === 'stats') body = statsHTML(items);
    else body = nextHTML(items);

    root.innerHTML =
      '<div class="view-head"><h1>الجاي</h1><span class="sub">' +
      (seg === 'next' ? (upCount ? upCount + ' موعد' : '') : '') + '</span></div>' +
      '<div class="seg">' + segBtn('next', 'الجاي') + segBtn('cal', 'التقويم') + segBtn('stats', 'إحصائيات') + '</div>' +
      '<div id="seg-body">' + body + '</div>';

    root.querySelectorAll('[data-seg]').forEach(function (b) {
      b.addEventListener('click', function () { seg = b.dataset.seg; render(root); });
    });
    root.querySelectorAll('[data-open]').forEach(function (b) {
      b.addEventListener('click', function () { UI.go('#/item/' + b.dataset.open); });
    });
    root.querySelectorAll('[data-nav]').forEach(function (b) {
      b.addEventListener('click', function () { UI.go(b.dataset.nav); });
    });
    root.querySelectorAll('[data-mv]').forEach(function (b) {
      b.addEventListener('click', function () { monthOffset += Number(b.dataset.mv); selKey = null; render(root); });
    });
    root.querySelectorAll('[data-day]').forEach(function (b) {
      b.addEventListener('click', function () { selKey = b.dataset.day; render(root); });
    });
  }

  g.Views = g.Views || {};
  g.Views.upcoming = { render: render };
})(self);
