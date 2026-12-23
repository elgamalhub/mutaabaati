/* Bootstrap: router, service worker, background checks, notification plumbing. */
(function (g) {
  'use strict';
  const U = g.U, UI = g.UI;
  const VERSION = '1.3.1';
  const CHECK_GAP = 20 * 60e3;

  function parseHash() {
    const h = String(location.hash || '').replace(/^#\/?/, '');
    const parts = h.split('/').filter(Boolean);
    return { name: parts[0] || 'list', arg: parts[1] ? decodeURIComponent(parts[1]) : null };
  }

  const view = function () { return document.getElementById('view'); };

  async function router() {
    const r = parseHash();
    const root = view();
    const tabMap = { list: 'list', upcoming: 'upcoming', news: 'news', search: 'search', notifications: 'notifications', settings: 'settings', item: 'list' };
    document.querySelectorAll('.tab').forEach(function (a) {
      a.classList.toggle('active', a.dataset.tab === tabMap[r.name]);
    });
    window.scrollTo(0, 0);
    try {
      if (r.name === 'item' && r.arg) await g.Views.item.render(root, r.arg);
      else if (r.name === 'upcoming') await g.Views.upcoming.render(root);
      else if (r.name === 'news') await g.Views.news.render(root);
      else if (r.name === 'search') await g.Views.search.render(root);
      else if (r.name === 'notifications') await g.Views.notifications.render(root);
      else if (r.name === 'settings') await g.Views.settings.render(root);
      else await g.Views.list.render(root);
    } catch (e) {
      root.innerHTML = '<div class="notice"><h3>حصلت مشكلة</h3><p>' + U.esc(e.message || String(e)) + '</p></div>';
    }
    /* the toast is positioned against the current screen's action bar — re-place it after every route change */
    UI.placeToast();
    updateBadge();
  }

  async function updateBadge() {
    try { UI.setBadge(await Checker.unreadCount()); } catch (e) {}
  }

  /* ---------- notifications ---------- */
  async function askNotifications() {
    if (!('Notification' in window)) return 'unsupported';
    let p = Notification.permission;
    if (p === 'default') p = await Notification.requestPermission();
    if (p === 'granted') {
      await DB.saveSettings({ notificationsAsked: true });
      try { await enablePeriodicSync(); } catch (e) {}
    }
    return p;
  }

  async function enablePeriodicSync() {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg || !('periodicSync' in reg)) return false;
      const status = await navigator.permissions.query({ name: 'periodic-background-sync' }).catch(function () { return { state: 'granted' }; });
      if (status.state !== 'granted') return false;
      await reg.periodicSync.register('check-releases', { minInterval: 12 * 3600e3 });
      return true;
    } catch (e) { return false; }
  }

  function showBrowserNotifications(list) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (!list || !list.length) return;
    list.slice(0, 3).forEach(function (n) {
      try {
        const opts = {
          body: n.label,
          tag: n.itemId + ':' + (n.episode || n.chapter),
          icon: 'icons/icon-192.png',
          badge: 'icons/icon-192.png',
          data: { itemId: n.itemId }
        };
        if (n.cover) opts.image = n.cover;
        const note = new Notification(n.title, opts);
        note.onclick = function () { window.focus(); location.hash = '#/item/' + n.itemId; note.close(); };
      } catch (e) {}
    });
  }

  function afterCheck(r) {
    updateBadge();
    if (r && r.notifications && r.notifications.length) showBrowserNotifications(r.notifications);
    if (r && r.errors && r.errors.length) console.warn('[check]', r.errors);
  }

  /* ---------- checks ---------- */
  async function checkNow(force) {
    const s = await DB.settings();
    if (!force && s.lastCheckAt && Date.now() - Number(s.lastCheckAt) < CHECK_GAP) return null;
    const btn = document.getElementById('btn-refresh');
    if (btn) btn.classList.add('spin');
    let r = null;
    try { r = await Checker.runCheck({ includeTmdb: true }); } catch (e) { console.warn(e); }
    if (btn) btn.classList.remove('spin');
    if (r) afterCheck(r);
    return r;
  }

  async function manualRefresh() {
    const r = await checkNow(true);
    UI.toast(r ? (r.created ? 'فيه ' + r.created + ' جديد' : 'كله محدّث، مفيش جديد.') : 'اتحدّث.', 'good');
    router();
  }

  /* ---------- boot ---------- */
  async function boot() {
    try { await DB.open(); } catch (e) {
      view().innerHTML = '<div class="notice"><h3>مش قادر أفتح التخزين</h3><p>المتصفح مسمحش للتطبيق يستخدم IndexedDB. جرّب تفتحه من رابط https أو localhost، مش من ملف على الجهاز.</p></div>';
      return;
    }

    const s = await DB.settings();
    if (!s.installedAt) await DB.saveSettings({ installedAt: Date.now(), version: VERSION });

    /* keep the data alive: ask for persistent storage, and let every list change reach the gist */
    Persist.boot().catch(function () {});
    DB.onItemsChanged = function () { Gist.noteChange(); };

    /* if the browser wiped the list and a gist is set up, pull it back before the first paint.
       A full wipe takes the stored gist ID with it, so sync() looks the backup up again by name. */
    try {
      const count = await DB.count('items');
      if (count === 0 && s.gistToken && s.gistAuto !== false) {
        await Gist.sync().catch(function () {});
      }
    } catch (e) {}

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(function (e) { console.warn('SW', e); });
    }

    window.addEventListener('hashchange', router);
    document.getElementById('btn-refresh').addEventListener('click', manualRefresh);
    if (!location.hash) location.hash = '#/list';

    await router();

    /* gist sync, after the first paint */
    setTimeout(function () { Gist.autoSync(); }, 2500);

    /* backups + release check, after the first paint */
    setTimeout(async function () {
      try { await Backup.maybeAutoSnapshot(); } catch (e) {}
      const r = await checkNow(false);
      if (r && r.created) {
        updateBadge();
        UI.toast('فيه ' + r.created + ' جديد في إشعاراتك', 'good');
        const cur = parseHash().name;
        if (cur === 'notifications' || cur === 'list') router();
      }
    }, 900);

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        updateBadge();
        checkNow(false);
        Gist.autoSync();
      }
    });

    /* pull-to-refresh: swipe down at the top */
    let startY = null;
    document.addEventListener('touchstart', function (e) {
      if (window.scrollY <= 0 && e.touches.length === 1) startY = e.touches[0].clientY;
      else startY = null;
    }, { passive: true });
    document.addEventListener('touchend', function (e) {
      if (startY != null && e.changedTouches.length === 1) {
        const dy = e.changedTouches[0].clientY - startY;
        if (dy > 110) manualRefresh();
      }
      startY = null;
    }, { passive: true });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') UI.closeSheet();
    });
  }

  g.App = {
    boot: boot, router: router, askNotifications: askNotifications,
    enablePeriodicSync: enablePeriodicSync, afterCheck: afterCheck, version: VERSION
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(self);
