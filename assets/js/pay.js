/* SocialTush payment page for one service (/pay/<service>).
 * 1. The client enters a name and email; the server emails a 6-digit code.
 * 2. The code confirms the email; the server creates or reuses the client's account, places the order and issues the invoice.
 * 3. The client picks card or crypto and goes to the secure payment page. Payment is confirmed on the server, never here. */
(function () {
  'use strict';
  var main = document.querySelector('main.pay[data-service]');
  if (!main) return;
  var cfg = window.SOCIALTUSH_AUTH || {};
  var FN = (cfg.supabaseUrl || '').replace(/\/$/, '') + '/functions/v1/portal';
  var slug = main.getAttribute('data-service');
  var KEY = 'st-pay:' + slug;
  var $ = function (s) { return main.querySelector(s); };
  var fStart = $('#pay-start'), fVerify = $('#pay-verify'), ready = $('#pay-ready'), err = main.querySelector('p.pay-err[role=alert]');
  var state = null;

  function save() { try { if (state) sessionStorage.setItem(KEY, JSON.stringify(state)); else sessionStorage.removeItem(KEY); } catch (e) { /* storage blocked */ } }
  function load() { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) { return null; } }
  function showErr(msg) { if (!err) return; err.textContent = msg || ''; err.hidden = !msg; }
  function step(which) {
    fStart.hidden = which !== 'start'; fVerify.hidden = which !== 'verify'; ready.hidden = which !== 'ready';
    var focus = which === 'start' ? '#pay-name' : which === 'verify' ? '#pay-code' : '[data-card]';
    var el = $(focus); if (el && which !== 'start') el.focus();
  }
  function busy(btn, on, label) {
    if (!btn) return;
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = label; btn.disabled = true; }
    else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; }
  }
  function api(body) {
    return fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseAnonKey || '' }, body: JSON.stringify(body) })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) throw new Error(j.error || 'Something went wrong. Please try again.');
          return j;
        });
      }, function () { throw new Error('Could not connect. Check your internet connection and try again.'); });
  }

  var cooldown = 0, timer = null;
  function startCooldown() {
    var b = $('[data-resend]'); cooldown = 45; b.disabled = true;
    clearInterval(timer);
    timer = setInterval(function () {
      cooldown -= 1; b.textContent = cooldown > 0 ? 'Send a new code (' + cooldown + 's)' : 'Send a new code';
      if (cooldown <= 0) { clearInterval(timer); b.disabled = false; }
    }, 1000);
  }

  function requestCode(name, email, btn) {
    showErr('');
    busy(btn, true, 'Sending code…');
    return api({ action: 'checkout.start', service: slug, name: name, email: email, website: $('#pay-website').value })
      .then(function (r) {
        state = { id: r.id, name: name, email: email, at: Date.now() }; save();
        $('[data-email]').textContent = email;
        $('#pay-code').value = '';
        step('verify'); startCooldown();
      })
      .catch(function (e) { showErr(e.message); })
      .then(function () { busy(btn, false); });
  }

  fStart.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var nameEl = $('#pay-name'), emailEl = $('#pay-email');
    var name = nameEl.value.trim().replace(/\s+/g, ' '), email = emailEl.value.trim().toLowerCase();
    nameEl.removeAttribute('aria-invalid'); emailEl.removeAttribute('aria-invalid');
    if (name.length < 2) { nameEl.setAttribute('aria-invalid', 'true'); nameEl.focus(); showErr('Please enter your full name.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) { emailEl.setAttribute('aria-invalid', 'true'); emailEl.focus(); showErr('Please enter a valid email address.'); return; }
    requestCode(name, email, fStart.querySelector('button[type=submit]'));
  });

  fVerify.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var codeEl = $('#pay-code'), code = codeEl.value.replace(/\D/g, '');
    if (code.length !== 6) { codeEl.setAttribute('aria-invalid', 'true'); codeEl.focus(); showErr('Enter the 6-digit code from the email.'); return; }
    codeEl.removeAttribute('aria-invalid'); showErr('');
    var btn = fVerify.querySelector('button[type=submit]');
    busy(btn, true, 'Preparing your payment…');
    api({ action: 'checkout.verify', id: state && state.id, code: code })
      .then(function (r) {
        state.ready = { invoice: r.invoice_number, pay_url: r.pay_url, card_url: r.card_url }; state.code = code; save();
        showReady();
      })
      .catch(function (e) { showErr(e.message); codeEl.select(); })
      .then(function () { busy(btn, false); });
  });
  $('#pay-code').addEventListener('input', function () { this.value = this.value.replace(/\D/g, '').slice(0, 6); });

  $('[data-resend]').addEventListener('click', function () { if (state && cooldown <= 0) requestCode(state.name, state.email, null); });
  $('[data-change]').addEventListener('click', function () {
    if (state) { $('#pay-name').value = state.name; $('#pay-email').value = state.email; }
    state = null; save(); showErr(''); step('start'); $('#pay-email').focus();
  });

  function safe(u) { return /^https:\/\//.test(u || '') ? u : '#'; }
  function showReady() {
    $('[data-invoice]').textContent = state.ready.invoice || '';
    $('[data-card]').href = safe(state.ready.card_url);
    $('[data-crypto]').href = safe(state.ready.pay_url);
    step('ready');
  }

  // resume after a reload (codes last 15 minutes; a ready payment page is kept for 2 hours)
  var saved = load();
  if (saved && saved.id) {
    var age = Date.now() - (saved.at || 0);
    if (saved.ready && age < 2 * 3600e3) { state = saved; showReady(); }
    else if (!saved.ready && age < 15 * 60e3) { state = saved; $('[data-email]').textContent = saved.email; step('verify'); }
    else { state = null; save(); }
  }
})();
