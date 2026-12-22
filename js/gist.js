/* GitHub Gist sync: a copy of the list that lives off the phone and follows him between devices.
   Nothing here runs unless he pastes his own token in settings. The token never leaves api.github.com. */
(function (g) {
  'use strict';

  const API = 'https://api.github.com';
  const FILE = 'mutaabaati.json';
  const TOMB_DAYS = 90;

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

  function payloadFor(items, tombstones, settings) {
    const s = settings || {};
    return {
      app: 'mutaabaati',
      schema: 2,
      exportedAt: new Date().toISOString(),
      count: (items || []).length,
      items: items || [],
      tombstones: tombstones || {},
      /* device settings worth carrying over — never the token */
      settings: {
        tmdbKey: s.tmdbKey || '',
        snapshotHours: s.snapshotHours == null ? 12 : s.snapshotHours,
        listSort: s.listSort || 'updated',
        listFilter: s.listFilter || 'all'
      }
    };
  }

  /* ---------- gist plumbing ---------- */
  async function ensureGist() {
    const c = await cfg();
    if (c.id) {
      try { await api('GET', '/gists/' + c.id); return c.id; }
      catch (e) { if (e.code !== 404) throw e; await DB.saveSettings({ gistId: '' }); }
    }
    const login = c.login || await whoami();
    const items = await DB.all('items');
    const s = await DB.settings();
    const created = await api('POST', '/gists', {
      description: 'متابعتي — نسخة تلقائية' + (login ? ' (' + login + ')' : ''),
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
    const c = await cfg();
    if (!c.id) return null;
    let gist;
    try { gist = await api('GET', '/gists/' + c.id); }
    catch (e) {
      if (e.code === 404) { await DB.saveSettings({ gistId: '' }); return null; }
      throw e;
    }
    const files = (gist && gist.files) || {};
    const f = files[FILE] || files[Object.keys(files)[0]];
    if (!f) return null;
    let text = f.content;
    if (f.truncated && f.raw_url) {
      try { const r = await fetch(f.raw_url); if (r.ok) text = await r.text(); } catch (e) {}
    }
    try {
      const p = JSON.parse(text);
      if (!p || !Array.isArray(p.items)) return null;
      return p;
    } catch (e) { return null; }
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

      /* take the device settings from the gist only when this device has none */
      const patch = { gistTomb: tomb, gistLastAt: Date.now(), gistLastError: '' };
      const rs = (remote && remote.settings) || {};
      if (rs.tmdbKey && !s0.tmdbKey) patch.tmdbKey = rs.tmdbKey;
      if (s0.listSort == null && rs.listSort) patch.listSort = rs.listSort;
      if (s0.listFilter == null && rs.listFilter) patch.listFilter = rs.listFilter;
      await DB.saveSettings(patch);

      const now = await DB.settings();
      await pushRaw(merged.items, tomb, now);
      return { total: merged.items.length, removed: removed, pulled: !!remote, at: Date.now() };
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
    url: url, whoami: whoami, ensureGist: ensureGist,
    mergeItems: mergeItems, mergeTomb: mergeTomb, payloadFor: payloadFor, pruneTomb: pruneTomb
  };
})(self);
