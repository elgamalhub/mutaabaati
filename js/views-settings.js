/* Screen: settings — TMDB key, notifications, backup, data, about */
(function (g) {
  'use strict';
  const U = g.U, UI = g.UI;

  function bytes(n) {
    if (!n) return '0';
    const mb = n / 1048576;
    return (mb < 1 ? Math.round(n / 1024) + ' كيلوبايت' : mb.toFixed(1) + ' ميجا');
  }

  async function render(root) {
    const s = await DB.settings();
    const items = await DB.count('items');
    const snaps = await Backup.listSnapshots();
    const pinfo = g.Persist ? await Persist.info().catch(function () { return { supported: false, persisted: false, standalone: false, ios: false }; }) : { supported: false, persisted: false, standalone: false, ios: false };
    const gcfg = g.Gist ? await Gist.cfg() : { token: '', id: '', login: '', auto: true, lastAt: 0, lastError: '' };
    const gurl = gcfg.id ? 'https://gist.github.com/' + gcfg.id : '';

    let persistHint;
    if (pinfo.persisted) persistHint = 'المتصفح وعد إنه مش هيمسح بياناتك من نفسه. ده أحسن حالة.';
    else if (!pinfo.supported) persistHint = 'المتصفح ده مش بيدعم طلب التخزين الدائم، فخلي المزامنة على GitHub شغالة عشان تبقى في أمان.';
    else if (pinfo.ios && !pinfo.standalone) persistHint = 'آيفون بيمسح بيانات المواقع اللي مش مثبتة على الشاشة الرئيسية بعد حوالي ٧ أيام من غير فتح. الحل: Safari ← زرار المشاركة ← إضافة إلى الشاشة الرئيسية، وبعدها افتح التطبيق من الأيقونة.';
    else persistHint = 'المتصفح لسه ما وعدش. دوس «ثبّت البيانات» وهو هيطلب من المتصفح يخليها.';

    const gistBlock = gcfg.token
      ? '<div class="set-group">' +
        '<div class="set-row"><div><div class="label">متصل بحساب</div><div class="hint">' + U.esc(gcfg.login || 'GitHub') + '</div></div>' +
        (gurl ? '<a class="btn" href="' + U.esc(gurl) + '" target="_blank" rel="noopener" style="text-decoration:none">افتح الـ Gist</a>' : '') + '</div>' +
        '<div class="set-row"><div><div class="label">آخر مزامنة</div><div class="hint">' +
        (gcfg.lastAt ? U.relTime(gcfg.lastAt) : 'لسه ما اتعملتش') + '</div></div>' +
        '<button type="button" id="gist-sync">زامن دلوقتي</button></div>' +
        '<div class="set-row"><div><div class="label">مزامنة تلقائية</div><div class="hint">بعد أي تعديل، ولما تفتح التطبيق</div></div>' +
        '<select class="field" id="gist-auto" style="width:auto;height:auto;padding:6px 10px">' +
        '<option value="1"' + (gcfg.auto ? ' selected' : '') + '>مفعّلة</option>' +
        '<option value="0"' + (gcfg.auto ? '' : ' selected') + '>مقفولة</option></select></div>' +
        (gcfg.lastError ? '<div class="set-row"><div><div class="label" style="color:var(--danger)">آخر محاولة فشلت</div><div class="hint">' + U.esc(gcfg.lastError) + '</div></div></div>' : '') +
        '<div class="set-row"><div class="label" style="color:var(--danger)">افصل الحساب</div>' +
        '<button type="button" style="color:var(--danger)" id="gist-off">افصل</button></div>' +
        '</div>' +
        '<p class="small" style="margin-top:8px;line-height:1.9">النسخة اللي على GitHub بتفضل موجودة حتى لو فصلت أو مسحت التطبيق. لو رجعت وصلت تاني بنفس الحساب، هتلاقي بياناتك.</p>'
      : '<div class="card" style="display:flex;flex-direction:column;gap:10px">' +
        '<div class="small" style="line-height:1.95">المزامنة بتخلي نسخة من قائمتك في Gist خاص على حسابك في GitHub، فلو المتصفح مسح بيانات التطبيق (زي ما بيحصل على الآيفون) ترجعها بضغطة، وتلاقي نفس البيانات على أي جهاز تفتح منه.</div>' +
        '<input class="field" id="gist-token" type="password" spellcheck="false" autocomplete="off" placeholder="الصق التوكن هنا">' +
        '<button class="btn btn-primary" type="button" id="gist-connect">اتصل وابدأ المزامنة</button>' +
        '<div class="small" style="line-height:1.95">إزاي تجيب التوكن (دقيقة واحدة):<br>' +
        '١. من GitHub افتح المسار ده بالترتيب: <span dir="ltr" style="display:inline-block;text-align:left">Settings → Developer settings → Personal access tokens → Tokens (classic) → Generate new token (classic)</span><br>' +
        '٢. علّم على صلاحية <b>gist</b> بس، واختار مدة (سنة مثلًا)، واضغط Generate.<br>' +
        '٣. انسخ التوكن والصقه فوق. التوكن بيفضل على تليفونك وبيتبعت لـ GitHub بس، ومش بيروح لأي مكان تاني.</div>' +
        '<div class="small" style="line-height:1.95">لو المتصفح مسح بياناتك قبل كده: الصق نفس التوكن تاني، والتطبيق هيدوّر على النسخة اللي على حسابك بنفسه ويرجّعها — مش هيعمل نسخة جديدة.</div>' +
        '</div>';


    let usage = '';
    try {
      const est = await navigator.storage.estimate();
      usage = bytes(est.usage);
    } catch (e) { usage = 'مش معروف'; }

    const perm = ('Notification' in window) ? Notification.permission : 'unsupported';
    const permLabel = { granted: 'مفعّلة', denied: 'مقفولة', default: 'لسه ما اتسألتش', unsupported: 'المتصفح مش بيدعمها' }[perm];
    let periodic = 'مش مدعوم في المتصفح ده';
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'periodicSync' in reg) {
        const tags = await reg.periodicSync.getTags();
        periodic = tags.indexOf('check-releases') >= 0 ? 'مفعّل (بيحاول كل ١٢ ساعة)' : 'المتصفح بيدعمه، لسه ما اتفعّلش';
      }
    } catch (e) {}

    root.innerHTML =
      '<div class="view-head"><h1>إعدادات</h1></div>' +

      '<div class="section"><h2>المصادر</h2>' +
      '<div class="card" style="display:flex;flex-direction:column;gap:10px">' +
      '<div><div class="label" style="font-weight:700">مفتاح TMDB (للأفلام بس)</div>' +
      '<div class="hint small">الأنمي والمانجا والمانهوا من AniList بلا مفتاح. المسلسلات من TVmaze بلا مفتاح. الأفلام بس هي اللي بتحتاج مفتاح TMDB المجاني.</div></div>' +
      '<input class="field" id="tmdb-key" type="text" spellcheck="false" autocomplete="off" placeholder="الصق المفتاح هنا" value="' + U.esc(s.tmdbKey || '') + '">' +
      '<div style="display:flex;gap:8px"><button class="btn btn-primary" style="flex:1" type="button" id="save-key">حفظ المفتاح</button>' +
      '<button class="btn" type="button" id="test-key">اختبره</button></div>' +
      '<div class="small" style="line-height:1.9">إزاي تجيبه: اعمل حساب على <span class="kbd">themoviedb.org</span>، بعدين من الإعدادات افتح API، بعدين Create API Key، اختار Developer، وخد <b>API Key (v3 auth)</b> والصقه فوق. مجاني تمامًا ومش محتاج كارت.</div>' +
      '</div></div>' +

      '<div class="section"><h2>الإشعارات</h2><div class="set-group">' +
      '<div class="set-row"><div><div class="label">إذن الإشعارات</div><div class="hint">' + permLabel + '</div></div>' +
      (perm === 'granted' ? '' : '<button type="button" id="ask-perm">فعّل</button>') + '</div>' +
      '<div class="set-row"><div><div class="label">إشعارات في الخلفية</div><div class="hint">' + U.esc(periodic) + '</div></div>' +
      '<button type="button" id="enable-periodic">فعّل</button></div>' +
      '<div class="set-row"><div><div class="label">آخر فحص للجديد</div><div class="hint">' +
      (s.lastCheckAt ? U.relTime(s.lastCheckAt) : 'لسه ما اتعملش') + '</div></div><button type="button" id="check-now">افحص دلوقتي</button></div>' +
      '</div>' +
      '<p class="small" style="margin-top:8px;line-height:1.9">بصراحة: من غير سيرفر مدفوع مفيش ضمان إن إشعار يوصلك والتطبيق مقفول تمامًا. اللي شغال فعلاً: (١) شاشة الإشعارات جوه التطبيق بتسجّل كل جديد من آخر مرة فتحت، (٢) إشعار من المتصفح والتطبيق فاتح، (٣) محاولة في الخلفية على أندرويد كروم لما المتصفح يقرر يشتغل — مش مضمونة.</p>' +
      '</div>' +

      '<div class="section"><h2>الحفظ والمزامنة</h2>' +
      '<div class="card" style="display:flex;flex-direction:column;gap:10px">' +
      '<div><div class="label" style="font-weight:700">تخزين دائم على الجهاز</div>' +
      '<div class="hint small" style="line-height:1.9">' + U.esc(persistHint) + '</div></div>' +
      (pinfo.persisted ? '<div class="small" style="color:var(--accent)">مثبّت ✓</div>' : '') +
      (pinfo.persisted || !pinfo.supported ? '' : '<button class="btn btn-primary" type="button" id="persist-ask">ثبّت البيانات</button>') +
      '<div class="set-row" style="padding:0;background:none;border:0"><div class="label">مثبّت على الشاشة الرئيسية</div><span class="val">' + (pinfo.standalone ? 'أيوه' : 'لأ') + '</span></div>' +
      '</div>' +
      '<h2 style="margin:16px 0 8px">نسخة على GitHub</h2>' + gistBlock +
      '</div>' +

      '<div class="section"><h2>النسخ الاحتياطي</h2><div class="set-group">' +
      '<div class="set-row"><div><div class="label">صدّر نسخة JSON</div><div class="hint">ملف فيه كل قائمتك وتقدمك وتقييماتك</div></div>' +
      '<button type="button" id="export">صدّر الآن</button></div>' +
      '<div class="set-row"><div><div class="label">استرجع من ملف</div><div class="hint">اقرأ نسخة صدّرتها قبل كده</div></div>' +
      '<button type="button" id="import">اختار ملف</button></div>' +
      '<div class="set-row"><div><div class="label">نسخة تلقائية</div><div class="hint">بتتحفظ جوه التطبيق كل فترة</div></div>' +
      '<select class="field" id="snap-hours" style="width:auto;height:auto;padding:6px 10px">' +
      [['0', 'مقفولة'], ['6', 'كل ٦ ساعات'], ['12', 'كل ١٢ ساعة'], ['24', 'كل يوم']].map(function (o) {
        const v = s.snapshotHours == null ? '12' : String(s.snapshotHours);
        return '<option value="' + o[0] + '"' + (v === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></div>' +
      '</div>' +
      '<div class="section" style="margin-top:10px"><h2>نسخ محفوظة جوه التطبيق</h2><div class="card" style="padding:10px">' +
      (snaps.length ? snaps.map(function (sn) {
        return '<div class="season-row"><span><span class="s-name">' + U.esc(U.fmtDateTime(sn.createdAt)) + '</span><br>' +
          '<span class="s-meta">' + sn.count + ' عنوان • ' + (sn.reason === 'auto' ? 'تلقائية' : 'يدوية') + '</span></span>' +
          '<button class="chip" type="button" data-restore="' + sn.id + '">رجّع</button></div>';
      }).join('') : '<div class="small">مفيش نسخ محفوظة لسه.</div>') +
      '</div></div></div>' +

      '<div class="section"><h2>البيانات</h2><div class="set-group">' +
      '<div class="set-row"><div class="label">عدد العناوين</div><span class="val">' + items + '</span></div>' +
      '<div class="set-row"><div class="label">مساحة مستخدمة</div><span class="val">' + usage + '</span></div>' +
      '<div class="set-row"><div><div class="label">امسح الكاش</div><div class="hint">بيخلي البحث يجيب بيانات جديدة، مش بيمسح قائمتك</div></div>' +
      '<button type="button" id="clear-cache">مسح</button></div>' +
      '<div class="set-row"><div class="label" style="color:var(--danger)">امسح كل حاجة</div>' +
      '<button type="button" style="color:var(--danger)" id="wipe">مسح</button></div>' +
      '</div></div>' +

      '<div class="section"><h2>عن التطبيق</h2><div class="card small" style="line-height:1.95">' +
      '<b>متابعتي</b> — نسخة 1.3.1<br>' +
      'الأنمي والمانجا والمانهوا من AniList — بلا مفتاح.<br>' +
      'بيانات المسلسلات من <a href="https://www.tvmaze.com/" target="_blank" rel="noopener">TVmaze</a>، مستخدمة حسب رخصتهم CC BY-SA 4.0 — بلا مفتاح.<br>' +
      'الأفلام من TMDB — بمفتاح مجاني.<br>' +
      'أخبار العناوين من Jikan (بيانات MyAnimeList) — بلا مفتاح، والإعلانات من AniList.<br>' +
      'كل حاجة بتتخزن على تليفونك في IndexedDB، والتطبيق بيطلب من المتصفح إنه يخليها (تخزين دائم).<br>' +
      'ولو فعّلت المزامنة على GitHub، بتبقى فيه نسخة عندك على GitHub ترجعها في أي وقت وعلى أي جهاز.<br>' +
      'خطوات النشر المجاني على النت موجودة في ملف README اللي مع المشروع.' +
      '</div></div>';

    wire(root, s);
  }

  function wire(root, s) {
    const persistBtn = root.querySelector('#persist-ask');
    if (persistBtn) persistBtn.addEventListener('click', async function () {
      const r = await Persist.ask();
      UI.toast(r.ok ? 'تمام، المتصفح وعد إنه ميلمسش بياناتك.' : 'المتصفح رفض أو مش بيدعم. سيب المزامنة شغالة.', r.ok ? 'good' : 'bad');
      render(root);
    });

    const gConnect = root.querySelector('#gist-connect');
    if (gConnect) gConnect.addEventListener('click', async function () {
      const inp = root.querySelector('#gist-token');
      const tok = (inp && inp.value || '').trim();
      if (!tok) { UI.toast('الصق التوكن الأول.', 'bad'); return; }
      gConnect.disabled = true;
      UI.toast('بتأكد من التوكن…');
      try {
        const login = await Gist.connect(tok);
        UI.toast('اتصلنا بحساب ' + login + '. بزامن دلوقتي…', 'good');
        const r = await Gist.sync();
        UI.toast(r.pulled
          ? 'لقيت النسخة اللي على حسابك ورجّعت ' + r.total + ' عنوان.'
          : 'المزامنة تمت: ' + r.total + ' عنوان.', 'good');
      } catch (e) {
        UI.toast(e.message || 'الاتصال فشل.', 'bad');
      }
      gConnect.disabled = false;
      render(root);
    });

    const gSync = root.querySelector('#gist-sync');
    if (gSync) gSync.addEventListener('click', async function () {
      gSync.disabled = true;
      UI.toast('بزامن…');
      try {
        const r = await Gist.sync();
        UI.toast((r.pulled ? 'رجّعت من النسخة: ' : 'المزامنة تمت: ') + r.total + ' عنوان' + (r.removed ? '، واتشال ' + r.removed : '') + '.', 'good');
        g.App.router();
      } catch (e) { UI.toast(e.message || 'المزامنة فشلت.', 'bad'); }
      gSync.disabled = false;
      render(root);
    });

    const gAuto = root.querySelector('#gist-auto');
    if (gAuto) gAuto.addEventListener('change', async function () {
      await DB.saveSettings({ gistAuto: gAuto.value === '1' });
      UI.toast('اتحفظ.', 'good');
    });

    const gOff = root.querySelector('#gist-off');
    if (gOff) gOff.addEventListener('click', function () {
      UI.confirm({
        title: 'تفصل حساب GitHub؟',
        body: '<p>المزامنة هتقف، والتوكن هيتشال من التطبيق. النسخة اللي على GitHub مش هتتمسح.</p>',
        okLabel: 'افصل', danger: true
      }).then(async function (yes) {
        if (!yes) return;
        await Gist.disconnect();
        UI.toast('اتفصل.', 'bad');
        render(root);
      });
    });

    const keyInput = root.querySelector('#tmdb-key');
    root.querySelector('#save-key').addEventListener('click', async function () {
      const v = keyInput.value.trim();
      await DB.saveSettings({ tmdbKey: v });
      UI.toast(v ? 'المفتاح اتحفظ. جرّب تختبره.' : 'المفتاح اتشال.', 'good');
    });
    root.querySelector('#test-key').addEventListener('click', async function () {
      const v = keyInput.value.trim();
      if (!v) { UI.toast('مالقيتش مفتاح في الخانة.', 'bad'); return; }
      await DB.saveSettings({ tmdbKey: v });
      try {
        const res = await TMDB.search('movie', 'the matrix');
        UI.toast(res.length ? 'المفتاح شغال' : 'المفتاح اتقبل بس رجّع نتائج فاضية.', 'good');
      } catch (e) {
        UI.toast(e.message || 'المفتاح مش شغال.', 'bad');
      }
    });

    const ask = root.querySelector('#ask-perm');
    if (ask) ask.addEventListener('click', async function () {
      const p = await g.App.askNotifications();
      UI.toast(p === 'granted' ? 'تمام، الإشعارات اتفعّلت' : 'الإذن ماتفعّلش.', p === 'granted' ? 'good' : 'bad');
      render(root);
    });

    root.querySelector('#enable-periodic').addEventListener('click', async function () {
      const ok = await g.App.enablePeriodicSync();
      UI.toast(ok ? 'اتفعّل. المتصفح هيحاول يفحص في الخلفية.' : 'المتصفح مش مدعّم أو رفض. مش مشكلة، الفحص هيحصل كل مرة تفتح التطبيق.', ok ? 'good' : 'bad');
      render(root);
    });

    root.querySelector('#check-now').addEventListener('click', async function () {
      UI.toast('بفحص…');
      try {
        const r = await Checker.runCheck({ includeTmdb: true });
        UI.toast(r.created ? 'فيه ' + r.created + ' جديد، شوف الإشعارات.' : 'مفيش جديد.', 'good');
        g.App.afterCheck(r);
        render(root);
      } catch (e) { UI.toast('الفحص فشل: ' + (e.message || ''), 'bad'); }
    });

    root.querySelector('#export').addEventListener('click', async function () {
      try {
        const n = await Backup.download();
        UI.toast('نزّلت نسخة فيها ' + n + ' عنوان.', 'good');
      } catch (e) { UI.toast('التصدير فشل: ' + (e.message || ''), 'bad'); }
    });

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'application/json,.json';
    fileInput.style.display = 'none';
    document.body.appendChild(fileInput);
    root.querySelector('#import').addEventListener('click', function () { fileInput.value = ''; fileInput.click(); });
    fileInput.addEventListener('change', function () {
      const f = fileInput.files && fileInput.files[0];
      if (!f) return;
      UI.confirm({
        title: 'إزاي أستورد؟',
        body: '<p><b>دمج</b> بيضيف الجديد ويحدّث الموجود. <b>استبدال</b> بيمسح قائمتك الحالية ويحط مكانها اللي في الملف.</p>',
        okLabel: 'دمج', cancelLabel: 'استبدال'
      }).then(async function (merge) {
        try {
          const r = await Backup.importFile(f, merge ? 'merge' : 'replace');
          UI.toast('اتضاف ' + r.added + ' واتحدّث ' + r.updated + '.', 'good');
          render(root);
        } catch (e) { UI.toast('الاستيراد فشل: ' + (e.message || ''), 'bad'); }
      });
    });

    root.querySelector('#snap-hours').addEventListener('change', async function (e) {
      await DB.saveSettings({ snapshotHours: Number(e.target.value) });
      UI.toast('اتحفظ.', 'good');
    });

    root.querySelectorAll('[data-restore]').forEach(function (b) {
      b.addEventListener('click', function () {
        UI.confirm({
          title: 'ترجّع النسخة دي؟',
          body: '<p>قائمتك الحالية هتتبدل باللي في النسخة. هعمل نسخة من الوضع الحالي الأول، فتقدر ترجع.</p>',
          okLabel: 'رجّع', danger: true
        }).then(async function (yes) {
          if (!yes) return;
          try {
            const r = await Backup.restore(Number(b.dataset.restore));
            UI.toast('رجعت ' + r.total + ' عنوان.', 'good');
            render(root);
          } catch (e) { UI.toast('الرجوع فشل: ' + (e.message || ''), 'bad'); }
        });
      });
    });

    root.querySelector('#clear-cache').addEventListener('click', async function () {
      await DB.clear('cache');
      UI.toast('الكاش اتمسح.', 'good');
    });

    root.querySelector('#wipe').addEventListener('click', function () {
      UI.confirm({
        title: 'تمسح كل حاجة؟',
        body: '<p>قائمتك وتقدمك وتقييماتك وكل النسخ المحفوظة جوه التطبيق. مش هيبقى فيه رجوع إلا لو عندك ملف صدّرته.</p>',
        okLabel: 'امسح كل حاجة', danger: true
      }).then(async function (yes) {
        if (!yes) return;
        await DB.clear('items');
        await DB.clear('notifications');
        await DB.clear('snapshots');
        await DB.clear('cache');
        UI.toast('اتمسح كله.', 'bad');
        UI.go('#/list');
      });
    });
  }

  g.Views = g.Views || {};
  g.Views.settings = { render: render };
})(self);
