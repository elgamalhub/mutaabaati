/* Small helpers: escaping, dates, Arabic plurals. */
(function (g) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function stripHtml(s) {
    return String(s == null ? '' : s)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]*>/g, '')
      .replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  const AR_DIGITS = /[٠-٩]/g;
  function toLatinDigits(s) {
    return String(s).replace(AR_DIGITS, function (d) { return String(d.charCodeAt(0) - 0x0660); });
  }

  function dtf(opts) {
    try {
      return new Intl.DateTimeFormat('ar-EG-u-nu-latn', opts);
    } catch (e) {
      return new Intl.DateTimeFormat('ar', opts);
    }
  }

  function fmtDateTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (isNaN(d)) return '';
    return toLatinDigits(dtf({ weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(d));
  }
  function fmtDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (isNaN(d)) return '';
    return toLatinDigits(dtf({ day: 'numeric', month: 'long', year: 'numeric' }).format(d));
  }
  function fmtDayMonth(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (isNaN(d)) return '';
    return toLatinDigits(dtf({ weekday: 'long', day: 'numeric', month: 'long' }).format(d));
  }
  function fmtTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (isNaN(d)) return '';
    return toLatinDigits(dtf({ hour: '2-digit', minute: '2-digit' }).format(d));
  }

  function relTime(ts) {
    if (!ts) return '';
    const diff = Date.now() - ts;
    const m = Math.round(diff / 60000);
    if (m < 1) return 'دلوقتي';
    if (m < 60) return 'من ' + m + ' دقيقة';
    const h = Math.round(m / 60);
    if (h < 24) return 'من ' + h + ' ساعة';
    const d = Math.round(h / 24);
    if (d < 30) return 'من ' + d + ' يوم';
    return fmtDate(ts);
  }

  function relFuture(ts) {
    if (!ts) return '';
    const diff = Number(ts) - Date.now();
    if (diff <= 0) return 'دلوقتي';
    const m = Math.round(diff / 60000);
    if (m < 60) return 'بعد ' + m + ' دقيقة';
    const h = Math.round(m / 60);
    if (h < 24) return 'بعد ' + h + ' ساعة';
    const d = Math.round(h / 24);
    if (d < 30) return 'بعد ' + d + ' يوم';
    return fmtDate(ts);
  }

  /* Arabic counted nouns: 1 حلقة، 2 حلقتين، 3-10 حلقات، 11+ حلقة */
  const FORMS = {
    episode: ['حلقة', 'حلقتين', 'حلقات', 'حلقة'],
    chapter: ['فصل', 'فصلين', 'فصول', 'فصل'],
    season: ['موسم', 'موسمين', 'مواسم', 'موسم'],
    title: ['عنوان', 'عنوانين', 'عناوين', 'عنوان']
  };
  function plural(n, kind) {
    const f = FORMS[kind] || FORMS.title;
    n = Number(n);
    if (!isFinite(n)) return f[0];
    if (n === 1) return '1 ' + f[0];
    if (n === 2) return f[1];
    if (n >= 3 && n <= 10) return n + ' ' + f[2];
    return n + ' ' + f[3];
  }
  function pluralShort(n, kind) { // without the number: "حلقة" / "حلقات"
    const f = FORMS[kind] || FORMS.title;
    n = Number(n);
    if (n === 1) return f[0];
    if (n === 2) return f[1];
    if (n >= 3 && n <= 10) return f[2];
    return f[3];
  }

  function hasArabic(s) { return /[\u0600-\u06FF]/.test(String(s || '')); }

  function clamp(n, a, b) { return Math.min(b, Math.max(a, n)); }

  function debounce(fn, ms) {
    let t = null;
    return function () {
      const args = arguments, ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, ms);
    };
  }

  function hostOf(url) {
    try { return new URL(url).host; } catch (e) { return ''; }
  }

  g.U = {
    esc: esc, stripHtml: stripHtml, fmtDateTime: fmtDateTime, fmtDate: fmtDate,
    fmtDayMonth: fmtDayMonth, fmtTime: fmtTime, relTime: relTime, relFuture: relFuture, plural: plural,
    pluralShort: pluralShort, hasArabic: hasArabic, clamp: clamp, debounce: debounce,
    toLatinDigits: toLatinDigits, hostOf: hostOf
  };
})(self);
