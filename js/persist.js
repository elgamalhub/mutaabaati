/* Persistent storage: ask the browser to keep our data, and tell the truth about what it granted. */
(function (g) {
  'use strict';

  function supported() {
    return !!(navigator.storage && navigator.storage.persist);
  }

  async function persisted() {
    try {
      if (navigator.storage && navigator.storage.persisted) return await navigator.storage.persisted();
    } catch (e) {}
    return false;
  }

  async function ask() {
    if (!supported()) return { ok: false, reason: 'unsupported' };
    try {
      const ok = await navigator.storage.persist();
      return { ok: !!ok, reason: ok ? 'granted' : 'refused' };
    } catch (e) {
      return { ok: false, reason: 'error' };
    }
  }

  /* installed to the home screen? on iOS that is what stops Safari wiping the data */
  function standalone() {
    try {
      if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
      if (window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches) return true;
    } catch (e) {}
    return navigator.standalone === true;
  }

  function ios() {
    const ua = navigator.userAgent || '';
    if (/iPad|iPhone|iPod/.test(ua)) return true;
    return /Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1;
  }

  async function info() {
    const out = {
      supported: supported(),
      persisted: false,
      standalone: standalone(),
      ios: ios(),
      usage: 0,
      quota: 0
    };
    out.persisted = await persisted();
    try {
      const est = await navigator.storage.estimate();
      out.usage = est.usage || 0;
      out.quota = est.quota || 0;
    } catch (e) {}
    return out;
  }

  /* silent attempt on boot: Chrome grants it to engaged sites, Safari only to installed apps */
  async function boot() {
    try {
      if (!(await persisted())) await ask();
    } catch (e) {}
    return info();
  }

  g.Persist = { supported: supported, persisted: persisted, ask: ask, standalone: standalone, ios: ios, info: info, boot: boot };
})(self);
