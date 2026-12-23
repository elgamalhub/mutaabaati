/* GitHub Gist sync: a copy of the list that lives off the phone and follows him between devices.
   Nothing here runs unless he pastes his own token in settings. The token never leaves api.github.com.

   Two rules this file has to keep:
   1. The list must come back after the browser wipes everything, the stored gist ID included. So the
      ID is only a shortcut: when it is gone we find the backup again by its file name and its
      description, and we never make a second gist while one already exists.
   2. A gist is unlisted, not private: anyone holding the exact link can read it. So no key material
      ever goes into the payload, and none is ever imported back out of one. Keys stay on the device. */
(function (g) {
  'use strict';

  const API = 'https://api.github.com';
  const FILE = 'mutaabaati.json';
  const MARK = 'mutaabaati';
  const DESC = 'متابعتي';
  const TOMB_DAYS = 90;

  /* device settings worth carrying between devices — an allowlist, so a secret added to the
     settings store later can never slip into the gist by accident */
  const SHARED_SETTINGS = ['snapshotHours', 'listSort', 'listFilter'];
  const SECRET_RE = /(key|token|secret|pass|auth|cookie)/i;

  let busy = false;
  let quiet = false;
  let timer = null;

  /* ---------- config ---------- */
  async function cfg() {
    const s = await DB.settings();
    return {
      token: s.gistToken || '',
      id: s.gistId || '',
      login: s.gistLogin || '',
      auto: s.gistAuto !== false,
      lastAt: Number(s.gistLastAt || 0),
      lastError: s.gistLastError || ''
    };
  }

  function configured() {
    return cfg().then(function (c) { return !!c.token; });
  }

  async function api(method, path, body) {
    const c = await cfg();
    if (!c.token) throw new Error('محتاج توكن GitHub الأول (من الإعدادات).');
    let res;
    try {
      res = await fetch(API + path, {
        method: method,
        headers: {
          'Authorization': 'Bearer ' + c.token,
          'Accept': 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28'
        },
        body: body ? JSON.stringify(body) : undefined
      });
    } catch (e) {
      throw new Error('مفيش اتصال بالنت. المزامنة هتحصل لما يرجع.');
    }
    if (res.status === 401) throw new Error('التوكن مش مقبول. اتأكد إنه صح ولسه شغال.');
    if (res.status === 403) throw new Error('GitHub رافض الطلب دلوقتي. غالبًا التوكن ناقصه صلاحية gist، أو وصلت لحد الطلبات في الساعة.');
    if (res.status === 404) { const err = new Error('مش لاقي الـ Gist على حسابك.'); err.code = 404; throw err; }
    if (!res.ok) {
      let msg = '';
      try { const j = await res.json(); msg = j.message || ''; } catch (e) {}
      throw new Error('GitHub رجّع خطأ ' + res.status + (msg ? ': ' + msg : ''));
    }
    return res.json();
  }

  async function whoami() {
    const u = await api('GET', '/user');
    return (u && u.login) || '';
  }

  /* ---------- merge (pure, no network, no DB) ---------- */
  function mergeTomb(a, b) {
    const out = Object.assign({}, a || {});
    const src = b || {};
    Object.keys(src).forEach(function (k) {
      out[k] = Math.max(Number(out[k] || 0), Number(src[k] || 0));
    });
    return out;
  }

  /* newest edit per title wins; a delete wins over anything edited before it */
  function mergeItems(local, remote, tombstones) {
    const tomb = tombstones || {};
    const byId = {};
    (local || []).forEach(function (it) { if (it && it.id) byId[it.id] = it; });
    (remote || []).forEach(function (it) {
      if (!it || !it.id) return;
      const cur = byId[it.id];
      if (!cur || Number(it.updatedAt || 0) > Number(cur.updatedAt || 0)) byId[it.id] = it;
    });
    const items = [];
    let dropped = 0;
    Object.keys(byId).forEach(function (id) {
      const it = byId[id];
      const t = Number(tomb[id] || 0);
      if (t && t >= Number(it.updatedAt || 0)) { dropped++; return; }
      items.push(it);
    });
    return { items: items, tombstones: tomb, dropped: dropped };
  }

  function pruneTomb(tomb) {
    const cut = Date.now() - TOMB_DAYS * 864e5;
    const out = {};
    Object.keys(tomb || {}).forEach(function (k) { if (Number(tomb[k] || 0) >= cut) out[k] = tomb[k]; });
    return out;
  }

  /* device settings only, and never anything key-shaped */
  function safeSettings(s) {
    const src = s || {};
    const out = {};
    SHARED_SETTINGS.forEach(function (k) {
      if (src[k] != null && !SECRET_RE.test(k)) out[k] = src[k];
    });
    if (out.snapshotHours == null) out.snapshotHours = 12;
    return out;
  }

  function payloadFor(items, tombstones, settings) {
    return {
      app: MARK,
      schema: 3,
      exportedAt: new Date().toISOString(),
      count: (items || []).length,
      items: items || [],
      tombstones: tombstones || {},
      /* no token, no API key: the gist is unlisted, so anyone with the link can read it */
      settings: safeSettings(settings)
    };
  }

  /* ---------- finding the backup again ---------- */
  function hasBackupFile(gist) {
    const files = (gist && gist.files) || {};
    return Object.prototype.hasOwnProperty.call(files, FILE);
  }

  function isMarked(gist) {
    const d = String((gist && gist.description) || '').toLowerCase();
    return d.indexOf(DESC) >= 0 || d.indexOf(MARK) >= 0;
  }

  /* our own gists first (description matches), then the most recently updated one */
  function candidates(list) {
    return (list || []).filter(hasBackupFile).sort(function (a, b) {
      const ma = isMarked(a) ? 1 : 0;
      const mb = isMarked(b) ? 1 : 0;
      if (ma !== mb) return mb - ma;
      return new Date(b.updated_at || 0) - new Date(a.updated_at || 0);
    });
  }

  function fileOf(gist) {
    const files = (gist && gist.files) || {};
    return files[FILE] || files[Object.keys(files)[0]] || null;
  }

  /* read a gist's payload; null when it is not a backup this app understands */
  async function readGist(gist) {
    const f = fileOf(gist);
    if (!f) return null;
    let text = f.content;
    if ((!text || f.truncated) && f.raw_url) {
      try { const r = await fetch(f.raw_url); if (r.ok) text = await r.text(); } catch (e) {}
    }
    if (!text) return null;
    let p;
    try { p = JSON.parse(text); } catch (e) { return null; }
    if (!p || !Array.isArray(p.items)) return null;
    if (p.app && p.app !== MARK) return null;
    return p;
  }

  /* the whole point of the recovery path: after the browser wipes everything there is no stored ID,
     so ask the account for its gists and match ours by file name and description */
  async function findGist() {
    const pool = [];
    for (let page = 1; page <= 5; page++) {
      const batch = await api('GET', '/gists?per_page=100&page=' + page);
      if (!Array.isArray(batch) || !batch.length) break;
      batch.forEach(function (gz) { if (hasBackupFile(gz)) pool.push(gz); });
      if (batch.length < 100) break;
    }
    const ranked = candidates(pool);
    for (let i = 0; i < ranked.length; i++) {
      try {
        const full = await api('GET', '/gists/' + ranked[i].id);
        if (await readGist(full)) return ranked[i].id;
      } catch (e) { if (e.code !== 404) throw e; }
    }
    return '';
  }

  /* the stored ID when it still works, otherwise rediscover it, otherwise '' (nothing to reuse) */
  async function resolveId() {
    const c = await cfg();
    if (c.id) {
      try { await api('GET', '/gists/' + c.id); return c.id; }
      catch (e) {
        if (e.code !== 404) throw e;
        await DB.saveSettings({ gistId: '' });
      }
    }
    if (!c.token) return '';
    const id = await findGist();
    if (id) await DB.saveSettings({ gistId: id });
    return id;
  }

  /* ---------- gist plumbing ---------- */
  async function ensureGist() {
    const known = await resolveId();
    if (known) return known;
    const c = await cfg();
    const login = c.login || await whoami();
    const items = await DB.all('items');
    const s = await DB.settings();
    const created = await api('POST', '/gists', {
      description: DESC + ' — نسخة تلقائية' + (login ? ' (' + login + ')' : ''),
      public: false,
      files: (function () {
        const f = {};
        f[FILE] = { content: JSON.stringify(payloadFor(items, s.gistTomb || {}, s), null, 1) };
        return f;
      })()
    });
    await DB.saveSettings({ gistId: created.id, gistLogin: login, gistLastAt: Date.now() });
    return created.id;
  }

  async function pullRaw() {
    const id = await resolveId();
    if (!id) return null;
    let gist;
    try { gist = await api('GET', '/gists/' + id); }
    catch (e) {
      if (e.code === 404) { await DB.saveSettings({ gistId: '' }); return null; }
      throw e;
    }
    return readGist(gist);
  }

  async function pushRaw(items, tomb, settings) {
    const id = await ensureGist();
    const f = {};
    f[FILE] = { content: JSON.stringify(payloadFor(items, tomb, settings), null, 1) };
    await api('PATCH', '/gists/' + id, { files: f });
    return id;
  }

  /* ---------- public operations ---------- */
  async function connect(token) {
    token = String(token || '').trim();
    if (!token) throw new Error('الصق التوكن الأول.');
    await DB.saveSettings({ gistToken: token, gistLogin: '', gistLastError: '' });
    try {
      const login = await whoami();
      await DB.saveSettings({ gistLogin: login });
      /* a wiped device has no ID — look for the backup that is already there before anything else */
      try {
        const id = await findGist();
        if (id) await DB.saveSettings({ gistId: id });
      } catch (e) { /* best effort; sync runs the same lookup again */ }
      return login;
    } catch (e) {
      await DB.saveSettings({ gistToken: '', gistLogin: '' });
      throw e;
    }
  }

  async function disconnect() {
    await DB.saveSettings({ gistToken: '', gistLogin: '', gistAuto: false, gistLastError: '' });
    return true;
  }

  async function sync() {
    if (busy) return { busy: true };
    busy = true;
    quiet = true;
    try {
      const c = await cfg();
      if (!c.token) throw new Error('محتاج توكن GitHub الأول (من الإعدادات).');
      const s0 = await DB.settings();
      const local = await DB.all('items');
      const remote = await pullRaw();
      const tomb = pruneTomb(mergeTomb(s0.gistTomb, remote && remote.tombstones));
      const merged = mergeItems(local, remote ? remote.items : [], tomb);

      const keep = {};
      for (let i = 0; i < merged.items.length; i++) {
        keep[merged.items[i].id] = 1;
        await DB.put('items', merged.items[i]);
      }
      let removed = 0;
      for (let i = 0; i < local.length; i++) {
        if (!keep[local[i].id]) { await DB.del('items', local[i].id); removed++; }
      }

      /* take the device settings from the gist only when this device has none, and only the
         harmless ones: a key is never imported from a gist, it stays where it was typed */
      const patch = { gistTomb: tomb, gistLastAt: Date.now(), gistLastError: '' };
      const rs = (remote && remote.settings) || {};
      if (s0.listSort == null && rs.listSort) patch.listSort = rs.listSort;
      if (s0.listFilter == null && rs.listFilter) patch.listFilter = rs.listFilter;
      await DB.saveSettings(patch);

      const now = await DB.settings();
      const gistId = await pushRaw(merged.items, tomb, now);
      return { total: merged.items.length, removed: removed, pulled: !!remote, at: Date.now(), gistId: gistId };
    } catch (e) {
      try { await DB.saveSettings({ gistLastError: e.message || String(e) }); } catch (e2) {}
      throw e;
    } finally {
      quiet = false;
      busy = false;
    }
  }

  async function markDeleted(id) {
    const s = await DB.settings();
    const tomb = Object.assign({}, s.gistTomb || {});
    tomb[id] = Date.now();
    await DB.saveSettings({ gistTomb: tomb });
    noteChange();
  }

  /* called after any local change; debounced, and silent when sync itself is writing */
  function noteChange() {
    if (quiet || busy) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () {
      timer = null;
      autoSync();
    }, 6000);
  }

  async function autoSync() {
    try {
      const c = await cfg();
      if (!c.token || !c.auto) return null;
      return await sync();
    } catch (e) { return null; }
  }

  function url() {
    return cfg().then(function (c) { return c.id ? 'https://gist.github.com/' + c.id : ''; });
  }

  g.Gist = {
    cfg: cfg, configured: configured, connect: connect, disconnect: disconnect,
    sync: sync, markDeleted: markDeleted, noteChange: noteChange, autoSync: autoSync,
    url: url, whoami: whoami, ensureGist: ensureGist, findGist: findGist, resolveId: resolveId,
    readGist: readGist, candidates: candidates, safeSettings: safeSettings,
    mergeItems: mergeItems, mergeTomb: mergeTomb, payloadFor: payloadFor, pruneTomb: pruneTomb
  };
})(self);
