/* SocialTush account page: notifications from SocialTush, subscription and invoices (pay links from JamesInvoicing).
 * Reads only the signed-in client's own rows (Row Level Security). */
(function () {
  'use strict';
  var cfg = window.SOCIALTUSH_AUTH || {};
  var box = document.getElementById('st-extras');
  if (!box || !cfg.supabaseUrl) return;
  var BASE = cfg.supabaseUrl.replace(/\/$/, '') + '/rest/v1/';
  function session() {
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^sb-.*-auth-token$/.test(k)) { var v = JSON.parse(localStorage.getItem(k)); v = v && (v.access_token ? v : v.currentSession); if (v && v.expires_at && v.expires_at * 1000 < Date.now()) return null; return v; } } } catch (e) {}
    return null;
  }
  var S = session();
  function get(path) {
    return fetch(BASE + path, { headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + S.access_token } })
      .then(function (r) { return r.ok ? r.json() : []; }).then(function (d) { return { data: d }; }, function () { return { data: [] }; });
  }
  function h(tag, attrs) {
    var el = document.createElement(tag);
    for (var k in attrs || {}) { var v = attrs[k]; if (v == null) continue; if (k === 'text') el.textContent = v; else if (k === 'class') el.className = v; else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v); else el.setAttribute(k, v); }
    for (var i = 2; i < arguments.length; i++) { var c = arguments[i]; if (c == null) continue; [].concat(c).forEach(function (x) { if (x != null) el.appendChild(typeof x === 'object' ? x : document.createTextNode(String(x))); }); }
    return el;
  }
  function d(v) { return v ? new Date(v).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—'; }
  function money(a, c) { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: c || 'USD' }).format(Number(a)); } catch (e) { return c + ' ' + a; } }
  function css() {
    var s = h('style');
    s.textContent = '#st-extras{margin-top:26px;display:grid;gap:18px}#st-extras:empty{display:none}#st-extras section{border:1px solid #e2ebe8;border-radius:14px;padding:16px 18px;background:#fff}' +
      '#st-extras h3{margin:0 0 10px;font-size:1.05rem;display:flex;gap:8px;align-items:center}#st-extras .pill{font-size:.72rem;font-weight:800;border-radius:99px;padding:2px 8px;background:#eaf5f1;color:#0b7f7c}' +
      '#st-extras .n{border-top:1px solid #eef3f1;padding:10px 0}#st-extras .n:first-of-type{border-top:0}#st-extras .n b{color:#14201f}#st-extras .n.unread b::before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:#0b7f7c;margin-right:7px}' +
      '#st-extras .n p{margin:4px 0 0;white-space:pre-wrap;word-break:break-word;font-size:.94rem}#st-extras .n small,#st-extras .muted{color:#6a7877;font-size:.82rem}' +
      '#st-extras table{width:100%;border-collapse:collapse;font-size:.92rem}#st-extras td,#st-extras th{padding:8px 6px;border-top:1px solid #eef3f1;text-align:left}#st-extras th{font-size:.75rem;text-transform:uppercase;color:#6a7877;border-top:0}' +
      '#st-extras .pay{display:inline-block;background:#0b7f7c;color:#fff;font-weight:700;text-decoration:none;padding:6px 12px;border-radius:99px;font-size:.85rem}';
    document.head.appendChild(s);
  }
  var STATUS = { awaiting: 'Awaiting payment', detected: 'Payment detected', underpaid: 'Underpaid', paid: 'Paid', expired: 'Link expired', cancelled: 'Cancelled', failed: 'Failed', refunded: 'Refunded' };
  function render(user) {
    css();
    Promise.all([
      get('notifications?select=id,kind,title,body,created_at&order=created_at.desc&limit=20'),
      get('notification_reads?select=notification_id'),
      get('subscriptions?select=id,plan_name,status,price,currency,discount_pct,complimentary,started_at,current_period_end,cancel_at_period_end&order=created_at.desc'),
      get('billing_invoices?select=id,invoice_number,pay_url,amount,currency,period_start,period_end,status,expires_at,paid_at,created_at&order=created_at.desc&limit=20')
    ]).then(function (res) {
      var notes = (res[0].data || []).filter(function (n) { return new Date(n.created_at) >= new Date(new Date(user.created_at) - 864e5); });
      var read = {}; (res[1].data || []).forEach(function (r) { read[r.notification_id] = true; });
      var subs = res[2].data || [], inv = res[3].data || [];
      while (box.firstChild) box.removeChild(box.firstChild);
      // invoices awaiting payment first
      var open = inv.filter(function (i) { return (i.status === 'awaiting' || i.status === 'underpaid') && i.pay_url && (!i.expires_at || new Date(i.expires_at) > new Date()); });
      if (open.length) box.appendChild(h('section', { style: 'border-color:#f1d9a6;background:#fffaf0' }, h('h3', { text: 'Invoice ready to pay' }),
        open.map(function (i) { return h('p', { style: 'margin:0 0 8px' }, money(i.amount, i.currency) + ' for ' + d(i.period_start) + ' – ' + d(i.period_end) + '. ', h('a', { class: 'pay', href: i.pay_url, target: '_blank', rel: 'noopener', text: 'Pay with crypto or card' }), h('br'), h('span', { class: 'muted', text: 'Link valid until ' + new Date(i.expires_at).toLocaleString() })); })));
      // subscription
      var cur = subs.filter(function (s) { return s.status === 'active' && (!s.current_period_end || new Date(s.current_period_end) > new Date()); })[0];
      if (subs.length) box.appendChild(h('section', null, h('h3', { text: 'My subscription' }),
        cur ? h('p', { style: 'margin:0' }, h('b', { text: cur.plan_name }), ' · ' + (cur.complimentary ? 'Complimentary' : money(cur.price * (1 - cur.discount_pct / 100), cur.currency)) + ' · ' +
          (cur.current_period_end ? (cur.cancel_at_period_end ? 'Ends ' : 'Renews ') + d(cur.current_period_end) : 'No end date'))
          : h('p', { class: 'muted', style: 'margin:0', text: 'You have no active subscription. Your previous plan: ' + subs[0].plan_name + '.' })));
      if (inv.length) box.appendChild(h('section', null, h('h3', { text: 'Invoices' }), h('table', null,
        h('thead', null, h('tr', null, ['Date', 'Period', 'Amount', 'Status', ''].map(function (t) { return h('th', { text: t }); }))),
        h('tbody', null, inv.map(function (i) {
          var expired = i.status === 'awaiting' && i.expires_at && new Date(i.expires_at) < new Date();
          return h('tr', null, h('td', { text: d(i.created_at) }), h('td', { text: d(i.period_start) + ' – ' + d(i.period_end) }), h('td', { text: money(i.amount, i.currency) }),
            h('td', { text: expired ? STATUS.expired : (STATUS[i.status] || i.status) }),
            h('td', null, i.pay_url && !expired && i.status !== 'paid' && i.status !== 'cancelled' ? h('a', { href: i.pay_url, target: '_blank', rel: 'noopener', text: 'Pay' }) : i.pay_url && i.status === 'paid' ? h('a', { href: i.pay_url, target: '_blank', rel: 'noopener', text: 'View' }) : null));
        })))));
      // notifications
      var unread = notes.filter(function (n) { return !read[n.id]; });
      box.appendChild(h('section', null, h('h3', null, 'Notifications', unread.length ? h('span', { class: 'pill', text: unread.length + ' new' }) : null),
        notes.length ? notes.map(function (n) {
          return h('div', { class: 'n' + (read[n.id] ? '' : ' unread') }, h('b', { text: n.title }), ' ', h('small', { text: new Date(n.created_at).toLocaleString() }), h('p', { text: n.body }));
        }) : h('p', { class: 'muted', style: 'margin:0', text: 'No messages from SocialTush yet.' })));
      // mark as read once shown
      if (unread.length) fetch(BASE + 'notification_reads', { method: 'POST', headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + S.access_token, 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify(unread.map(function (n) { return { notification_id: n.id }; })) }).catch(function () {});
    }).catch(function () {});
  }
  if (S && S.access_token && S.user) render(S.user);
})();
