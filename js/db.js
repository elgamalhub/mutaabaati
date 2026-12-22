/* IndexedDB layer — shared by the app and the service worker. */
(function (global) {
  'use strict';
  const NAME = 'mutaabaati';
  const VER = 1;
  let _db = null;

  function open() {
    if (_db) return Promise.resolve(_db);
    return new Promise(function (resolve, reject) {
      let r;
      try { r = indexedDB.open(NAME, VER); } catch (e) { return reject(e); }
      r.onupgradeneeded = function () {
        const db = r.result;
        if (!db.objectStoreNames.contains('items')) {
          const s = db.createObjectStore('items', { keyPath: 'id' });
          s.createIndex('listStatus', 'listStatus');
          s.createIndex('updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'k' });
        if (!db.objectStoreNames.contains('cache')) db.createObjectStore('cache', { keyPath: 'k' });
        if (!db.objectStoreNames.contains('snapshots')) {
          const s = db.createObjectStore('snapshots', { keyPath: 'id', autoIncrement: true });
          s.createIndex('createdAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains('notifications')) {
          const s = db.createObjectStore('notifications', { keyPath: 'id', autoIncrement: true });
          s.createIndex('ts', 'ts');
          s.createIndex('itemId', 'itemId');
        }
      };
      r.onsuccess = function () { _db = r.result; resolve(_db); };
      r.onerror = function () { reject(r.error); };
      r.onblocked = function () { reject(new Error('blocked')); };
    });
  }

  function store(name, mode) {
    return open().then(function (db) { return db.transaction(name, mode).objectStore(name); });
  }
  function wrap(request) {
    return new Promise(function (resolve, reject) {
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error); };
    });
  }

  /* anything that writes the list tells the app, so a gist sync can follow it */
  function touched(name) {
    if (name !== 'items') return;
    const fn = DB.onItemsChanged;
    if (typeof fn === 'function') { try { fn(); } catch (e) {} }
  }

  const DB = {
    open: open,
    onItemsChanged: null,
    all: function (name) { return store(name, 'readonly').then(function (s) { return wrap(s.getAll()); }); },
    get: function (name, key) { return store(name, 'readonly').then(function (s) { return wrap(s.get(key)); }); },
    put: function (name, val) { return store(name, 'readwrite').then(function (s) { return wrap(s.put(val)); }).then(function (r) { touched(name); return r; }); },
    del: function (name, key) { return store(name, 'readwrite').then(function (s) { return wrap(s.delete(key)); }).then(function (r) { touched(name); return r; }); },
    clear: function (name) { return store(name, 'readwrite').then(function (s) { return wrap(s.clear()); }).then(function (r) { touched(name); return r; }); },
    count: function (name) { return store(name, 'readonly').then(function (s) { return wrap(s.count()); }); },

    settings: function () {
      return DB.get('settings', 'app').then(function (row) { return (row && row.v) || {}; });
    },
    saveSettings: function (patch) {
      return DB.settings().then(function (cur) {
        const next = Object.assign({}, cur, patch);
        return DB.put('settings', { k: 'app', v: next }).then(function () { return next; });
      });
    },

    /* API response cache: {k, v, at} */
    cacheGet: function (key, ttlMs) {
      return DB.get('cache', key).then(function (row) {
        if (!row) return null;
        if (ttlMs != null && Date.now() - row.at > ttlMs) return null;
        return row.v;
      });
    },
    cachePut: function (key, val) {
      return DB.put('cache', { k: key, v: val, at: Date.now() });
    },
    cachePrune: function (maxAgeMs) {
      const cut = Date.now() - (maxAgeMs || 7 * 864e5);
      return DB.all('cache').then(function (rows) {
        const dead = rows.filter(function (r) { return r.at < cut; });
        return Promise.all(dead.map(function (r) { return DB.del('cache', r.k); }));
      });
    }
  };

  global.DB = DB;
})(self);
