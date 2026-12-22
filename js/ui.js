/* Shared UI pieces: toast, bottom sheet, cards, labels. */
(function (g) {
  'use strict';
  const U = g.U;

  let toastTimer = null;

  /* on a details screen the action bar owns the bottom strip — the toast sits above it */
  function placeToast() {
    const el = document.getElementById('toast');
    if (!el) return;
    const bar = document.querySelector('.actionbar');
    el.style.bottom = bar
      ? 'calc(var(--tabbar-h) + var(--safe-b) + ' + Math.ceil(bar.getBoundingClientRect().height) + 'px + 12px)'
      : '';
  }

  function toast(msg, tone) {
    const el = document.getElementById('toast');
    placeToast();
    el.className = 'show' + (tone ? ' ' + tone : '');
    el.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = ''; }, tone === 'bad' ? 4200 : 2600);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    const el = document.getElementById('toast');
    if (el) el.className = '';
  }

  let sheetOnClose = null;
  function sheet(opts) {
    hideToast();
    const back = document.getElementById('sheet-backdrop');
    const box = document.getElementById('sheet');
    document.getElementById('sheet-title').innerHTML = opts.title || '';
    document.getElementById('sheet-body').innerHTML = opts.body || '';
    const actions = document.getElementById('sheet-actions');
    actions.innerHTML = '';
    (opts.actions || [{ label: 'تمام', primary: true }]).forEach(function (a, i) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn' + (a.primary ? ' btn-primary' : '') + (a.danger ? ' btn-danger' : '');
      b.textContent = a.label;
      b.dataset.actionIndex = String(i);
      b.addEventListener('click', function () {
        const keep = a.onClick ? a.onClick() : null;
        if (keep !== false) closeSheet();
      });
      actions.appendChild(b);
    });
    back.hidden = false;
    box.hidden = false;
    sheetOnClose = opts.onClose || null;
    back.onclick = closeSheet;
  }

  function closeSheet() {
    document.getElementById('sheet-backdrop').hidden = true;
    document.getElementById('sheet').hidden = true;
    if (sheetOnClose) { const f = sheetOnClose; sheetOnClose = null; f(); }
  }

  function confirmSheet(opts) {
    return new Promise(function (resolve) {
      let answered = false;
      sheet({
        title: opts.title,
        body: opts.body || '',
        onClose: function () { if (!answered) resolve(false); },
        actions: [
          { label: opts.cancelLabel || 'إلغاء', onClick: function () { answered = true; resolve(false); } },
          { label: opts.okLabel || 'أيوه', primary: !opts.danger, danger: !!opts.danger, onClick: function () { answered = true; resolve(true); } }
        ]
      });
    });
  }

  const TYPE_LABEL = {
    anime: 'أنمي', manga: 'مانجا', manhwa: 'مانهوا', manhua: 'مانهوا صيني',
    series: 'مسلسل', movie: 'فيلم'
  };
  const STATUS_LABEL = {
    airing: 'بيتنزل', finished: 'خلص', upcoming: 'لسه ما بدأش', cancelled: 'اتلغى'
  };
  const LIST_LABEL = { watching: 'بشاهد', completed: 'خلصته', planned: 'مخطط له' };

  function typeLabel(k) { return TYPE_LABEL[k] || 'عنوان'; }
  function statusLabel(s) { return STATUS_LABEL[s] || ''; }
  function listLabel(s) { return LIST_LABEL[s] || ''; }

  function poster(item, cls) {
    const src = item.cover || '';
    if (!src) return '<div class="poster ' + (cls || '') + '"><div class="ph"></div></div>';
    return '<div class="poster ' + (cls || '') + '"><img loading="lazy" src="' + U.esc(src) + '" alt=""></div>';
  }

  function cardHTML(item, opts) {
    opts = opts || {};
    const pct = Progress.percent(item);
    const sub = opts.subtitle != null ? opts.subtitle : Progress.progressText(item);
    const stateBadge = item.listStatus === 'completed'
      ? '<span class="badge-state">خلصته</span>'
      : (item.status === 'airing' ? '<span class="badge-state" style="background:rgba(255,196,107,.92);color:#2a1c02">بيتنزل</span>' : '');
    return '<button class="pcard" type="button" data-open="' + U.esc(item.id) + '">' +
      poster(item) +
      '<span class="badge-type">' + U.esc(typeLabel(item.kind)) + '</span>' + stateBadge +
      '<span class="body">' +
      '<span class="t">' + U.esc(item.title) + '</span>' +
      (sub ? '<span class="meta">' + U.esc(sub) + '</span>' : '') +
      (opts.noBar ? '' : '<span class="bar"><i style="width:' + pct + '%"></i></span>') +
      '</span></button>';
  }

  function skeletonGrid(n) {
    let s = '';
    for (let i = 0; i < (n || 6); i++) s += '<div class="skel"></div>';
    return '<div class="grid">' + s + '</div>';
  }

  function empty(emoji, text, actionHTML) {
    return '<div class="empty"><div class="em">' + emoji + '</div><p>' + text + '</p>' + (actionHTML || '') + '</div>';
  }

  function setBadge(n) {
    const b = document.getElementById('nav-badge');
    if (!b) return;
    if (n > 0) { b.textContent = n > 9 ? '9+' : String(n); b.hidden = false; }
    else b.hidden = true;
  }

  function go(hash) { location.hash = hash; }

  g.UI = {
    toast: toast, hideToast: hideToast, placeToast: placeToast, sheet: sheet, closeSheet: closeSheet, confirm: confirmSheet,
    cardHTML: cardHTML, poster: poster, skeletonGrid: skeletonGrid, empty: empty,
    typeLabel: typeLabel, statusLabel: statusLabel, listLabel: listLabel,
    setBadge: setBadge, go: go
  };
})(self);
