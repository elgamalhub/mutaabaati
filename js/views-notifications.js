/* Screen: notifications (what came out since he last looked) */
(function (g) {
  'use strict';
  const U = g.U, UI = g.UI;

  async function render(root) {
    const all = await DB.all('notifications');
    all.sort(function (a, b) { return b.ts - a.ts; });
    const unread = all.filter(function (n) { return !n.read; }).length;
    const perm = ('Notification' in window) ? Notification.permission : 'unsupported';

    let permNote = '';
    if (perm === 'default') {
      permNote = '<div class="notice"><h3>فعّل إشعارات المتصفح</h3><p>لما تفعّلها، التطبيق يبعتلك إشعار لما حلقة أو فصل جديد ينزل، طول ما هو فاتح في الخلفية. من غير إذن، الإشعارات هتفضل تظهر هنا بس.</p>' +
        '<button class="btn btn-primary" type="button" id="ask-perm">فعّل الإشعارات</button></div>';
    } else if (perm === 'denied') {
      permNote = '<div class="notice"><h3>الإشعارات مقفولة</h3><p>إنت رفضت إذن الإشعارات للموقع ده. تفتحها من إعدادات المتصفح ← إعدادات الموقع ← الإشعارات. لحد ساعتها كل جديد هيتسجل هنا.</p></div>';
    }

    let body;
    if (!all.length) {
      body = UI.empty('🔔', 'مفيش جديد لسه. لما حلقة أو فصل ينزل من حاجة في قائمتك، هتلاقيه هنا.');
    } else {
      body = all.map(function (n) {
        const img = n.cover ? '<img loading="lazy" src="' + U.esc(n.cover) + '" alt="">' : '';
        return '<button class="note-item' + (n.read ? '' : ' unread') + '" type="button" data-open="' + U.esc(n.itemId) + '" style="width:100%;text-align:start">' +
          '<span class="thumb">' + img + '</span>' +
          '<span class="txt"><b>' + U.esc(n.title) + '</b><p>' + U.esc(n.label) + '</p>' +
          '<span class="when">' + U.esc(U.relTime(n.ts)) + '</span></span></button>';
      }).join('');
    }

    root.innerHTML =
      '<div class="view-head"><h1>إشعارات</h1>' +
      (unread ? '<button class="chip" type="button" id="read-all">علّم الكل مقروء</button>' : '') +
      '</div>' + permNote + body;

    root.querySelectorAll('[data-open]').forEach(function (b) {
      b.addEventListener('click', function () { UI.go('#/item/' + b.dataset.open); });
    });
    const readAll = root.querySelector('#read-all');
    if (readAll) {
      readAll.addEventListener('click', async function () {
        const rows = await DB.all('notifications');
        for (let i = 0; i < rows.length; i++) {
          if (!rows[i].read) { rows[i].read = true; await DB.put('notifications', rows[i]); }
        }
        UI.setBadge(0);
        render(root);
      });
    }
    const ask = root.querySelector('#ask-perm');
    if (ask) {
      ask.addEventListener('click', async function () {
        const p = await g.App.askNotifications();
        if (p === 'granted') { UI.toast('تمام، الإشعارات اتفعّلت.', 'good'); render(root); }
        else UI.toast('الإذن ماتفعّلش. تقدر تفتحه من إعدادات المتصفح.', 'bad');
      });
    }
  }

  g.Views = g.Views || {};
  g.Views.notifications = { render: render };
})(self);
