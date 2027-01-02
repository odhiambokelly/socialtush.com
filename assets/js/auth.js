/* SocialTush accounts: sign up, log in, email confirmation, password reset, account page.
 * Uses Supabase Auth (loaded from the CDN before this file) + values from auth-config.js. */
(function () {
  'use strict';

  var cfg = window.SOCIALTUSH_AUTH || {};
  var root = document.querySelector('[data-auth-page]');
  if (!root) return;
  var page = root.getAttribute('data-auth-page');

  // Site base URL (works on github.io sub-paths and on a custom domain)
  var scriptEl = document.querySelector('script[src*="assets/js/auth.js"]');
  var BASE = new URL(scriptEl.getAttribute('src').replace(/assets\/js\/auth\.js.*$/, ''), location.href).href;
  function url(p) { return new URL(p, BASE).href; }

  var $ = function (sel, el) { return (el || root).querySelector(sel); };
  var msgBox = $('.st-msg');
  function show(kind, text) { msgBox.className = 'st-msg ' + kind; msgBox.textContent = text; if (text) msgBox.scrollIntoView({ block: 'nearest' }); }
  function clearMsg() { msgBox.className = 'st-msg'; msgBox.textContent = ''; }

  // ---------- configuration check ----------
  var configured = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(cfg.supabaseUrl || '') && (cfg.supabaseAnonKey || '').length > 20;
  if (!configured || !window.supabase) {
    show('bad', !window.supabase
      ? 'The sign-in service could not load. Check your connection and refresh the page.'
      : 'Accounts are not connected yet. The site owner needs to add the Supabase project URL and key in assets/js/auth-config.js (see AUTH-SETUP.md).');
    root.querySelectorAll('form button, form input').forEach(function (el) { el.disabled = true; });
    return;
  }
  var sb = window.supabase.createClient(cfg.supabaseUrl.replace(/\/$/, ''), cfg.supabaseAnonKey, {
    auth: { flowType: 'implicit', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true }
  });

  // ---------- clean email links ----------
  // Emails link to socialtush.com pages as ?token=<one-time hash>[&t=<kind>] (no third-party address and no
  // personal data in the link). The page exchanges the hash for a session here, then removes it from the address bar.
  var LINK = new URLSearchParams(location.search);
  var LINK_TOKEN = /^[A-Za-z0-9_-]{20,200}$/.test(LINK.get('token') || '') ? LINK.get('token') : '';
  var LINK_TYPES = { signup: 'email', email: 'email', magiclink: 'email', email_change: 'email_change', recovery: 'recovery', invite: 'invite' };
  function verifyLink(defKind, allowed) {
    var kind = (LINK.get('t') || defKind).toLowerCase();
    if (allowed.indexOf(kind) === -1) kind = defKind;
    return sb.auth.verifyOtp({ token_hash: LINK_TOKEN, type: LINK_TYPES[kind] }).then(function (r) {
      history.replaceState(null, '', location.pathname);
      return r;
    }, function (e) { history.replaceState(null, '', location.pathname); return { error: e, data: {} }; });
  }

  // ---------- validation ----------
  var EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/;
  var DISPOSABLE = ['mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'sharklasers.com', '10minutemail.com', 'tempmail.com', 'temp-mail.org',
    'yopmail.com', 'trashmail.com', 'getnada.com', 'dispostable.com', 'maildrop.cc', 'throwawaymail.com', 'fakeinbox.com', 'mintemail.com',
    'mohmal.com', 'emailondeck.com', 'tempail.com', 'burnermail.io', 'mailnesia.com', 'spamgourmet.com', 'moakt.com', 'tempr.email', 'discard.email'];
  var TYPOS = { 'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gnail.com': 'gmail.com', 'gmail.con': 'gmail.com',
    'yaho.com': 'yahoo.com', 'yahoo.co': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'hotmal.com': 'hotmail.com', 'hotmial.com': 'hotmail.com', 'hotmail.co': 'hotmail.com',
    'outlok.com': 'outlook.com', 'outlook.co': 'outlook.com', 'iclod.com': 'icloud.com' };

  function checkEmail(v) {
    v = v.trim().toLowerCase();
    if (!v) return 'Enter your email address.';
    if (v.length > 254 || !EMAIL_RE.test(v)) return 'Enter a valid email address, like name@example.com.';
    var domain = v.split('@')[1];
    if (DISPOSABLE.indexOf(domain) !== -1) return 'Temporary or disposable email addresses are not accepted. Please use your real email.';
    return '';
  }
  function emailTypo(v) { var d = (v.trim().toLowerCase().split('@')[1] || ''); return TYPOS[d] ? v.trim().split('@')[0] + '@' + TYPOS[d] : ''; }
  function checkName(v) {
    v = v.trim().replace(/\s+/g, ' ');
    if (!v) return 'Enter your full name.';
    if (v.length < 2 || v.length > 60) return 'Your name must be 2 to 60 characters.';
    if (!/^[\p{L}][\p{L}\p{M}' .-]*$/u.test(v)) return 'Use letters, spaces, apostrophes or hyphens only.';
    return '';
  }
  var RULES = [
    ['len', 'At least 8 characters', function (p) { return p.length >= 8; }],
    ['upper', 'An uppercase letter', function (p) { return /[A-Z]/.test(p); }],
    ['lower', 'A lowercase letter', function (p) { return /[a-z]/.test(p); }],
    ['num', 'A number', function (p) { return /\d/.test(p); }],
    ['sym', 'A symbol (e.g. ! @ # $)', function (p) { return /[^A-Za-z0-9]/.test(p); }]
  ];
  function checkPassword(p, email) {
    if (!p) return 'Create a password.';
    for (var i = 0; i < RULES.length; i++) if (!RULES[i][2](p)) return 'Your password needs: ' + RULES[i][1].toLowerCase() + '.';
    if (p.length > 72) return 'Your password must be 72 characters or fewer.';
    var local = (email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '');
    if (local.length >= 4 && p.toLowerCase().replace(/[^a-z0-9]/g, '').indexOf(local) !== -1) return 'Your password must not contain your email name.';
    if (/^(.)\1+$/.test(p) || /password|qwerty|123456|socialtush/i.test(p)) return 'That password is too easy to guess. Try something less common.';
    return '';
  }
  function strength(p) { var s = 0; RULES.forEach(function (r) { if (r[2](p)) s++; }); if (p.length >= 12) s++; return Math.min(s, 6); }

  function setErr(input, text) {
    var e = document.getElementById(input.id + '-err');
    input.setAttribute('aria-invalid', text ? 'true' : 'false');
    if (e) e.textContent = text || '';
  }
  function wirePasswordUI(pass, emailInput) {
    var meter = $('.st-meter span'), list = $('.st-rules');
    if (list) list.innerHTML = RULES.map(function (r) { return '<li data-rule="' + r[0] + '">' + r[1] + '</li>'; }).join('');
    pass.addEventListener('input', function () {
      var p = pass.value;
      if (list) RULES.forEach(function (r) { list.querySelector('[data-rule=' + r[0] + ']').classList.toggle('ok', r[2](p)); });
      if (meter) { var s = strength(p); meter.style.width = (s / 6 * 100) + '%'; meter.style.background = s < 3 ? '#c0392b' : s < 5 ? '#e0a100' : '#2eb872'; }
      if (pass.getAttribute('aria-invalid') === 'true') setErr(pass, checkPassword(p, emailInput ? emailInput.value : ''));
    });
  }
  root.querySelectorAll('.st-toggle').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var input = document.getElementById(btn.getAttribute('aria-controls'));
      var showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.textContent = showing ? 'Show' : 'Hide';
      btn.setAttribute('aria-pressed', String(!showing));
    });
  });

  function busy(btn, on, label) {
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = label || 'Please wait…'; btn.disabled = true; }
    else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; }
  }
  function friendly(err) {
    var m = (err && (err.message || err.error_description)) || String(err);
    if (/invalid login credentials/i.test(m)) return 'Incorrect email or password.';
    if (/email not confirmed/i.test(m)) return 'Please confirm your email first. Check your inbox (and spam folder) for the SocialTush confirmation email.';
    if (/rate limit|too many|security purposes/i.test(m)) return 'Too many attempts. Please wait a minute and try again.';
    if (/already registered|already been registered/i.test(m)) return 'An account with this email already exists. Log in, or reset your password.';
    if (/weak|pwned|leaked/i.test(m)) return 'That password has appeared in a data breach or is too weak. Please choose a different one.';
    if (/expired|invalid.*(token|link)|otp/i.test(m)) return 'This link has expired or was already used. Request a new one below.';
    if (/fetch|network/i.test(m)) return 'Could not reach the sign-in service. Check your connection and try again.';
    if (/smtp|sending.*email|error sending/i.test(m)) return 'We could not send the email right now. Please try again in a few minutes.';
    return m;
  }

  // resend confirmation with a 60s cooldown
  function wireResend(btn, getEmail) {
    btn.addEventListener('click', function () {
      var email = getEmail();
      var bad = checkEmail(email);
      if (bad) { show('bad', bad); return; }
      busy(btn, true, 'Sending…');
      sb.auth.resend({ type: 'signup', email: email.trim().toLowerCase(), options: { emailRedirectTo: url('confirm.html') } }).then(function (r) {
        if (r.error) { busy(btn, false); show('bad', friendly(r.error)); return; }
        show('good', 'A new confirmation email is on its way to ' + email.trim() + '.');
        var left = 60; btn.textContent = 'Resend in ' + left + 's';
        var t = setInterval(function () { left--; btn.textContent = 'Resend in ' + left + 's'; if (left <= 0) { clearInterval(t); busy(btn, false); } }, 1000);
      });
    });
  }

  // ---------- two-step login ----------
  // resolves true when the account needs the code of the authenticator app and it was not entered yet
  function needsCode() { return sb.auth.mfa.getAuthenticatorAssuranceLevel().then(function (r) { return !!(r.data && r.data.nextLevel === 'aal2' && r.data.currentLevel !== 'aal2'); }, function () { return false; }); }
  function askCode(form, done) {
    form.classList.add('st-hidden'); var box = document.getElementById('st-code'); if (!box) return done();
    box.classList.remove('st-hidden'); var code = box.querySelector('input'), btn = box.querySelector('button[type=submit]'); code.focus();
    box.onsubmit = function (ev) {
      ev.preventDefault(); clearMsg(); var v = code.value.replace(/\s/g, '');
      if (!/^\d{6}$/.test(v)) { setErr(code, 'Enter the 6 digits from your authenticator app.'); code.focus(); return; }
      setErr(code, ''); busy(btn, true, 'Checking…');
      sb.auth.mfa.listFactors().then(function (r) { var f = r.data && r.data.totp && r.data.totp[0]; if (!f) throw new Error('Please log in again.'); return sb.auth.mfa.challengeAndVerify({ factorId: f.id, code: v }); })
        .then(function (r) { busy(btn, false); if (r.error) { setErr(code, 'That code is not correct. Wait for the next one and try again.'); code.value = ''; code.focus(); return; } box.classList.add('st-hidden'); done(); })
        .catch(function (e) { busy(btn, false); show('bad', friendly(e)); });
    };
    var other = box.querySelector('[data-other]'); if (other) other.onclick = function () { sb.auth.signOut({ scope: 'local' }).then(function () { location.reload(); }); };
  }
  function fillCountries(el) {
    var codes = 'AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI KH CM CA CV CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG KP MK NO OM PK PW PS PA PG PY PE PH PL PT PR QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA KR SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW'.split(' ');
    var n; try { n = new Intl.DisplayNames(['en'], { type: 'region' }); } catch (e) { n = null; }
    codes.map(function (c) { return n ? n.of(c) : c; }).sort(function (a, b) { return a.localeCompare(b); }).forEach(function (t) { el.add(new Option(t, t)); });
  }
  function remember(keep) {
    try {
      if (keep) { localStorage.removeItem('st-session-only'); return; }
      document.cookie = 'st_live=1; path=/; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
      if (/(^|; )st_live=1/.test(document.cookie)) localStorage.setItem('st-session-only', '1');
    } catch (e) { /* storage is off */ }
  }

  // ---------- pages ----------
  var pages = {
    signup: function () {
      var form = $('form'), name = $('#st-name'), email = $('#st-email'), pass = $('#st-pass'), pass2 = $('#st-pass2'), terms = $('#st-terms'), country = $('#st-country'), hp = $('#st-website'), btn = $('#st-submit');
      var started = Date.now();
      fillCountries(country);
      wirePasswordUI(pass, email);
      sb.auth.getSession().then(function (r) { if (r.data.session) show('info', 'You are already logged in. Go to your account to manage it, or log out to create a different account.'); });
      email.addEventListener('blur', function () {
        var t = emailTypo(email.value), hint = document.getElementById('st-email-typo');
        if (t) { hint.innerHTML = 'Did you mean <button type="button"></button>?'; hint.querySelector('button').textContent = t; hint.querySelector('button').onclick = function () { email.value = t; hint.textContent = ''; setErr(email, ''); }; }
        else hint.textContent = '';
        if (email.value) setErr(email, checkEmail(email.value));
      });
      name.addEventListener('blur', function () { if (name.value) setErr(name, checkName(name.value)); });
      pass2.addEventListener('input', function () { if (pass2.getAttribute('aria-invalid') === 'true') setErr(pass2, pass2.value === pass.value ? '' : 'Passwords do not match.'); });

      form.addEventListener('submit', function (ev) {
        ev.preventDefault(); clearMsg();
        var errs = [
          [name, checkName(name.value)],
          [email, checkEmail(email.value)],
          [country, country.value ? '' : 'Choose your country.'],
          [pass, checkPassword(pass.value, email.value)],
          [pass2, !pass2.value ? 'Confirm your password.' : pass2.value !== pass.value ? 'Passwords do not match.' : '']
        ];
        errs.forEach(function (e) { setErr(e[0], e[1]); });
        var termsErr = terms.checked ? '' : 'Please accept the Terms and Conditions and Refund Policy.';
        document.getElementById('st-terms-err').textContent = termsErr;
        var first = errs.filter(function (e) { return e[1]; })[0];
        if (first) { first[0].focus(); return; }
        if (termsErr) { terms.focus(); return; }
        if (hp.value || Date.now() - started < 2500) { show('bad', 'Something went wrong. Please wait a moment and try again.'); return; }

        var cleanEmail = email.value.trim().toLowerCase(), cleanName = name.value.trim().replace(/\s+/g, ' ');
        busy(btn, true, 'Creating your account…');
        sb.auth.signUp({ email: cleanEmail, password: pass.value, options: { emailRedirectTo: url('confirm.html'), data: { full_name: cleanName, country: country.value, terms: 'yes', terms_version: '2027-01' } } }).then(function (r) {
          busy(btn, false);
          if (r.error) { show('bad', friendly(r.error)); return; }
          // Supabase returns a user with no identities when the email is already registered
          if (r.data.user && r.data.user.identities && r.data.user.identities.length === 0) {
            show('bad', 'An account with this email already exists. Log in, or reset your password if you forgot it.'); return;
          }
          if (r.data.session) { location.href = url('portal/index.html'); return; } // only if email confirmation is turned off
          form.classList.add('st-hidden');
          root.querySelector('.st-sub').classList.add('st-hidden');
          root.querySelector('h2').classList.add('st-hidden'); // "Create your account"
          var done = $('#st-done'); done.classList.remove('st-hidden');
          done.querySelector('[data-email]').textContent = cleanEmail;
          wireResend($('#st-resend'), function () { return cleanEmail; });
          root.scrollIntoView({ block: 'start' });
        }, function (e) { busy(btn, false); show('bad', friendly(e)); });
      });
    },

    login: function () {
      var form = $('form'), email = $('#st-email'), pass = $('#st-pass'), btn = $('#st-submit'), resend = $('#st-resend');
      var next = new URLSearchParams(location.search).get('next');
      var dest = next && /^[a-z0-9\-\/]+\.html$/i.test(next) ? url(next) : url('portal/index.html');
      var keep = $('#st-keep'), wrong = 0, go = function () { location.replace(dest); };
      sb.auth.getSession().then(function (r) { if (r.data.session) needsCode().then(function (y) { if (y) askCode(form, go); else go(); }); });
      wireResend(resend, function () { return email.value; });
      form.addEventListener('submit', function (ev) {
        ev.preventDefault(); clearMsg(); resend.classList.add('st-hidden');
        var e1 = checkEmail(email.value); setErr(email, e1);
        var e2 = pass.value ? '' : 'Enter your password.'; setErr(pass, e2);
        if (e1) { email.focus(); return; } if (e2) { pass.focus(); return; }
        if (wrong >= 5) { show('bad', 'Too many wrong passwords. Wait a minute, or reset your password.'); return; }
        busy(btn, true, 'Logging in…');
        sb.auth.signInWithPassword({ email: email.value.trim().toLowerCase(), password: pass.value }).then(function (r) {
          busy(btn, false);
          if (r.error) {
            show('bad', friendly(r.error));
            if (/invalid login/i.test(r.error.message) && ++wrong === 5) setTimeout(function () { wrong = 0; }, 60000);
            if (/not confirmed/i.test(r.error.message)) resend.classList.remove('st-hidden');
            return;
          }
          remember(!keep || keep.checked);
          needsCode().then(function (y) { if (y) askCode(form, go); else go(); });
        }, function (e) { busy(btn, false); show('bad', friendly(e)); });
      });
    },

    confirm: function () {
      var hash = new URLSearchParams(location.hash.replace(/^#/, '')), query = new URLSearchParams(location.search);
      var errDesc = hash.get('error_description') || query.get('error_description');
      var ok = $('#st-ok'), bad = $('#st-bad'), wait = $('#st-wait');
      function fail(text) { wait.classList.add('st-hidden'); bad.classList.remove('st-hidden'); show('bad', text); }
      if (errDesc) { fail(friendly(errDesc.replace(/\+/g, ' '))); }
      else if (LINK_TOKEN) {
        verifyLink('signup', ['signup', 'email', 'magiclink', 'email_change']).then(function (r) {
          if (r.error || !r.data || !r.data.session) { fail(r.error ? friendly(r.error) : 'We could not confirm your email from this link. It may have expired or already been used. Log in to check, or request a new confirmation email below.'); return; }
          wait.classList.add('st-hidden'); ok.classList.remove('st-hidden');
          var n = (r.data.session.user.user_metadata || {}).full_name;
          $('[data-name]').textContent = n ? ', ' + n.split(' ')[0] : '';
        });
      }
      else {
        var settled = false;
        var finish = function (session) {
          if (settled || !session) return; settled = true;
          wait.classList.add('st-hidden'); ok.classList.remove('st-hidden');
          var n = (session.user.user_metadata || {}).full_name;
          $('[data-name]').textContent = n ? ', ' + n.split(' ')[0] : '';
          history.replaceState(null, '', location.pathname);
        };
        sb.auth.onAuthStateChange(function (_e, session) { finish(session); });
        sb.auth.getSession().then(function (r) { finish(r.data.session); });
        setTimeout(function () {
          if (!settled) fail('We could not confirm your email from this link. It may have expired or already been used. Log in to check, or request a new confirmation email below.');
        }, 6000);
      }
      var email = $('#st-email');
      wireResend($('#st-resend'), function () { return email.value; });
    },

    forgot: function () {
      var form = $('form'), email = $('#st-email'), btn = $('#st-submit');
      form.addEventListener('submit', function (ev) {
        ev.preventDefault(); clearMsg();
        var e = checkEmail(email.value); setErr(email, e); if (e) { email.focus(); return; }
        busy(btn, true, 'Sending…');
        sb.auth.resetPasswordForEmail(email.value.trim().toLowerCase(), { redirectTo: url('reset-password.html') }).then(function (r) {
          busy(btn, false);
          if (r.error) { show('bad', friendly(r.error)); return; }
          // Same message either way, so the form can't be used to find out who has an account
          show('good', 'If an account exists for ' + email.value.trim() + ', a password reset link is on its way. Check your inbox and spam folder.');
          form.reset();
        }, function (er) { busy(btn, false); show('bad', friendly(er)); });
      });
    },

    reset: function () {
      var form = $('form'), pass = $('#st-pass'), pass2 = $('#st-pass2'), btn = $('#st-submit');
      var errDesc = new URLSearchParams(location.hash.replace(/^#/, '')).get('error_description');
      wirePasswordUI(pass, null);
      var ready = false;
      var expired = function (text) { show('bad', text || 'This reset link is invalid or has expired. Request a new one.'); form.classList.add('st-hidden'); $('#st-again').classList.remove('st-hidden'); };
      if (LINK_TOKEN) {
        verifyLink('recovery', ['recovery', 'invite']).then(function (r) {
          if (r.error || !r.data || !r.data.session) { expired(r.error ? friendly(r.error) : ''); return; }
          ready = true;
        });
      } else {
      sb.auth.onAuthStateChange(function (evt, session) { if (session && (evt === 'PASSWORD_RECOVERY' || evt === 'SIGNED_IN' || evt === 'INITIAL_SESSION')) ready = true; });
      sb.auth.getSession().then(function (r) {
        if (r.data.session) { ready = true; return; }
        setTimeout(function () { if (!ready) { show('bad', errDesc ? friendly(errDesc.replace(/\+/g, ' ')) : 'This reset link is invalid or has expired. Request a new one.'); form.classList.add('st-hidden'); $('#st-again').classList.remove('st-hidden'); } }, errDesc ? 0 : 4000);
      });
      }
      form.addEventListener('submit', function (ev) {
        ev.preventDefault(); clearMsg();
        var e1 = checkPassword(pass.value, ''); setErr(pass, e1);
        var e2 = pass2.value === pass.value ? '' : 'Passwords do not match.'; setErr(pass2, e2);
        if (e1) { pass.focus(); return; } if (e2) { pass2.focus(); return; }
        if (!ready) { show('bad', 'This reset link is invalid or has expired. Request a new one.'); return; }
        busy(btn, true, 'Saving…');
        needsCode().then(function (y) { if (y) { busy(btn, false); askCode(form, save); } else save(); });
      });
      function save() {
        busy(btn, true, 'Saving…');
        sb.auth.updateUser({ password: pass.value }).then(function (r) {
          busy(btn, false);
          if (r.error) { form.classList.remove('st-hidden'); show('bad', friendly(r.error)); return; }
          sb.rpc('st_security_notice', { p_what: 'password_reset' }).then(function () {}, function () {}); sb.auth.signOut({ scope: 'others' }).catch(function () {}); // whoever knew the old password is out
          form.classList.add('st-hidden');
          show('good', 'Your password has been changed. You are now logged in.');
          $('#st-again').classList.add('st-hidden'); $('#st-continue').classList.remove('st-hidden');
          history.replaceState(null, '', location.pathname);
        }, function (er) { busy(btn, false); show('bad', friendly(er)); });
      }
    },

    account: function () {
      var box = $('#st-account'), wait = $('#st-wait');
      sb.auth.getSession().then(function (r) {
        var s = r.data.session;
        if (!s) { location.replace(url('login.html?next=account.html')); return; }
        return sb.auth.getUser().then(function (u) {
          if (u.error || !u.data.user) { sb.auth.signOut(); location.replace(url('login.html?next=account.html')); return; }
          var user = u.data.user, meta = user.user_metadata || {};
          var fmt = function (d) { return d ? new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '—'; };
          $('[data-hello]').textContent = meta.full_name ? meta.full_name.split(' ')[0] : 'there';
          $('[data-full-name]').textContent = meta.full_name || '—';
          $('[data-email]').textContent = user.email;
          $('[data-verified]').textContent = user.email_confirmed_at ? 'Confirmed ' + fmt(user.email_confirmed_at) : 'Not confirmed';
          $('[data-since]').textContent = fmt(user.created_at);
          wait.classList.add('st-hidden'); box.classList.remove('st-hidden');
          // the customer's orders, bookings and messages (only their own rows, enforced by Supabase RLS)
          sb.from('inquiries').select('ref,kind,service,status,created_at,booking_date,booking_time')
            .order('created_at', { ascending: false }).limit(20).then(function (q) {
              if (q.error) return; // table not set up yet
              var wrap = document.createElement('div');
              var h = document.createElement('h3'); h.textContent = 'My requests'; h.style.cssText = 'font-size:1.05rem;margin:0 0 .6rem';
              wrap.appendChild(h);
              var ul = document.createElement('ul'); ul.className = 'st-profile';
              var LBL = { order: 'Order', booking: 'Booking', contact: 'Message', affiliate: 'Affiliate' };
              if (!q.data.length) {
                var li0 = document.createElement('li'); li0.innerHTML = '<span>No requests yet.</span><span><a href="order.html">Start an order</a></span>'; ul.appendChild(li0);
              }
              q.data.forEach(function (r) {
                var li = document.createElement('li'), a = document.createElement('span'), b = document.createElement('span');
                a.textContent = r.ref + ' · ' + (LBL[r.kind] || r.kind) + (r.service ? ' · ' + r.service : '') +
                  (r.booking_date ? ' · ' + r.booking_date + ' ' + (r.booking_time || '') : '') + ' · ' + fmt(r.created_at);
                a.style.fontWeight = '400';
                b.textContent = r.status.replace('_', ' ');
                b.style.textTransform = 'capitalize';
                li.appendChild(a); li.appendChild(b); ul.appendChild(li);
              });
              wrap.appendChild(ul);
              box.insertBefore(wrap, box.querySelector('.st-links'));
            });
        });
      });
      $('#st-logout').addEventListener('click', function () {
        var b = this; busy(b, true, 'Logging out…');
        sb.auth.signOut().then(function () { location.href = url('login.html'); });
      });
    }
  };
  if (pages[page]) pages[page]();
})();
