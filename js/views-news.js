/* Screen: الجديد — news and announcements about the titles in the list */
(function (g) {
  'use strict';
  const U = g.U, UI = g.UI;

  let refreshing = false;

  function dayLabel(at) {
    if (!at) return 'من غير تاريخ';
    const d = new Date(at);
    const days = Math.floor((Date.now() - at) / 864e5);
    if (days <= 0) return 'النهارده';
    if (days === 1) return 'امبارح';
    if (days < 7) return 'قبل ' + days + ' أيام';
    return U.fmtDayMonth(at) + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
  }

  function newsCard(n) {
    return '<a class="news-card" href="' + U.esc(n.url) + '" target="_blank" rel="noopener">' +
      '<div class="news-meta"><span class="news-src">' + U.esc(n.itemTitle) + '</span>' +
      '<span>' + U.esc(dayLabel(n.at)) + '</span></div>' +
      '<div class="news-title">' + U.esc(n.title) + '</div>' +
      (n.excerpt ? '<div class="news-ex">' + U.esc(n.excerpt) + '</div>' : '') +
      '</a>';
  }

  function annCard(a) {
    return '<a class="news-card ann" href="' + U.esc(a.url) + '" target="_blank" rel="noopener">' +
      '<div class="news-meta"><span class="news-src">' + U.esc(a.itemTitle) + '</span>' +
      '<span class="badge-soft">' + U.esc(a.label) + '</span></div>' +
      '<div class="news-title">' + U.esc(a.title) + '</div></a>';
  }

  async function render(root) {
    const items = await DB.all('items');
    const s = await DB.settings();
    const cached = await News.cachedAll(items);
    const news = News.feed(items, cached);
    const anns = News.announcements(items);
    const withMal = items.filter(function (i) { return i.idMal; }).length;

    const head = '<div class="view-head"><h1>الجديد</h1><span class="sub">' +
      (s.newsAt ? 'آخر تحديث ' + U.relTime(s.newsAt) : 'لسه ما اتحدّثش') + '</span></div>';

    const bar = '<div class="toolbar">' +
      '<button class="tb" type="button" id="news-refresh"><span>تحديث</span><b>' +
      (refreshing ? 'بيجيب…' : 'هات الجديد') + '</b></button>' +
      '</div>';

    let body = '';
    if (!items.length) {
      body = UI.empty('📰', 'قائمتك فاضية لسه. ضيف أي حاجة بتتفرج عليها أو بتقراها، وهنا هتلاقي أخبارها.',
        '<button class="btn btn-primary" type="button" data-nav="#/search">ابدأ بحث</button>');
    } else {
      if (anns.length) {
        body += '<div class="section"><h2>إعلانات</h2>' + anns.map(annCard).join('') + '</div>';
      }
      if (news.length) {
        body += '<div class="section"><h2>أخبار</h2>' + news.map(newsCard).join('') + '</div>';
      }
      if (!anns.length && !news.length) {
        body += UI.empty('📰',
          s.newsError === 'rate'
            ? 'مصدر الأخبار طلب نستنى شوية قبل ما نطلب تاني. جرّب تحديث بعد دقيقة.'
            : 'مفيش أخبار جديدة عن عناوينك دلوقتي. لو المصدر مش بيرد، التطبيق بيقولك بدل ما يفضل يحاول.',
          '<button class="btn" type="button" id="news-refresh-2">جرّب تحديث</button>');
      }
      body += '<p class="small" style="margin-top:14px;line-height:1.9;color:var(--muted)">' +
        'الأخبار من Jikan (بيانات MyAnimeList) — مجاني وبلا مفتاح. الإعلانات من AniList. ' +
        'بيتم سؤال عدد محدود من العناوين في كل تحديث، والنتايج بتتخزن فبتفضل موجودة أوفلاين.' +
        (withMal < items.length ? '<br>عناوين مالهاش صفحة على MyAnimeList (' + (items.length - withMal) + ') مفيش لها أخبار من المصدر ده.' : '') +
        '</p>';
    }

    root.innerHTML = head + bar + body;

    const btn = root.querySelector('#news-refresh');
    const btn2 = root.querySelector('#news-refresh-2');
    const run = async function () {
      if (refreshing) return;
      refreshing = true;
      if (btn) btn.querySelector('b').textContent = 'بيجيب…';
      try {
        const r = await News.refresh(items, { force: true });
        if (r && r.rateLimited) UI.toast('المصدر طلب نستنى شوية. جرّب تاني بعد دقيقة.', 'bad');
        else if (r && r.skipped === 'busy') UI.toast('في تحديث شغال بالفعل.');
        else if (r && r.fetched) UI.toast('اتجاب جديد لـ ' + r.fetched + ' عنوان.', 'good');
        else UI.toast('مفيش جديد دلوقتي.');
      } catch (e) {
        UI.toast('التحديث فشل: ' + (e.message || ''), 'bad');
      }
      refreshing = false;
      render(root);
    };
    if (btn) btn.addEventListener('click', run);
    if (btn2) btn2.addEventListener('click', run);
    root.querySelectorAll('[data-nav]').forEach(function (b) {
      b.addEventListener('click', function () { UI.go(b.dataset.nav); });
    });

    /* first visit: pull in the background, then repaint if anything landed */
    if (!s.newsAt && !refreshing) {
      News.refresh(items).then(function (r) {
        if (r && r.fetched) render(root);
      }).catch(function () {});
    }
  }

  g.Views = g.Views || {};
  g.Views.news = { render: render };
})(self);
