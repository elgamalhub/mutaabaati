/* Service worker: offline shell + background release check */
const VERSION = 'mutaabaati-v6';
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './css/app.css',
  './js/db.js', './js/util.js', './js/anilist.js', './js/tmdb.js', './js/tvmaze.js', './js/progress.js',
  './js/check.js', './js/backup.js', './js/persist.js', './js/gist.js', './js/news.js', './js/ui.js',
  './js/views-list.js', './js/views-search.js', './js/views-notifications.js', './js/views-upcoming.js',
  './js/views-news.js', './js/views-item.js', './js/views-settings.js', './js/app.js',
  './icons/icon-192.png', './icons/icon-512.png'
];

importScripts('js/db.js', 'js/anilist.js', 'js/tmdb.js', 'js/tvmaze.js', 'js/progress.js', 'js/check.js');

/* GitHub Pages caches assets for 10 minutes; bypass that so a new version never bakes in old files */
function fresh(u) {
  return fetch(new Request(u, { cache: 'reload', credentials: 'same-origin' }));
}

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(VERSION).then(function (c) {
      return Promise.all(SHELL.map(function (u) {
        return fresh(u).then(function (res) {
          if (res && res.ok) return c.put(u, res);
        }).catch(function () { /* one missing file must not break install */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== VERSION; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

const IMG_HOSTS = ['s4.anilist.co', 'img.anilist.co', 'image.tmdb.org', 'static.tvmaze.com', 'media.kitsu.app'];

self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  /* app shell: network first (so updates land), cache as the offline fallback */
  if (url.origin === self.location.origin) {
    if (req.mode === 'navigate') {
      e.respondWith(
        fresh(req.url).then(function (res) {
          const copy = res.clone();
          caches.open(VERSION).then(function (c) { c.put('./index.html', copy); });
          return res;
        }).catch(function () { return caches.match('./index.html'); })
      );
      return;
    }
    /* network first (so a deploy lands on the next load), cache as the offline fallback */
    e.respondWith(
      fresh(req.url).then(function (res) {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return caches.match(req); })
    );
    return;
  }

  /* posters: cache first, refresh in background */
  if (IMG_HOSTS.indexOf(url.host) >= 0) {
    e.respondWith(
      caches.open(VERSION).then(function (c) {
        return c.match(req).then(function (hit) {
          const net = fetch(req).then(function (res) {
            if (res && res.ok) c.put(req, res.clone());
            return res;
          }).catch(function () { return hit; });
          return hit || net;
        });
      })
    );
  }
});

/* ---------- background release check ---------- */
async function backgroundCheck() {
  try {
    const r = await self.Checker.runCheck({ includeTmdb: false });
    const list = r.notifications || [];
    for (let i = 0; i < list.length && i < 5; i++) {
      const n = list[i];
      await self.registration.showNotification(n.title, {
        body: n.label,
        tag: n.itemId + ':' + (n.episode || n.chapter),
        icon: 'icons/icon-192.png',
        badge: 'icons/icon-192.png',
        data: { itemId: n.itemId }
      });
    }
    return r;
  } catch (e) { return null; }
}

self.addEventListener('periodicsync', function (e) {
  if (e.tag === 'check-releases') e.waitUntil(backgroundCheck());
});

self.addEventListener('sync', function (e) {
  if (e.tag === 'check-releases') e.waitUntil(backgroundCheck());
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  const id = (e.notification.data && e.notification.data.itemId) || '';
  const target = './#/item/' + id;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if ('focus' in c) {
          if ('navigate' in c && id) c.navigate(target);
          return c.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    })
  );
});

self.addEventListener('message', function (e) {
  if (e.data === 'skipWaiting') self.skipWaiting();
});
