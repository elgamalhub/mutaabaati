/* Backup: JSON export/import + automatic local snapshots. No server, no paid plan. */
(function (g) {
  'use strict';

  const MAX_SNAPSHOTS = 8;

  async function buildPayload() {
    const items = await DB.all('items');
    const settings = await DB.settings();
    /* the file leaves the device, so the GitHub token and the gist ID never go in it */
    const clean = Object.assign({}, settings);
    delete clean.gistToken;
    delete clean.gistLogin;
    delete clean.gistId;
    return {
      app: 'mutaabaati',
      schema: 1,
      exportedAt: new Date().toISOString(),
      count: items.length,
      items: items,
      settings: clean
    };
  }

  function fileName() {
    const d = new Date();
    const p = function (n) { return String(n).padStart(2, '0'); };
    return 'mutaabaati-backup-' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
      '-' + p(d.getHours()) + p(d.getMinutes()) + '.json';
  }

  async function download() {
    const payload = await buildPayload();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    await DB.saveSettings({ lastExportAt: Date.now() });
    return payload.count;
  }

  async function snapshot(reason) {
    const payload = await buildPayload();
    const rec = { createdAt: Date.now(), reason: reason || 'auto', count: payload.count, payload: payload };
    await DB.put('snapshots', rec);
    const all = await DB.all('snapshots');
    all.sort(function (a, b) { return b.createdAt - a.createdAt; });
    const extra = all.slice(MAX_SNAPSHOTS);
    for (let i = 0; i < extra.length; i++) await DB.del('snapshots', extra[i].id);
    await DB.saveSettings({ lastSnapshotAt: rec.createdAt });
    return rec;
  }

  async function maybeAutoSnapshot() {
    const s = await DB.settings();
    const hours = s.snapshotHours == null ? 12 : Number(s.snapshotHours);
    if (!hours) return null;
    const last = Number(s.lastSnapshotAt || 0);
    if (Date.now() - last < hours * 3600e3) return null;
    const items = await DB.count('items');
    if (!items) return null;
    return snapshot('auto');
  }

  function validate(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('الملف مش ملف نسخة احتياطية.');
    if (payload.app !== 'mutaabaati') throw new Error('الملف ده مش من التطبيق ده.');
    if (!Array.isArray(payload.items)) throw new Error('الملف ناقص قائمة العناوين.');
    return payload;
  }

  /* mode: 'merge' (default) or 'replace' */
  async function importPayload(payload, mode) {
    payload = validate(payload);
    await snapshot('before-import');
    const incoming = payload.items.filter(function (i) { return i && i.id; });
    let added = 0, updated = 0;

    if (mode === 'replace') {
      await DB.clear('items');
      for (let i = 0; i < incoming.length; i++) { await DB.put('items', incoming[i]); added++; }
    } else {
      for (let i = 0; i < incoming.length; i++) {
        const it = incoming[i];
        const cur = await DB.get('items', it.id);
        if (!cur) { await DB.put('items', it); added++; }
        else {
          const newer = Number(it.updatedAt || 0) >= Number(cur.updatedAt || 0);
          await DB.put('items', newer ? it : Object.assign({}, cur));
          updated++;
        }
      }
    }
    /* never import key material or credentials out of a payload: keys belong to the device that
       typed them. A gist is only unlisted, so an old backup may well still carry one. */
    return { added: added, updated: updated, total: incoming.length };
  }

  async function importFile(file, mode) {
    const text = await file.text();
    let payload;
    try { payload = JSON.parse(text); } catch (e) { throw new Error('الملف مش JSON صالح.'); }
    return importPayload(payload, mode);
  }

  async function listSnapshots() {
    const all = await DB.all('snapshots');
    all.sort(function (a, b) { return b.createdAt - a.createdAt; });
    return all.map(function (s) {
      return { id: s.id, createdAt: s.createdAt, reason: s.reason, count: s.count };
    });
  }

  async function restore(id) {
    const rec = await DB.get('snapshots', id);
    if (!rec) throw new Error('النسخة مش موجودة.');
    return importPayload(rec.payload, 'replace');
  }

  g.Backup = {
    buildPayload: buildPayload, download: download, snapshot: snapshot,
    maybeAutoSnapshot: maybeAutoSnapshot, importPayload: importPayload,
    importFile: importFile, listSnapshots: listSnapshots, restore: restore
  };
})(self);
