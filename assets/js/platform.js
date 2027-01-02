/* SocialTush platform settings on every page: announcement banner, maintenance notice, registration switch,
 * admin-edited Terms / Privacy text, and the account-status notice for suspended or deleted accounts.
 * Reads only the public settings (Row Level Security hides the private ones). The server enforces every rule
 * on its own; this file only tells visitors what is going on. */
// "Keep me logged in" was not ticked: forget the sign-in once the browser has been closed (the cookie ends with it)
try {
  if (localStorage.getItem('st-session-only') && !/(^|; )st_live=1/.test(document.cookie)) {
    Object.keys(localStorage).forEach(function (k) { if (/^sb-.*-auth-token/.test(k)) localStorage.removeItem(k); });
    localStorage.removeItem('st-session-only');
  }
} catch (e) { /* storage is off */ }
(function () {
  'use strict';
  var cfg = window.SOCIALTUSH_AUTH || { supabaseUrl: 'https://uqkwygjmhpegfwaxejut.supabase.co', supabaseAnonKey: 'sb_publishable_QN28d3adIiM23rMtf_Gsfw_JuovjB75' };
  var BASE = (cfg.supabaseUrl || '').replace(/\/$/, '');
  try {
    var ref = new URLSearchParams(location.search).get('ref');
    if (ref && /^[A-Za-z0-9]{6,12}$/.test(ref)) localStorage.setItem('st-ref', ref.toUpperCase());
  } catch (e) {}
  if (!BASE || !cfg.supabaseAnonKey || /\/admin\//.test(location.pathname)) return;
  var KEY = 'st-platform-v1';
  function h(tag, attrs, text) { var el = document.createElement(tag); for (var k in attrs || {}) el.setAttribute(k, attrs[k]); if (text != null) el.textContent = text; return el; }
  function css() {
    if (document.getElementById('st-platform-css')) return;
    var s = h('style', { id: 'st-platform-css' });
    s.textContent = '.st-banner{font:600 14.5px/1.45 "Plus Jakarta Sans",system-ui,sans-serif;padding:10px 16px;text-align:center;position:relative;z-index:60}' +
      '.st-banner.info{background:#0b7f7c;color:#fff}.st-banner.warning,.st-banner.maint{background:#fff4dc;color:#7a4b00;border-bottom:1px solid #f1d9a6}.st-banner.success{background:#e3f5ea;color:#137a46}' +
      '.st-banner a{color:inherit;text-decoration:underline}.st-banner button{background:none;border:0;color:inherit;font-size:18px;line-height:1;position:absolute;right:10px;top:7px;cursor:pointer;opacity:.8}' +
      '.st-lock{max-width:640px;margin:40px auto;padding:28px;border-radius:16px;background:#fdecea;color:#7f2416;font:15px/1.6 "Plus Jakarta Sans",system-ui,sans-serif;text-align:center}.st-lock h2{color:#7f2416;margin:0 0 8px;font-size:1.35rem}' +
      '.st-lock .st-btn2{display:inline-block;margin-top:12px;padding:10px 18px;border-radius:99px;background:#7f2416;color:#fff;text-decoration:none;font-weight:700;border:0;cursor:pointer}' +
      '.st-admin-card{margin-top:18px;padding:16px 18px;border-radius:14px;background:#062e2d;color:#cfe3de;font:15px/1.55 "Plus Jakarta Sans",system-ui,sans-serif}.st-admin-card strong{color:#f9d51c}' +
      '.st-admin-links{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.st-admin-links a{padding:8px 14px;border-radius:99px;font-weight:700;text-decoration:none;font-size:.9rem}.st-admin-pri{background:#f9d51c;color:#14201f}.st-admin-sec{border:1px solid rgba(255,255,255,.25);color:#fff}' +
      '.st-legal h2{margin:1.6em 0 .5em}.st-legal p{margin:0 0 1em}.st-legal .st-upd{color:#6a7877;font-size:.9rem}';
    document.head.appendChild(s);
  }
  function banner(cls, text, dismissKey) {
    if (dismissKey) { try { if (sessionStorage.getItem(dismissKey)) return; } catch (e) {} }
    css();
    var b = h('div', { class: 'st-banner ' + cls, role: cls === 'maint' ? 'alert' : 'status' }, text);
    if (dismissKey) { var x = h('button', { type: 'button', 'aria-label': 'Dismiss' }, '×'); x.onclick = function () { b.remove(); try { sessionStorage.setItem(dismissKey, '1'); } catch (e) {} }; b.appendChild(x); }
    document.body.insertBefore(b, document.body.firstChild);
  }
  function legal(textObj, container) {
    if (!textObj || !textObj.text || !container) return false;
    css();
    while (container.firstChild) container.removeChild(container.firstChild);
    container.classList.add('st-legal');
    if (textObj.updated_at) container.appendChild(h('p', { class: 'st-upd' }, 'Last updated ' + new Date(textObj.updated_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })));
    textObj.text.split(/\n{2,}/).forEach(function (blk) {
      blk = blk.trim(); if (!blk) return;
      if (/^##\s+/.test(blk)) container.appendChild(h('h2', null, blk.replace(/^##\s+/, '')));
      else { var p = h('p'); blk.split('\n').forEach(function (line, i) { if (i) p.appendChild(document.createElement('br')); p.appendChild(document.createTextNode(line)); }); container.appendChild(p); }
    });
    return true;
  }
  function apply(S) {
    var path = location.pathname.replace(/\.html$/, '').replace(/\/$/, '') || '/';
    var m = S.maintenance || {}, a = S.announcement || {};
    if (m.enabled) banner('maint', m.message || 'SocialTush is under maintenance. Orders, bookings and messages are paused for a short time.');
    if (a.enabled && a.text) banner(a.level || 'info', a.text, 'st-ann-' + String(a.text).length + '-' + String(a.text).slice(0, 12));
    if (S.consultation_price != null) {
      var price = Number(S.consultation_price);
      var label = price > 0 ? '$' + (price % 1 ? price.toFixed(2) : String(price)) : 'Free';
      document.querySelectorAll('[data-consult-price]').forEach(function (el) { el.textContent = label; });
      document.querySelectorAll('[data-consult-paid]').forEach(function (el) { el.hidden = !(price > 0); });
    }
    if (S.registration_open === false && /\/signup$/.test(path)) {
      var form = document.querySelector('[data-auth-page="signup"] form');
      if (form) {
        form.querySelectorAll('input, button').forEach(function (el) { el.disabled = true; });
        var msg = document.querySelector('[data-auth-page="signup"] .st-msg');
        if (msg) { msg.className = 'st-msg info'; msg.textContent = 'New registrations are closed for now. If you already have an account, you can log in. For help, contact ' + (S.support_email || 'support@socialtush.com') + '.'; }
      }
    }
    if (/\/terms-and-conditions$/.test(path)) legal(S.terms_text, document.querySelector('main .prose') || document.querySelector('main .wrap.prose'));
    if (/\/privacy-policy$/.test(path)) {
      var box = document.getElementById('st-privacy');
      if (box && !legal(S.privacy_text, box)) box.textContent = 'Our privacy policy is being prepared. For any privacy question, email ' + (S.support_email || 'support@socialtush.com') + '.';
    }
  }
  function load() {
    try { var c = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (c && Date.now() - c.t < 60000) return Promise.resolve(c.s); } catch (e) {}
    return fetch(BASE + '/rest/v1/platform_settings?select=key,value', { headers: { apikey: cfg.supabaseAnonKey } })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) { var S = {}; (rows || []).forEach(function (r) { S[r.key] = r.value; }); try { sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now(), s: S })); } catch (e) {} return S; });
  }
  // logged in: the tools' finished runs go to the customer's account (st-track.js, loaded at the first use)
  (function () {
    if (!session()) return; var queue = [], loading = false;
    function load() {
      if (loading) return; loading = true;
      (window.SOCIALTUSH_AUTH ? [] : ['/assets/js/auth-config.js?v=3']).concat('/assets/js/tools-registry.js?v=1', '/assets/js/st-track.js?v=1').reduce(function (p, src) { return p.then(function () { return new Promise(function (ok, bad) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = bad; document.head.appendChild(s); }); }); }, Promise.resolve()).then(function () { flush(); }, function () {});
    }
    function flush() { var t = window.stTrack; if (!t) return; queue.splice(0).forEach(function (d) { if (d) t.ran(d); else t.touch(); }); }
    document.addEventListener('st-ran', function (e) { queue.push(e.detail || {}); load(); flush(); });
    function first(e) { if (!e.isTrusted || !e.target.closest || !e.target.closest('main button, main input, main textarea, main select, main [role=button]')) return; document.removeEventListener('input', first, true); document.removeEventListener('click', first, true); queue.push(null); load(); flush(); }
    document.addEventListener('input', first, true); document.addEventListener('click', first, true);
  })();
  // account status for signed-in visitors (client pages only)
  function session() {
    try {
      for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^sb-.*-auth-token$/.test(k)) { var v = JSON.parse(localStorage.getItem(k)); return v && (v.access_token ? v : v.currentSession); } }
    } catch (e) {}
    return null;
  }
  function adminEntry(acc) {
    css();
    var label = acc.role === 'superadmin' ? 'Superadmin' : 'Admin';
    // header button on every page
    var nav = document.querySelector('.nav-actions');
    if (nav && !document.getElementById('st-admin-link')) {
      var a = h('a', { id: 'st-admin-link', class: 'btn btn-ghost', href: '/admin/', title: 'SocialTush Control Centre', style: 'padding:.5rem .9rem;font-size:.85rem' }, label);
      nav.insertBefore(a, nav.firstChild);
    }
    // a clear card on the client pages
    var path = location.pathname.replace(/\.html$/, '');
    var main = document.getElementById('main');
    if (main && /\/(account|dashboard)$/.test(path) && !document.getElementById('st-admin-card')) {
      var card = h('div', { id: 'st-admin-card', class: 'st-admin-card' });
      card.appendChild(h('div', null, ''));
      var txt = card.firstChild;
      txt.appendChild(h('strong', null, 'You are signed in as ' + label.toLowerCase() + '.'));
      txt.appendChild(h('span', null, ' Manage clients, subscriptions, payments, JamesInvoicing billing, notifications, the audit log and platform settings in the Control Centre.'));
      var links = h('div', { class: 'st-admin-links' });
      [['Open Control Centre', '/admin/'], ['Clients', '/admin/#/clients'], ['Payments', '/admin/#/payments'], ['JamesInvoicing', '/admin/#/settings/payments']].forEach(function (l, i) {
        links.appendChild(h('a', { href: l[1], class: i ? 'st-admin-sec' : 'st-admin-pri' }, l[0]));
      });
      card.appendChild(links);
      var hero = main.querySelector('.page-hero .wrap') || main.firstElementChild;
      (hero || main).appendChild(card);
    }
  }
  function portalEntry(acc) {
    var path = location.pathname.replace(/\.html$/, '');
    var main = document.getElementById('main');
    if (!main || !/\/(account|dashboard)$/.test(path) || document.getElementById('st-portal-card')) return;
    css();
    var card = h('div', { id: 'st-portal-card', class: 'st-admin-card', style: 'background:#0b5f5c' });
    var txt = h('div');
    txt.appendChild(h('strong', null, 'Your client dashboard'));
    txt.appendChild(h('span', null, ' Request services, approve quotations, pay invoices with crypto or card, follow your projects, download your files and talk to support.' + (acc.unread ? ' You have ' + acc.unread + ' unread notification' + (acc.unread === 1 ? '' : 's') + '.' : '')));
    card.appendChild(txt);
    var links = h('div', { class: 'st-admin-links' });
    [['Open my dashboard', '/portal/'], ['Request a service', '/portal/#/services'], ['Invoices', '/portal/#/invoices'], ['Support', '/portal/#/tickets']].forEach(function (l, i) {
      links.appendChild(h('a', { href: l[1], class: i ? 'st-admin-sec' : 'st-admin-pri' }, l[0]));
    });
    card.appendChild(links);
    var hero = main.querySelector('.page-hero .wrap') || main.firstElementChild;
    (hero || main).appendChild(card);
  }
  function checkAccount(S) {
    var path = location.pathname.replace(/\.html$/, '');
    var clientPage = /\/(account|dashboard|seo-monitor)$/.test(path);
    var s = session(); if (!s || !s.access_token) return;
    fetch(BASE + '/rest/v1/rpc/st_my_account', { method: 'POST', headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' }, body: '{}' })
      .then(function (r) { return r.ok ? r.json() : null; }).then(function (acc) {
        if (acc && acc.status === 'active') portalEntry(acc);
        if (acc && acc.role && acc.status === 'active') adminEntry(acc);
        if (!acc || acc.status === 'active' || !clientPage) return;
        css();
        var main = document.getElementById('main') || document.querySelector('main');
        if (!main) return;
        var reasons = { payment: 'a payment issue', tos: 'a terms of service issue', suspicious: 'suspicious activity', admin: 'an administrative decision', other: 'an account issue' };
        var lock = h('div', { class: 'st-lock', role: 'alert' });
        lock.appendChild(h('h2', null, acc.status === 'suspended' ? 'Your account is suspended' : 'Your account is closed'));
        lock.appendChild(h('p', null, acc.status === 'suspended'
          ? 'Your SocialTush account was suspended' + (reasons[acc.status_reason] ? ' because of ' + reasons[acc.status_reason] : '') + '. You cannot use your account until it is reactivated.'
          : 'This SocialTush account has been closed.'));
        lock.appendChild(h('p', null, 'Questions? Email ' + (S.support_email || 'support@socialtush.com') + ' or call ' + (S.support_phone || '+254 727 424 569') + '.'));
        var out = h('button', { class: 'st-btn2', type: 'button' }, 'Log out');
        out.onclick = function () { try { for (var i = localStorage.length - 1; i >= 0; i--) { var k = localStorage.key(i); if (/^sb-.*-auth-token$/.test(k)) localStorage.removeItem(k); } } catch (e) {} location.href = '/'; };
        lock.appendChild(out);
        while (main.firstChild) main.removeChild(main.firstChild);
        main.appendChild(lock);
      }).catch(function () {});
  }
  function start() { load().then(function (S) { apply(S); checkAccount(S); }).catch(function () {}); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
