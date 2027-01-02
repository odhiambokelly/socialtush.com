/* SocialTush client dashboard (/portal/).
 * All data comes from the "portal" Edge Function, which verifies the signed-in user and only ever returns that
 * user's own records. Payments are confirmed on the server (JamesInvoicing webhook or a recorded payment), never here. */
(function () {
  'use strict';
  var U = window.STUI, h = U.h, clear = U.clear, money = U.money, dt = U.dt, dOnly = U.dOnly, badge = U.badge, toast = U.toast, field = U.field, inp = U.inp, area = U.area, sel = U.sel;
  var cfg = window.SOCIALTUSH_AUTH || {};
  var FN = (cfg.supabaseUrl || '').replace(/\/$/, '') + '/functions/v1/portal';
  var sb = window.supabase.createClient(cfg.supabaseUrl.replace(/\/$/, ''), cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  var view = U.$('#view'), ME = null, OV = null;
  var MAX = 5 * 1024 * 1024, ACCEPT = 'application/pdf,image/png,image/jpeg,image/webp,image/gif';
  var CLIENT_LABELS = { sent: 'Awaiting your response', issued: 'Unpaid', awaiting_client: 'Awaiting your reply' };

  // ------------------------------------------------------------------ API
  function token() {
    return sb.auth.getSession().then(function (r) {
      if (!r.data.session) { location.href = '/login?next=portal/index.html'; throw new Error('Please log in.'); }
      return r.data.session.access_token;
    });
  }
  function handle(res) {
    return res.json().catch(function () { return {}; }).then(function (j) {
      if (!res.ok) { var e = new Error(j.error || ('Request failed (' + res.status + ')')); e.status = res.status; e.code = j.code; throw e; }
      return j;
    });
  }
  function api(action, params) {
    return token().then(function (t) {
      return fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + t }, body: JSON.stringify(Object.assign({ action: action }, params || {})) })
        .then(handle, function () { throw new Error('Could not reach the server. Check your connection.'); });
    });
  }
  function upload(scope, ids, file) {
    if (file.size > MAX) return Promise.reject(new Error(file.name + ' is larger than 5 MB.'));
    if (!/^(application\/pdf|image\/(png|jpeg|webp|gif))$/.test(file.type)) return Promise.reject(new Error(file.name + ': only PDF and images (PNG, JPG, WEBP, GIF) can be uploaded.'));
    return token().then(function (t) {
      var fd = new FormData(); fd.append('action', 'file.upload'); fd.append('scope', scope);
      Object.keys(ids).forEach(function (k) { if (ids[k] != null) fd.append(k, ids[k]); }); fd.append('file', file);
      return fetch(FN, { method: 'POST', headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + t }, body: fd }).then(handle, function () { throw new Error('Upload failed. Check your connection.'); });
    });
  }
  function uploadAll(scope, ids, files) {
    var list = Array.prototype.slice.call(files || []), failed = [];
    return list.reduce(function (p, f) { return p.then(function () { return upload(scope, ids, f).catch(function (e) { failed.push(e.message); }); }); }, Promise.resolve())
      .then(function () { if (failed.length) toast(failed.join(' '), true); return list.length - failed.length; });
  }
  function fileInput() {
    var i = h('input', { type: 'file', multiple: true, accept: ACCEPT, class: 'input' });
    i.addEventListener('change', function () {
      var bad = Array.prototype.filter.call(i.files, function (f) { return f.size > MAX; });
      if (bad.length) { toast(bad.map(function (f) { return f.name; }).join(', ') + ': larger than 5 MB.', true); i.value = ''; }
      if (i.files.length > 5) { toast('Attach up to 5 files at a time.', true); i.value = ''; }
    });
    return i;
  }
  function downloadFile(id) {
    return api('file.download', { id: id }).then(function (r) { var a = h('a', { href: r.url, rel: 'noopener' }); document.body.appendChild(a); a.click(); a.remove(); }, function (e) { toast(e.message, true); });
  }
  function fileList(files) {
    if (!files || !files.length) return h('p', { class: 'muted', text: 'No files.' });
    return h('ul', { class: 'files' }, files.map(function (f) {
      return h('li', null, U.icon(U.I.file), h('span', { class: 'fn' }, h('b', { text: f.file_name }), h('small', { text: U.size(f.size_bytes) + (f.version > 1 ? ' · version ' + f.version : '') + ' · ' + (f.uploader_role === 'admin' ? 'from SocialTush' : 'uploaded by you') + ' · ' + dOnly(f.created_at) })),
        h('button', { class: 'btn sm', type: 'button', onclick: function () { downloadFile(f.id); } }, U.icon(U.I.dl), 'Download'));
    }));
  }

  // ------------------------------------------------------------------ shell
  function setHeader(title, crumb, actions) {
    U.$('#title').textContent = title; U.$('#crumb').textContent = crumb || '';
    var ta = clear(U.$('#top-actions')); U.add(ta, actions || []);
    document.title = title + ' | My SocialTush';
  }
  function back(href, text) { return h('a', { class: 'btn sm', href: href }, U.icon(U.I.back), text); }
  function setNav(id, n) { var el = document.getElementById(id); if (!el) return; el.hidden = !n; el.textContent = n > 99 ? '99+' : String(n || ''); }
  function refreshCounts() {
    return api('overview').then(function (o) {
      OV = o; var c = o.counts;
      setNav('n-quotes', c.quotes_waiting); setNav('n-invoices', c.invoices_unpaid); setNav('n-tickets', c.tickets_reply); setNav('n-unread', c.unread);
      return o;
    }).catch(function () { return OV; });
  }
  var routes = {};
  function go() {
    var parts = (location.hash.replace(/^#\/?/, '') || '').split('/');
    var name = parts[0] || 'home', arg = decodeURIComponent(parts.slice(1).join('/'));
    var navKey = { request: 'requests', run: 'workspace', report: 'workspace' }[name] || name;
    document.querySelectorAll('[data-nav]').forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-nav') === navKey); });
    document.body.classList.remove('nav-open'); U.closeModals();
    clear(view); window.scrollTo(0, 0);
    (routes[name] || routes.home)(arg);
    view.focus({ preventScroll: true });
  }
  function page(load) { var body = h('div'); view.appendChild(body); function run() { U.loading(body); load(body).catch(function (e) { U.failBox(body, e, run); }); } run(); return run; }
  function statusSteps(current) {
    var steps = ['payment_confirmed', 'in_progress', 'awaiting_client_approval', 'completed'];
    var idx = current === 'revision_requested' ? 1 : current === 'completed' ? steps.length : steps.indexOf(current);
    return h('ol', { class: 'steps' }, steps.map(function (s2, i) { return h('li', { class: i < idx ? 'done' : i === idx ? 'now' : '' }, h('span', { class: 'b', text: i < idx ? '✓' : String(i + 1) }), U.label(s2, { awaiting_client_approval: 'Your approval' })); }));
  }
  function progress(done, total) {
    var pct = total ? Math.round(100 * done / total) : 0;
    return h('div', { class: 'prog', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100', title: pct + '% of milestones done' }, h('span', { style: 'width:' + pct + '%' }));
  }

  // ================================================================== 1. OVERVIEW
  routes.home = function () {
    setHeader('Overview', 'Welcome back', [h('a', { class: 'btn primary', href: '#/services' }, U.icon(U.I.plus), 'Request a service')]);
    page(function (body) {
      return refreshCounts().then(function (o) {
        clear(body); var c = o.counts, name = (o.profile.full_name || '').split(' ')[0];
        body.appendChild(h('div', { class: 'hello' }, h('h2', { text: name ? 'Hi ' + name + ',' : 'Hi there,' }), h('p', { class: 'muted', text: 'Here is everything happening with your SocialTush work.' })));
        body.appendChild(h('div', { class: 'grid g-cards' },
          U.card('Open requests', U.num(c.requests_open), 'Waiting for review or a quotation', null, function () { location.hash = '#/requests'; }),
          U.card('Quotations to review', U.num(c.quotes_waiting), c.quotes_waiting ? 'Approve or decline' : 'Nothing waiting', c.quotes_waiting ? '#b7791f' : null, function () { location.hash = '#/quotations'; }),
          U.card('Active projects', U.num(c.projects_active), U.num(c.projects_done) + ' completed', '#0b7f7c', function () { location.hash = '#/projects'; }),
          U.card('Unpaid balance', money(c.balance), U.num(c.invoices_unpaid) + ' unpaid invoice' + (c.invoices_unpaid === 1 ? '' : 's'), c.balance > 0 ? '#c2410c' : null, function () { location.hash = '#/invoices'; }),
          U.card('Support tickets', U.num(c.tickets_open), c.tickets_reply ? c.tickets_reply + ' waiting for your reply' : 'Open tickets', c.tickets_reply ? '#b7791f' : null, function () { location.hash = '#/tickets'; })));
        var todo = [];
        o.quotes.forEach(function (q) { todo.push(h('a', { class: 'todo', href: '#/quotations/' + q.id }, h('b', { text: 'Review quotation ' + q.ref }), h('span', { text: q.title + ' · ' + money(q.total) + (q.expires_at ? ' · expires ' + dOnly(q.expires_at) : '') }))); });
        o.invoices.forEach(function (i) { todo.push(h('a', { class: 'todo', href: '#/invoices/' + i.id }, h('b', { text: 'Pay invoice ' + i.number }), h('span', { text: money(i.balance) + (i.due_date ? ' · due ' + dOnly(i.due_date) : '') }))); });
        var g = h('div', { class: 'grid g-2', style: 'margin-top:16px' });
        g.appendChild(U.panel('Needs your attention', todo.length ? h('div', { class: 'todos' }, todo) : h('div', { class: 'empty' }, h('b', { text: 'You are all caught up' }), 'New quotations and invoices will show here.')));
        g.appendChild(U.panel('Active projects', o.projects.length ? h('div', { class: 'todos' }, o.projects.map(function (p) {
          var m = String(p.milestones || '0/0').split('/');
          return h('a', { class: 'todo', href: '#/projects/' + p.id }, h('b', { text: p.title }), h('span', null, badge(p.status), ' ', p.ref + (p.expected_completion ? ' · expected ' + dOnly(p.expected_completion) : '')), progress(Number(m[0]), Number(m[1])));
        })) : h('div', { class: 'empty' }, h('b', { text: 'No active projects' }), 'Projects start once a quotation is approved and paid.')));
        body.appendChild(g);
        body.appendChild(h('div', { style: 'margin-top:16px' }, U.panel('Recent activity', U.timeline(o.activity.map(function (a) { return { text: a.link && a.link.indexOf('/portal/') === 0 ? h('a', { href: a.link.replace('/portal/', ''), text: a.title }) : a.title, at: a.created_at }; })))));
      });
    });
  };

  // ================================================================== 2. SERVICES  + 3. SUBMIT REQUEST
  var SERVICES = null;
  function loadServices() { return SERVICES ? Promise.resolve(SERVICES) : api('services').then(function (r) { SERVICES = r; return r; }); }
  function priceText(s2) { return s2.price_type === 'fixed' ? money(s2.price) : s2.price_type === 'from' ? 'From ' + money(s2.price) : 'Custom quote'; }
  routes.services = function () {
    setHeader('Services', 'Everything SocialTush can do for you');
    var cat = '';
    var run = page(function (body) {
      return loadServices().then(function (r) {
        clear(body);
        body.appendChild(h('div', { style: 'margin-bottom:16px' }, U.tabs([['', 'All']].concat(r.categories.map(function (c) { return [c.id, c.name]; })), cat, function (k) { cat = k; run(); })));
        var list = r.services.filter(function (s2) { return !cat || s2.category_id === cat; });
        body.appendChild(list.length ? h('div', { class: 'svc-grid' }, list.map(function (s2) {
          var fixed = s2.price_type === 'fixed' && Number(s2.price) > 0;
          return h('div', { class: 'svc', 'data-slug': s2.slug }, h('span', { class: 'cat', text: s2.category }), h('h3', { text: s2.name }), h('p', { text: s2.summary || '' }),
            s2.description ? h('details', null, h('summary', { text: 'What you get' }), h('ul', { class: 'ticks' }, s2.description.split(/\n+/).filter(Boolean).map(function (l) { return h('li', { text: l }); }))) : null,
            h('div', { class: 'svc-f' }, h('span', { class: 'price', text: priceText(s2) })),
            fixed ? h('a', { class: 'btn primary', href: '#/buy/' + s2.slug, text: 'Buy now – ' + priceText(s2) })
              : h('a', { class: 'btn primary', href: '#/request/' + s2.id, text: 'Request this service' }));
        })) : h('div', { class: 'empty' }, h('b', { text: 'No services in this category yet' })));
        body.appendChild(h('div', { class: 'alert', style: 'margin-top:16px' }, 'Every price above is the full price you pay. Need something bigger or not listed? ', h('a', { href: '#/request/other', text: 'Describe what you need' }), ' and we will quote it.'));
      });
    });
  };
  // ---------------------------------------------------------------- Buy now (fixed-price products)
  routes.buy = function (slug) {
    setHeader('Checkout', 'Fixed price, nothing added at checkout', [back('#/services', 'Services')]);
    page(function (body) {
      return loadServices().then(function (r) {
        clear(body);
        var s2 = r.services.filter(function (x) { return x.slug === slug || x.id === slug; })[0];
        if (!s2) { body.appendChild(h('div', { class: 'empty' }, h('b', { text: 'This product is no longer available' }), h('p', null, h('a', { href: '#/services', text: 'See all services' })))); return; }
        if (!(s2.price_type === 'fixed' && Number(s2.price) > 0)) { location.hash = '#/request/' + s2.id; return; }
        var confirmed = !ME || ME.email_confirmed !== false;
        var notes = area({ maxlength: 3000, placeholder: 'Your business name, goals, colours you like, links to your pages, a good time for a call…', style: 'min-height:110px' });
        var site = inp({ type: 'url', maxlength: 300, placeholder: 'https://yourbusiness.com (optional)' });
        var err = h('div', { class: 'err', role: 'alert' });
        var btn = h('button', { class: 'btn primary', type: 'submit', disabled: !confirmed }, 'Place order – ' + money(s2.price));
        var emailBox = confirmed ? null : h('div', { class: 'alert red', style: 'margin-bottom:14px', 'data-email-unconfirmed': '' },
          h('b', { text: 'Confirm your email address to buy. ' }), 'We sent a confirmation link to ' + (ME && ME.email || 'your email') + ' when you signed up. Open it, then come back to this page. ',
          h('button', { class: 'btn sm', type: 'button', text: 'Resend confirmation email', onclick: function () {
            var b2 = this; b2.disabled = true;
            sb.auth.resend({ type: 'signup', email: ME.email }).then(function (x) { if (x.error) throw x.error; toast('Confirmation email sent to ' + ME.email + '.'); }).catch(function (e2) { b2.disabled = false; toast(e2.message || 'Could not send the email. Try again in a minute.', true); });
          } }));
        var form = h('form', { class: 'panel', novalidate: true }, h('div', { class: 'panel-b' },
          emailBox,
          h('div', { class: 'buy-head' }, h('div', null, h('span', { class: 'cat', text: s2.category }), h('h2', { style: 'margin:.2rem 0 .3rem', text: s2.name }), h('p', { class: 'muted', style: 'margin:0', text: s2.summary || '' })),
            h('div', { class: 'buy-price' }, h('b', { text: money(s2.price) }), h('small', { text: 'Full price, USD' }))),
          s2.description ? h('div', { style: 'margin:14px 0' }, h('b', { text: 'What you get' }), h('ul', { class: 'ticks' }, s2.description.split(/\n+/).filter(Boolean).map(function (l) { return h('li', { text: l }); }))) : null,
          field('Anything we should know? (optional)', notes, 'Helps our team start straight after payment.'), field('Your website or page (optional)', site),
          h('p', { class: 'muted small', text: 'After you place the order, your invoice opens. Pay with crypto or card; work starts as soon as the payment is confirmed. You get a receipt by email.' }),
          err, h('div', { class: 'btns' }, btn)));
        form.addEventListener('submit', function (e) {
          e.preventDefault(); err.textContent = '';
          if (!confirmed) { err.textContent = 'Please confirm your email address first.'; return; }
          if (site.value && !/^https?:\/\//i.test(site.value.trim())) { err.textContent = 'The website must start with http:// or https://'; return site.focus(); }
          btn.disabled = true; btn.textContent = 'Placing order…';
          api('buy', { service_id: s2.id, notes: notes.value.trim(), website_url: site.value.trim() }).then(function (o) {
            toast(o.existing ? 'You already have an unpaid order for this. Opening its invoice.' : 'Order placed. Invoice ' + o.invoice_number + ' is ready to pay.');
            refreshCounts(); location.hash = '#/invoices/' + o.invoice_id;
          }).catch(function (e2) { err.textContent = e2.message; btn.disabled = false; btn.textContent = 'Place order – ' + money(s2.price); });
        });
        body.appendChild(form);
      });
    });
  };
  routes.request = function (serviceId) {
    setHeader('Request a service', 'Tell us what you need', [back('#/services', 'Services')]);
    page(function (body) {
      return loadServices().then(function (r) {
        clear(body);
        var f = {
          service: sel([['', 'Choose a service…']].concat(r.services.map(function (s2) { return [s2.id, s2.category + ' — ' + s2.name]; })).concat([['other', 'Something else']]), serviceId || ''),
          other: inp({ maxlength: 100, placeholder: 'e.g. YouTube channel setup' }),
          requirements: area({ maxlength: 5000, required: true, placeholder: 'Your goals, what you want delivered, quantities (e.g. number of articles or pages), anything we should know…', style: 'min-height:140px' }),
          website: inp({ type: 'url', maxlength: 300, placeholder: 'https://yourbusiness.com' }), social: area({ maxlength: 1500, placeholder: 'One link per line, e.g. https://facebook.com/yourpage', style: 'min-height:70px' }),
          country: inp({ maxlength: 80, placeholder: 'e.g. Kenya, or Worldwide' }), audience: inp({ maxlength: 500, placeholder: 'Who are your customers?' }),
          budget: inp({ type: 'number', min: '0', step: '1', placeholder: 'Optional' }), timeline: sel([['', 'Choose…'], ['As soon as possible', 'As soon as possible'], ['Within 1 week', 'Within 1 week'], ['Within 2 weeks', 'Within 2 weeks'], ['Within 1 month', 'Within 1 month'], ['Flexible', 'Flexible']], ''),
          instructions: area({ maxlength: 3000, placeholder: 'Optional', style: 'min-height:70px' }), files: fileInput()
        };
        var otherWrap = field('Which service?', f.other); otherWrap.hidden = f.service.value !== 'other';
        f.service.addEventListener('change', function () { otherWrap.hidden = f.service.value !== 'other'; });
        var err = h('div', { class: 'err', role: 'alert' }), btn = h('button', { class: 'btn primary', type: 'submit', text: 'Send request' });
        var form = h('form', { class: 'panel', novalidate: true }, h('div', { class: 'panel-b' },
          h('div', { class: 'row2' }, field('Service', f.service), otherWrap), field('Your requirements', f.requirements, 'At least 10 characters. The clearer this is, the more accurate your quotation.'),
          h('div', { class: 'row2' }, field('Website (if any)', f.website), field('Target country', f.country)), field('Social media links (if any)', f.social), field('Target audience', f.audience),
          h('div', { class: 'row2' }, field('Budget in USD (optional)', f.budget), field('Preferred timeline', f.timeline)), field('Additional instructions', f.instructions),
          field('Attachments (optional)', f.files, 'Up to 5 files, 5 MB each. PDF and images only (PNG, JPG, WEBP, GIF).'), err, h('div', { class: 'btns' }, btn)));
        form.addEventListener('submit', function (e) {
          e.preventDefault(); err.textContent = '';
          if (!f.service.value) { err.textContent = 'Choose a service.'; return f.service.focus(); }
          if (f.requirements.value.trim().length < 10) { err.textContent = 'Describe your requirements (at least 10 characters).'; return f.requirements.focus(); }
          if (f.website.value && !/^https?:\/\//i.test(f.website.value.trim())) { err.textContent = 'The website must start with http:// or https://'; return f.website.focus(); }
          var socials = f.social.value.split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean);
          if (socials.length > 6) { err.textContent = 'Add up to 6 social media links.'; return; }
          btn.disabled = true; btn.textContent = 'Sending…';
          var data = { service_id: f.service.value === 'other' ? null : f.service.value, service_name: f.service.value === 'other' ? f.other.value.trim() : null, requirements: f.requirements.value.trim(),
            website_url: f.website.value.trim(), social_urls: socials, target_country: f.country.value.trim(), target_audience: f.audience.value.trim(), budget: f.budget.value, timeline: f.timeline.value, instructions: f.instructions.value.trim() };
          api('request.create', { data: data }).then(function (req) {
            return uploadAll('request', { request_id: req.id }, f.files.files).then(function () { toast('Request ' + req.ref + ' sent. We will reply with a quotation.'); location.hash = '#/requests/' + req.id; });
          }).catch(function (e2) { err.textContent = e2.message; btn.disabled = false; btn.textContent = 'Send request'; });
        });
        body.appendChild(form);
      });
    });
  };

  // ================================================================== 4. MY REQUESTS
  routes.requests = function (id) {
    if (id) return requestDetail(id);
    setHeader('My requests', 'Track every service request', [h('a', { class: 'btn primary', href: '#/services' }, U.icon(U.I.plus), 'New request')]);
    var st = '';
    var run = page(function (body) {
      return api('requests', { status: st }).then(function (rows) {
        clear(body);
        body.appendChild(h('div', { style: 'margin-bottom:14px' }, U.tabs([['', 'All'], ['received', 'Received'], ['under_review', 'Under review'], ['quoted', 'Quoted'], ['converted', 'Project started'], ['declined', 'Declined'], ['cancelled', 'Cancelled']], st, function (k) { st = k; run(); })));
        body.appendChild(h('div', { class: 'panel' }, U.table([
          { t: 'Reference', f: function (r) { return h('b', { class: 'mono', text: r.ref }); } }, { t: 'Service', f: function (r) { return r.service_name; } },
          { t: 'Status', f: function (r) { return badge(r.status); } }, { t: 'Quotations', cls: 'num', f: function (r) { return U.num(r.quotations); } }, { t: 'Sent', f: function (r) { return dOnly(r.created_at); } }],
          rows, { onRow: function (r) { location.hash = '#/requests/' + r.id; }, emptyTitle: 'No requests yet', empty: 'Request a service and we will send you a quotation.' })));
      });
    });
  };
  function requestDetail(id) {
    setHeader('Request', 'My requests', [back('#/requests', 'All requests')]);
    var run = page(function (body) {
      return api('request.get', { id: id }).then(function (d) {
        clear(body); var r = d.request;
        setHeader('Request ' + r.ref, 'My requests', [back('#/requests', 'All requests')]);
        var canCancel = ['received', 'under_review', 'quoted'].indexOf(r.status) >= 0, canAttach = ['received', 'under_review', 'quoted'].indexOf(r.status) >= 0;
        var g = h('div', { class: 'grid g-side' });
        g.appendChild(h('div', { class: 'stack' },
          U.panel('Details', U.kv([['Service', r.service_name], ['Category', r.category], ['Status', badge(r.status)], ['Website', r.website_url ? h('a', { href: r.website_url, target: '_blank', rel: 'noopener nofollow', text: r.website_url }) : null],
            ['Social media', (r.social_urls || []).length ? h('div', null, r.social_urls.map(function (u) { return h('div', null, h('a', { href: u, target: '_blank', rel: 'noopener nofollow', text: u })); })) : null],
            ['Target country', r.target_country], ['Target audience', r.target_audience], ['Budget', r.budget != null ? money(r.budget) : null], ['Timeline', r.timeline], ['Sent', dt(r.created_at)]])),
          U.panel('Requirements', h('p', { class: 'pre', text: r.requirements })), r.instructions ? U.panel('Additional instructions', h('p', { class: 'pre', text: r.instructions })) : null));
        var attach = null;
        if (canAttach) {
          var fi = fileInput(); attach = h('div', { style: 'margin-top:10px' }, fi, h('button', { class: 'btn sm', type: 'button', style: 'margin-top:8px', onclick: function () {
            if (!fi.files.length) return toast('Choose a file first.', true);
            uploadAll('request', { request_id: r.id }, fi.files).then(function (n) { if (n) { toast('Uploaded.'); run(); } });
          } }, U.icon(U.I.clip), 'Upload'));
        }
        g.appendChild(h('div', { class: 'stack' },
          d.project ? U.panel('Project', h('a', { class: 'btn primary', href: '#/projects/' + d.project.id, text: 'Open project ' + d.project.ref })) : null,
          U.panel('Quotations', d.quotations.length ? h('div', { class: 'todos' }, d.quotations.map(function (q) {
            return h('a', { class: 'todo', href: '#/quotations/' + q.id }, h('b', { text: q.ref + (q.version > 1 ? ' v' + q.version : '') }), h('span', null, badge(q.status, CLIENT_LABELS), ' ', money(q.total)));
          })) : h('p', { class: 'muted', text: r.status === 'cancelled' || r.status === 'declined' ? 'No quotation.' : 'We are preparing your quotation. You will get an email when it is ready.' })),
          U.panel('Files', [fileList(d.files), attach]),
          canCancel ? h('button', { class: 'btn danger', type: 'button', text: 'Cancel this request', onclick: function () {
            U.modal({ title: 'Cancel request ' + r.ref + '?', body: h('p', { text: 'We will stop working on this request. Any quotation that is waiting will be withdrawn.' }), submit: 'Cancel request', danger: true,
              onSubmit: function () { return api('request.cancel', { id: r.id }); } }).then(function (ok) { if (ok) { toast('Request cancelled.'); run(); } });
          } }) : null));
        body.appendChild(g);
      });
    });
  }

  // ================================================================== 5. QUOTATIONS
  routes.quotations = function (id) {
    if (id) return quoteDetail(id);
    setHeader('Quotations', 'Prices and scope we prepared for you');
    var st = '';
    var run = page(function (body) {
      return api('quotes', { status: st }).then(function (rows) {
        clear(body);
        body.appendChild(h('div', { style: 'margin-bottom:14px' }, U.tabs([['', 'All'], ['sent', 'Waiting for you'], ['approved', 'Approved'], ['declined', 'Declined'], ['expired', 'Expired']], st, function (k) { st = k; run(); })));
        body.appendChild(h('div', { class: 'panel' }, U.table([
          { t: 'Quotation', f: function (q) { return h('div', { class: 'who' }, h('b', { text: q.title }), h('span', { class: 'mono', text: q.ref + (q.version > 1 ? ' · v' + q.version : '') })); } },
          { t: 'Total', cls: 'num', f: function (q) { return money(q.total); } }, { t: 'Status', f: function (q) { return badge(q.status, CLIENT_LABELS); } },
          { t: 'Valid until', f: function (q) { return q.expires_at ? dOnly(q.expires_at) : '—'; } }, { t: 'Request', f: function (q) { return q.request_ref || '—'; } }],
          rows, { onRow: function (q) { location.hash = '#/quotations/' + q.id; }, emptyTitle: 'No quotations yet', empty: 'When we quote one of your requests it appears here.' })));
      });
    });
  };
  function quoteDetail(id) {
    setHeader('Quotation', 'Quotations', [back('#/quotations', 'All quotations')]);
    var run = page(function (body) {
      return api('quote.get', { id: id }).then(function (d) {
        clear(body); var q = d.quotation;
        setHeader('Quotation ' + q.ref + (q.version > 1 ? ' (v' + q.version + ')' : ''), 'Quotations', [back('#/quotations', 'All quotations')]);
        if (q.status === 'sent') {
          body.appendChild(h('div', { class: 'alert amber decision' }, h('div', null, h('b', { text: 'Please review this quotation.' }), ' It is valid until ' + dOnly(q.expires_at) + '. Once you approve, we issue the invoice and start as soon as it is paid in full.'),
            h('div', { class: 'btns' },
              h('button', { class: 'btn primary', type: 'button', onclick: function () { respond('approve'); } }, U.icon(U.I.check), 'Approve ' + money(q.total)),
              h('button', { class: 'btn', type: 'button', text: 'Decline', onclick: function () { respond('decline'); } }))));
        } else if (q.status === 'approved') {
          body.appendChild(h('div', { class: 'alert green' }, 'You approved this quotation on ' + dt(q.responded_at) + '. The agreed scope below is locked and cannot change. ',
            d.invoices.length ? h('a', { href: '#/invoices/' + d.invoices[0].id, text: 'View invoice ' + d.invoices[0].number }) : null, d.project ? [' · ', h('a', { href: '#/projects/' + d.project.id, text: 'Open project ' + d.project.ref })] : null));
        } else if (q.status === 'superseded') {
          body.appendChild(h('div', { class: 'alert', text: 'A newer version of this quotation replaced this one. See the version list below.' }));
        }
        function respond(dec) {
          var note = area({ maxlength: 1000, placeholder: dec === 'approve' ? 'Optional message' : 'Optional: tell us why, so we can adjust it' });
          U.modal({ title: dec === 'approve' ? 'Approve quotation ' + q.ref + '?' : 'Decline quotation ' + q.ref + '?',
            body: [h('p', { text: dec === 'approve' ? 'You agree to the scope and the total of ' + money(q.total) + '. An invoice for the full amount will be issued right away.' : 'We will not start this work. You can still ask us for an updated quotation.' }), field('Message', note)],
            submit: dec === 'approve' ? 'Approve and get invoice' : 'Decline', danger: dec === 'decline',
            onSubmit: function () { return api('quote.respond', { id: q.id, decision: dec, note: note.value }); } }).then(function (r) {
            if (!r) return;
            if (dec === 'approve' && r.invoice_id) { toast('Approved. Your invoice is ready.'); location.hash = '#/invoices/' + r.invoice_id; } else { toast('Quotation declined.'); run(); }
            refreshCounts();
          });
        }
        var g = h('div', { class: 'grid g-side' });
        g.appendChild(h('div', { class: 'stack' },
          U.panel(q.title, [h('div', { class: 'section-title', text: 'Scope of work' }), h('p', { class: 'pre', text: q.scope }), q.deliverables ? [h('div', { class: 'section-title', text: 'Deliverables' }), h('p', { class: 'pre', text: q.deliverables })] : null]),
          U.panel('Price', [U.itemsTable(q.items), h('div', { class: 'totals' }, h('div', null, h('span', { text: 'Subtotal' }), h('span', { text: money(q.subtotal) })),
            Number(q.discount) ? h('div', null, h('span', { text: 'Discount' }), h('span', { text: '−' + money(q.discount) })) : null, h('div', { class: 'grand' }, h('span', { text: 'Total (USD)' }), h('span', { text: money(q.total) })))])));
        g.appendChild(h('div', { class: 'stack' },
          U.panel('Summary', U.kv([['Status', badge(q.status, CLIENT_LABELS)], ['Reference', h('span', { class: 'mono', text: q.ref })], ['Version', 'v' + q.version], ['Estimated delivery', q.estimated_delivery ? dOnly(q.estimated_delivery) : null],
            ['Valid until', q.expires_at ? dOnly(q.expires_at) : null], ['Sent', dt(q.sent_at)], ['Request', d.request ? h('a', { href: '#/requests/' + d.request.id, text: d.request.ref }) : null], ['Your note', q.client_note]])),
          d.history.length > 1 ? U.panel('Versions', h('div', { class: 'todos' }, d.history.map(function (x) { return h('a', { class: 'todo' + (x.id === q.id ? ' on' : ''), href: '#/quotations/' + x.id }, h('b', { text: 'Version ' + x.version }), h('span', null, badge(x.status, CLIENT_LABELS), ' ', money(x.total))); }))) : null,
          h('a', { class: 'btn', href: '#/tickets/new?category=billing', text: 'Questions about this quotation?' })));
        body.appendChild(g);
      });
    });
  }

  // ================================================================== 6 + 7. PROJECTS, PROGRESS AND MILESTONES
  routes.projects = function (id) {
    if (id) return projectDetail(id);
    setHeader('Projects', 'Follow the progress of your work');
    var st = 'active';
    var run = page(function (body) {
      return api('projects', { status: st }).then(function (rows) {
        clear(body);
        body.appendChild(h('div', { style: 'margin-bottom:14px' }, U.tabs([['active', 'Active'], ['completed', 'Completed'], ['', 'All']], st, function (k) { st = k; run(); })));
        body.appendChild(rows.length ? h('div', { class: 'proj-grid' }, rows.map(function (p) {
          var m = String(p.milestones || '0/0').split('/');
          return h('a', { class: 'proj', href: '#/projects/' + p.id }, h('div', { class: 'proj-h' }, h('span', { class: 'mono', text: p.ref }), badge(p.status)), h('h3', { text: p.title }), h('p', { class: 'muted', text: p.category }),
            progress(Number(m[0]), Number(m[1])), h('small', { class: 'muted', text: m[1] !== '0' ? m[0] + ' of ' + m[1] + ' milestones done' : 'Milestones will appear here' }),
            h('div', { class: 'proj-f' }, h('span', { text: p.expected_completion ? 'Expected ' + dOnly(p.expected_completion) : 'Started ' + dOnly(p.start_date || p.created_at) }), h('b', { text: money(p.agreed_amount) })));
        })) : h('div', { class: 'panel' }, h('div', { class: 'empty' }, h('b', { text: st === 'active' ? 'No active projects' : 'No projects' }), 'A project starts automatically once you approve a quotation and the invoice is paid.')));
      });
    });
  };
  function projectDetail(id) {
    setHeader('Project', 'Projects', [back('#/projects', 'All projects')]);
    var run = page(function (body) {
      return api('project.get', { id: id }).then(function (d) {
        clear(body); var p = d.project;
        setHeader(p.title, 'Project ' + p.ref, [back('#/projects', 'All projects')]);
        var done = d.milestones.filter(function (m) { return m.status === 'done'; }).length;
        if (p.status === 'awaiting_client_approval') {
          body.appendChild(h('div', { class: 'alert amber decision' }, h('div', null, h('b', { text: 'Your delivery is ready.' }), ' Download the files below, then approve the delivery or ask for changes.'),
            h('div', { class: 'btns' }, h('button', { class: 'btn primary', type: 'button', onclick: approve }, U.icon(U.I.check), 'Approve delivery'), h('button', { class: 'btn', type: 'button', text: 'Request a revision', onclick: function () { revisionModal(); } }))));
        }
        function approve() {
          U.modal({ title: 'Approve the delivery?', body: h('p', { text: 'This marks project ' + p.ref + ' as completed. Your files stay available here.' }), submit: 'Approve and complete',
            onSubmit: function () { return api('project.approve', { id: p.id }); } }).then(function (ok) { if (ok) { toast('Thank you! The project is completed.'); run(); } });
        }
        function revisionModal(delivId) {
          var dsel = sel([['', 'The whole project']].concat(d.deliverables.map(function (x) { return [x.id, x.title + ' (v' + x.current_version + ')']; })), delivId || '');
          var det = area({ maxlength: 5000, placeholder: 'What should we change? Be as specific as you can.', style: 'min-height:120px' }), fi = fileInput();
          U.modal({ title: 'Request a revision', wide: true, body: [field('What needs changing', dsel), field('Details', det, 'At least 10 characters.'), field('Attachments (optional)', fi, 'Screenshots or marked-up PDFs, 5 MB each.')], submit: 'Send revision request',
            onSubmit: function () {
              if (det.value.trim().length < 10) return Promise.reject(new Error('Describe the changes (at least 10 characters).'));
              return api('revision.create', { project_id: p.id, deliverable_id: dsel.value || null, details: det.value.trim() }).then(function (rv) { return uploadAll('revision', { revision_id: rv.id }, fi.files); });
            } }).then(function (ok) { if (ok) { toast('Revision requested. We will update you here.'); run(); } });
        }
        body.appendChild(h('div', { class: 'panel', style: 'margin-bottom:16px' }, h('div', { class: 'panel-b' }, statusSteps(p.status),
          h('div', { class: 'prog-row' }, progress(done, d.milestones.length), h('span', { class: 'muted', text: d.milestones.length ? done + ' of ' + d.milestones.length + ' milestones done' : 'No milestones yet' })))));
        var canRevise = ['in_progress', 'awaiting_client_approval', 'revision_requested', 'payment_confirmed'].indexOf(p.status) >= 0;
        var g = h('div', { class: 'grid g-side' });
        g.appendChild(h('div', { class: 'stack' },
          U.panel('Milestones', d.milestones.length ? h('ul', { class: 'ms' }, d.milestones.map(function (m) {
            return h('li', { class: m.status }, h('span', { class: 'b', text: m.status === 'done' ? '✓' : '' }), h('div', null, h('b', { text: m.title }), m.description ? h('p', { class: 'muted pre', text: m.description }) : null,
              h('small', { class: 'muted', text: U.label(m.status) + (m.due_date ? ' · due ' + dOnly(m.due_date) : '') + (m.completed_at ? ' · done ' + dOnly(m.completed_at) : '') })));
          })) : h('p', { class: 'muted', text: 'We will add the milestones for your project here.' })),
          U.panel('Deliverables', d.deliverables.length ? h('div', { class: 'stack' }, d.deliverables.map(function (x) {
            return h('div', { class: 'deliv' }, h('div', { class: 'deliv-h' }, h('div', null, h('b', { text: x.title }), x.description ? h('p', { class: 'muted', text: x.description }) : null), h('span', { class: 'badge blue', text: 'v' + x.current_version })),
              fileList((x.files || []).slice().reverse()), canRevise ? h('button', { class: 'btn sm', type: 'button', text: 'Request changes to this', onclick: function () { revisionModal(x.id); } }) : null);
          })) : h('p', { class: 'muted', text: 'Completed work will be uploaded here for you to download.' })),
          U.panel('Progress updates', U.timeline(d.updates.map(function (u) { return { text: u.body, at: u.created_at }; })))));
        g.appendChild(h('div', { class: 'stack' },
          U.panel('Project details', U.kv([['Reference', h('span', { class: 'mono', text: p.ref })], ['Status', badge(p.status)], ['Service', p.category], ['Agreed amount', money(p.agreed_amount)], ['Payment', badge(p.payment_status)],
            ['Start date', p.start_date ? dOnly(p.start_date) : null], ['Expected completion', p.expected_completion ? dOnly(p.expected_completion) : null], ['Completed', p.completed_at ? dt(p.completed_at) : null]])),
          d.quotation && d.quotation.accepted_snapshot ? U.panel('Agreed scope', [h('p', { class: 'pre', text: d.quotation.accepted_snapshot.scope }), h('a', { href: '#/quotations/' + d.quotation.id, text: 'View approved quotation ' + d.quotation.ref })]) : (p.description ? U.panel('Description', h('p', { class: 'pre', text: p.description })) : null),
          U.panel('Revisions', [d.revisions.length ? h('div', { class: 'todos' }, d.revisions.map(function (r) {
            return h('div', { class: 'todo' }, h('span', null, badge(r.status), ' ', dOnly(r.created_at)), h('p', { class: 'pre', text: r.details }), r.admin_response ? h('p', { class: 'reply', text: 'SocialTush: ' + r.admin_response }) : null, r.files && r.files.length ? fileList(r.files) : null);
          })) : h('p', { class: 'muted', text: 'No revision requests.' }), canRevise ? h('button', { class: 'btn sm', type: 'button', style: 'margin-top:10px', text: 'Request a revision', onclick: function () { revisionModal(); } }) : null]),
          U.panel('Invoices', d.invoices.length ? h('div', { class: 'todos' }, d.invoices.map(function (i) { return h('a', { class: 'todo', href: '#/invoices/' + i.id }, h('b', { text: i.number }), h('span', null, badge(i.status), ' ', money(i.total))); })) : h('p', { class: 'muted', text: 'No invoices.' })),
          h('a', { class: 'btn', href: '#/tickets/new?category=project&project=' + p.id, text: 'Ask a question about this project' })));
        body.appendChild(g);
      });
    });
  }

  // ================================================================== 8. INVOICES AND PAYMENTS
  routes.invoices = function (id) {
    if (id) return invoiceDetail(id);
    setHeader('Invoices & payments', 'Your invoices, receipts and payment history');
    var tab = 'outstanding';
    var run = page(function (body) {
      var p = tab === 'history' ? api('payments') : api('invoices', { status: tab === 'all' ? '' : tab });
      return Promise.all([p, refreshCounts()]).then(function (res) {
        clear(body); var rows = res[0], c = res[1].counts;
        body.appendChild(h('div', { class: 'grid g-cards', style: 'margin-bottom:16px' }, U.card('Unpaid balance', money(c.balance), U.num(c.invoices_unpaid) + ' unpaid invoice' + (c.invoices_unpaid === 1 ? '' : 's'), c.balance > 0 ? '#c2410c' : '#137a46')));
        body.appendChild(h('div', { style: 'margin-bottom:14px' }, U.tabs([['outstanding', 'Unpaid'], ['paid', 'Paid'], ['all', 'All invoices'], ['history', 'Payment history']], tab, function (k) { tab = k; run(); })));
        if (tab === 'history') {
          body.appendChild(h('div', { class: 'panel' }, U.table([
            { t: 'Date', f: function (x) { return dt(x.paid_at); } }, { t: 'Description', f: function (x) { return x.invoice_number ? h('a', { href: '#/invoices/' + x.invoice_id, text: 'Invoice ' + x.invoice_number }) : (x.description || '—'); } },
            { t: 'Method', f: function (x) { return U.label(x.method); } }, { t: 'Reference', f: function (x) { return h('span', { class: 'mono', text: x.reference }); } },
            { t: 'Amount', cls: 'num', f: function (x) { return money(x.amount, x.currency); } }, { t: 'Status', f: function (x) { return Number(x.refunded) > 0 && x.status !== 'refunded' ? h('span', null, badge('succeeded'), ' ', money(x.refunded) + ' refunded') : badge(x.status); } }],
            rows, { emptyTitle: 'No payments yet' })));
          return;
        }
        body.appendChild(h('div', { class: 'panel' }, U.table([
          { t: 'Invoice', f: function (i) { return h('b', { class: 'mono', text: i.number }); } }, { t: 'Issued', f: function (i) { return dOnly(i.issued_at); } },
          { t: 'Total', cls: 'num', f: function (i) { return money(i.total); } }, { t: 'Balance', cls: 'num', f: function (i) { return Number(i.balance) > 0 ? h('b', { text: money(i.balance) }) : money(0); } },
          { t: 'Status', f: function (i) { return badge(i.status); } }, { t: 'Due', f: function (i) { return i.status === 'issued' || i.status === 'partially_paid' ? dOnly(i.due_date) : '—'; } }],
          rows, { onRow: function (i) { location.hash = '#/invoices/' + i.id; }, emptyTitle: tab === 'outstanding' ? 'Nothing to pay' : 'No invoices', empty: tab === 'outstanding' ? 'You have no unpaid invoices.' : '' })));
      });
    });
  };
  function pdf(id, kind) {
    toast('Preparing your PDF…');
    return api('invoice.pdf', { id: id, kind: kind }).then(function (r) { U.downloadBase64(r.file_name, r.base64, r.mime); }, function (e) { toast(e.message, true); });
  }
  function invoiceDetail(id) {
    setHeader('Invoice', 'Invoices & payments', [back('#/invoices', 'All invoices')]);
    var run = page(function (body) {
      return api('invoice.get', { id: id }).then(function (d) {
        clear(body); var i = d.invoice, open = (i.status === 'issued' || i.status === 'partially_paid') && Number(i.balance) > 0;
        setHeader('Invoice ' + i.number, 'Invoices & payments', [back('#/invoices', 'All invoices'),
          h('button', { class: 'btn', type: 'button', onclick: function () { pdf(i.id, 'invoice'); } }, U.icon(U.I.dl), 'PDF'),
          Number(i.amount_paid) > 0 ? h('a', { class: 'btn', href: '#/documents' }, U.icon(U.I.dl), 'Payment receipts') : null]);
        if (open) {
          var payBox = h('div', { class: 'paybox' }, h('div', null, h('div', { class: 'k', text: 'Amount due' }), h('div', { class: 'v', text: money(i.balance) }), h('small', { class: 'muted', text: 'Due ' + dOnly(i.due_date) })),
            h('div', { class: 'btns' },
              h('button', { class: 'btn primary', type: 'button', onclick: function () { pay(false, this); } }, U.icon(U.I.btc), 'Pay with crypto'),
              h('button', { class: 'btn primary alt', type: 'button', onclick: function () { pay(true, this); } }, U.icon(U.I.card), 'Pay with card')),
            h('p', { class: 'muted small', text: 'Payments are processed securely by JamesInvoicing. Your invoice is marked paid automatically once the payment is confirmed (crypto needs network confirmations, usually 10–60 minutes).' }));
          body.appendChild(payBox);
        } else if (i.status === 'paid') {
          body.appendChild(h('div', { class: 'alert green', text: 'Paid in full on ' + dt(i.paid_at) + '. Thank you!' }));
        } else if (i.status === 'void') {
          body.appendChild(h('div', { class: 'alert', text: 'This invoice was cancelled' + (i.void_reason ? ': ' + i.void_reason : '.') + ' You do not need to pay it.' }));
        }
        if (d.checkout && d.checkout.status === 'detected') body.appendChild(h('div', { class: 'alert blue', text: 'We can see your payment on the network. It will be confirmed automatically, there is nothing else to do.' }));
        function pay(card, btn) {
          btn.disabled = true; var old = btn.innerHTML; btn.textContent = 'Opening payment page…';
          var w = window.open('', '_blank');
          api('invoice.pay', { id: i.id }).then(function (r) {
            var url = card ? r.card_url : r.pay_url;
            if (w) { w.opener = null; w.location.href = url; } else location.href = url;
            btn.disabled = false; btn.innerHTML = old;
            toast('The payment page opened in a new tab. Come back here after paying.');
          }, function (e) { if (w) w.close(); btn.disabled = false; btn.innerHTML = old; toast(e.message, true); });
        }
        var g = h('div', { class: 'grid g-side' });
        g.appendChild(h('div', { class: 'stack' },
          U.panel('Items', [U.itemsTable(i.items), h('div', { class: 'totals' },
            h('div', null, h('span', { text: 'Subtotal' }), h('span', { text: money(i.subtotal) })), Number(i.discount) ? h('div', null, h('span', { text: 'Discount' }), h('span', { text: '−' + money(i.discount) })) : null,
            h('div', { class: 'grand' }, h('span', { text: 'Total (USD)' }), h('span', { text: money(i.total) })),
            Number(i.credit_total) ? h('div', null, h('span', { text: 'Credit notes' }), h('span', { text: '−' + money(i.credit_total) })) : null,
            Number(i.amount_paid) ? h('div', null, h('span', { text: 'Paid' }), h('span', { text: '−' + money(i.amount_paid) })) : null,
            Number(i.refund_total) ? h('div', null, h('span', { text: 'Refunded to you' }), h('span', { text: money(i.refund_total) })) : null,
            h('div', { class: 'grand' }, h('span', { text: 'Balance' }), h('span', { text: money(i.balance) }))), i.notes ? h('p', { class: 'muted pre', style: 'margin-top:12px', text: i.notes }) : null]),
          U.panel('Payments', d.payments.length ? U.table([{ t: 'Date', f: function (x) { return dt(x.paid_at); } }, { t: 'Method', f: function (x) { return U.label(x.method); } }, { t: 'Reference', f: function (x) { return h('span', { class: 'mono', text: x.reference }); } }, { t: 'Amount', cls: 'num', f: function (x) { return money(x.amount); } }, { t: 'Status', f: function (x) { return badge(x.status); } }], d.payments) : h('p', { class: 'muted', text: 'No payments yet.' })),
          d.credit_notes.length ? U.panel('Credit notes', U.table([{ t: 'Number', f: function (c2) { return c2.number; } }, { t: 'Date', f: function (c2) { return dOnly(c2.created_at); } }, { t: 'Reason', f: function (c2) { return c2.reason; } }, { t: 'Amount', cls: 'num', f: function (c2) { return money(c2.amount); } }], d.credit_notes)) : null,
          d.refunds.length ? U.panel('Refunds', U.table([{ t: 'Date', f: function (r) { return dOnly(r.created_at); } }, { t: 'Method', f: function (r) { return U.label(r.method); } }, { t: 'Reference', f: function (r) { return r.reference; } }, { t: 'Amount', cls: 'num', f: function (r) { return money(r.amount); } }], d.refunds)) : null));
        g.appendChild(h('div', { class: 'stack' },
          U.panel('Summary', U.kv([['Invoice', h('span', { class: 'mono', text: i.number })], ['Status', badge(i.status)], ['Issued', dt(i.issued_at)], ['Due', i.due_date ? dOnly(i.due_date) : null], ['Paid', i.paid_at ? dt(i.paid_at) : null], ['Currency', 'USD'],
            ['Quotation', d.quotation ? h('a', { href: '#/quotations/' + d.quotation.id, text: d.quotation.ref }) : null], ['Project', d.project ? h('a', { href: '#/projects/' + d.project.id, text: d.project.ref }) : null]])),
          h('a', { class: 'btn', href: '#/tickets/new?category=payment&invoice=' + i.id, text: 'Payment question? Open a ticket' })));
        body.appendChild(g);
      });
    });
  }

  // ================================================================== MY DOCUMENTS (payment receipts and service completion receipts, kept separate)
  function downloadDoc(type, id) {
    return api('document.download', { type: type, id: id }).then(function (r) { var a = h('a', { href: r.url, rel: 'noopener' }); document.body.appendChild(a); a.click(); a.remove(); }, function (e) { toast(e.message, true); });
  }
  routes.documents = function () {
    setHeader('My documents', 'Official SOCIALTUSH receipts and completion documents');
    var run = page(function (body) {
      return api('documents').then(function (d) {
        clear(body);
        var dl = function (type, x) { return x.ready ? h('button', { class: 'btn sm', type: 'button', onclick: function () { downloadDoc(type, x.id); } }, U.icon(U.I.dl), 'PDF') : h('span', { class: 'muted small', text: 'Preparing…' }); };
        body.appendChild(U.panel('A. Payment receipts', [h('p', { class: 'muted', style: 'margin-top:0', text: 'One receipt for every verified payment. Receipts are also emailed to you as a PDF.' }),
          U.table([{ t: 'Receipt no.', f: function (x) { return h('div', { class: 'who' }, h('b', { class: 'mono', text: x.number }), x.replaces ? h('span', { text: 'Corrected copy of ' + x.replaces }) : null); } },
            { t: 'Invoice no.', f: function (x) { return x.invoice_number || '—'; } }, { t: 'Payment date', f: function (x) { return dt(x.paid_at); } },
            { t: 'Service paid for', f: function (x) { return h('span', { class: 'clip', text: x.service }); } }, { t: 'Amount paid', cls: 'num', f: function (x) { return money(x.amount, x.currency); } },
            { t: 'Status', f: function (x) { return h('span', null, badge('paid'), Number(x.refunded) > 0 ? h('small', { class: 'muted', text: ' ' + money(x.refunded) + ' refunded' }) : null, x.balance_after > 0 ? h('small', { class: 'muted', text: ' · ' + money(x.balance_after) + ' still due' }) : null); } },
            { t: '', f: function (x) { return dl('receipt', x); } }], d.receipts, { emptyTitle: 'No payment receipts yet', empty: 'A receipt is created automatically as soon as a payment is verified.' })]));
        body.appendChild(h('div', { style: 'margin-top:16px' }, U.panel('B. Service completion receipts', [h('p', { class: 'muted', style: 'margin-top:0', text: 'Issued by SocialTush when a project is completed and delivered. This is a separate document from your payment receipts.' }),
          U.table([{ t: 'Completion ref.', f: function (x) { return h('div', { class: 'who' }, h('b', { class: 'mono', text: x.number }), x.replaces ? h('span', { text: 'Corrected copy of ' + x.replaces }) : null); } },
            { t: 'Invoice no.', f: function (x) { return x.invoice_number || '—'; } }, { t: 'Project / service', f: function (x) { return h('div', { class: 'who' }, h('b', { text: x.service }), h('span', { text: x.project_ref || '' })); } },
            { t: 'Completion date', f: function (x) { return dOnly(x.completed_on); } }, { t: 'Status', f: function (x) { return h('span', null, badge('completed'), ' ', h('small', { class: 'muted', text: x.delivery_status })); } },
            { t: '', f: function (x) { return dl('completion', x); } }], d.completions, { emptyTitle: 'No completion receipts yet', empty: 'You receive one when SocialTush confirms a project is completed.' })])));
        if (d.receipts.some(function (x) { return !x.ready; }) || d.completions.some(function (x) { return !x.ready; })) setTimeout(function () { if (location.hash === '#/documents') run(); }, 6000);
      });
    });
  };

  // ================================================================== 9. DELIVERABLES   10. REVISIONS
  routes.files = function () {
    setHeader('Deliverables', 'All completed work, ready to download');
    page(function (body) {
      return api('deliverables').then(function (rows) {
        clear(body);
        if (!rows.length) { body.appendChild(h('div', { class: 'panel' }, h('div', { class: 'empty' }, h('b', { text: 'No files yet' }), 'When we upload completed work for your projects it will be here.'))); return; }
        var byProject = {}; rows.forEach(function (d) { (byProject[d.project_id] = byProject[d.project_id] || { ref: d.project_ref, title: d.project_title, items: [] }).items.push(d); });
        Object.keys(byProject).forEach(function (pid) {
          var g = byProject[pid];
          body.appendChild(h('div', { style: 'margin-bottom:16px' }, U.panel(g.title + ' · ' + g.ref, h('div', { class: 'stack' }, g.items.map(function (d) {
            var files = (d.files || []).slice().reverse();
            return h('div', { class: 'deliv' }, h('div', { class: 'deliv-h' }, h('b', { text: d.title }), h('span', { class: 'badge blue', text: 'Latest: v' + d.current_version })), fileList(files.slice(0, 1)),
              files.length > 1 ? h('details', null, h('summary', { text: 'Earlier versions (' + (files.length - 1) + ')' }), fileList(files.slice(1))) : null);
          })), h('a', { class: 'btn sm', href: '#/projects/' + pid, text: 'Open project' }))));
        });
      });
    });
  };
  routes.revisions = function () {
    setHeader('Revisions', 'Changes you asked for');
    page(function (body) {
      return api('revisions').then(function (rows) {
        clear(body);
        body.appendChild(h('div', { class: 'panel' }, U.table([
          { t: 'Project', f: function (r) { return h('a', { href: '#/projects/' + r.project_id, text: r.project_title + ' · ' + r.project_ref }); } }, { t: 'Request', f: function (r) { return h('span', { class: 'clip', text: (r.deliverable ? '[' + r.deliverable + '] ' : '') + r.details }); } },
          { t: 'Status', f: function (r) { return badge(r.status); } }, { t: 'Our response', f: function (r) { return r.admin_response || '—'; } }, { t: 'Sent', f: function (r) { return dOnly(r.created_at); } }],
          rows, { emptyTitle: 'No revision requests', empty: 'You can request changes from a project page while the work is in progress or awaiting your approval.' })));
      });
    });
  };

  // ================================================================== 11. SUPPORT TICKETS
  var CATS = [['general', 'General question'], ['billing', 'Billing'], ['payment', 'Payment problem'], ['project', 'Project'], ['technical', 'Technical issue'], ['account', 'Account'], ['affiliate', 'Affiliate programme'], ['other', 'Other']];
  routes.tickets = function (arg) {
    var q = arg && arg.indexOf('new') === 0 ? new URLSearchParams(arg.split('?')[1] || '') : null;
    if (q) return newTicket(q);
    if (arg) return ticketDetail(arg);
    setHeader('Support', 'We usually reply within a few hours', [h('a', { class: 'btn primary', href: '#/tickets/new' }, U.icon(U.I.plus), 'New ticket')]);
    var st = 'open_all';
    var run = page(function (body) {
      return api('tickets', { status: st }).then(function (rows) {
        clear(body);
        body.appendChild(h('div', { style: 'margin-bottom:14px' }, U.tabs([['open_all', 'Open'], ['resolved', 'Resolved'], ['closed', 'Closed'], ['', 'All']], st, function (k) { st = k; run(); })));
        body.appendChild(h('div', { class: 'panel' }, U.table([
          { t: 'Ticket', f: function (t) { return h('div', { class: 'who' }, h('b', { text: t.subject }), h('span', { class: 'mono', text: t.ref + ' · ' + U.label(t.category) })); } },
          { t: 'Status', f: function (t) { return badge(t.status, CLIENT_LABELS); } }, { t: 'Messages', cls: 'num', f: function (t) { return U.num(t.messages); } }, { t: 'Updated', f: function (t) { return U.ago(t.updated_at); } }],
          rows, { onRow: function (t) { location.hash = '#/tickets/' + t.id; }, emptyTitle: 'No tickets', empty: 'Need help? Open a ticket and we will reply here and by email.' })));
      });
    });
  };
  function newTicket(q) {
    setHeader('New support ticket', 'Support', [back('#/tickets', 'All tickets')]);
    page(function (body) {
      return Promise.all([api('projects', { status: '' }), api('invoices', { status: '' })]).then(function (res) {
        clear(body);
        var f = { category: sel(CATS, q.get('category') || 'general'), subject: inp({ maxlength: 140, required: true }), project: sel([['', 'None']].concat(res[0].map(function (p) { return [p.id, p.ref + ' · ' + p.title]; })), q.get('project') || ''),
          invoice: sel([['', 'None']].concat(res[1].map(function (i) { return [i.id, i.number + ' · ' + money(i.total)]; })), q.get('invoice') || ''), message: area({ maxlength: 5000, style: 'min-height:150px', placeholder: 'Explain the problem. Include any error messages and what you expected to happen.' }), files: fileInput() };
        var err = h('div', { class: 'err', role: 'alert' }), btn = h('button', { class: 'btn primary', type: 'submit', text: 'Open ticket' });
        var form = h('form', { class: 'panel', novalidate: true }, h('div', { class: 'panel-b' }, h('div', { class: 'row2' }, field('Category', f.category), field('Subject', f.subject)),
          h('div', { class: 'row2' }, field('Related project', f.project), field('Related invoice', f.invoice)), field('Message', f.message), field('Attachments (optional)', f.files, 'Up to 5 files, 5 MB each, PDF or images.'), err, h('div', { class: 'btns' }, btn)));
        form.addEventListener('submit', function (e) {
          e.preventDefault(); err.textContent = '';
          if (f.subject.value.trim().length < 3) { err.textContent = 'Add a short subject.'; return f.subject.focus(); }
          if (f.message.value.trim().length < 10) { err.textContent = 'Describe the problem (at least 10 characters).'; return f.message.focus(); }
          btn.disabled = true; btn.textContent = 'Sending…';
          api('ticket.create', { data: { category: f.category.value, subject: f.subject.value.trim(), message: f.message.value.trim(), project_id: f.project.value || null, invoice_id: f.invoice.value || null } }).then(function (r) {
            return uploadAll('ticket', { ticket_id: r.ticket.id, message_id: r.message_id }, f.files.files).then(function () { toast('Ticket ' + r.ticket.ref + ' opened.'); location.hash = '#/tickets/' + r.ticket.id; });
          }).catch(function (e2) { err.textContent = e2.message; btn.disabled = false; btn.textContent = 'Open ticket'; });
        });
        body.appendChild(form);
      });
    });
  }
  function ticketDetail(id) {
    setHeader('Ticket', 'Support', [back('#/tickets', 'All tickets')]);
    var run = page(function (body) {
      return api('ticket.get', { id: id }).then(function (d) {
        clear(body); var t = d.ticket;
        setHeader(t.subject, 'Ticket ' + t.ref, [back('#/tickets', 'All tickets'), t.status !== 'closed' ? h('button', { class: 'btn', type: 'button', text: 'Close ticket', onclick: function () {
          U.modal({ title: 'Close this ticket?', body: h('p', { text: 'Close it if your problem is solved. You can always open a new ticket.' }), submit: 'Close ticket', onSubmit: function () { return api('ticket.close', { id: t.id }); } })
            .then(function (ok) { if (ok) { toast('Ticket closed.'); run(); refreshCounts(); } });
        } }) : null]);
        var filesByMsg = {}; d.files.forEach(function (f) { (filesByMsg[f.message_id || 0] = filesByMsg[f.message_id || 0] || []).push(f); });
        var thread = h('div', { class: 'thread' }, d.messages.map(function (m) {
          return h('div', { class: 'msg ' + (m.author_role === 'admin' ? 'them' : 'me') }, h('div', { class: 'meta', text: (m.author_role === 'admin' ? 'SocialTush support' : 'You') + ' · ' + dt(m.created_at) }), h('div', { class: 'pre', text: m.body }), filesByMsg[m.id] ? fileList(filesByMsg[m.id]) : null);
        }));
        var g = h('div', { class: 'grid g-side' });
        var replyBox = null;
        if (t.status !== 'closed') {
          var ta = area({ maxlength: 5000, placeholder: 'Write a reply…', style: 'min-height:110px' }), fi = fileInput(), btn = h('button', { class: 'btn primary', type: 'submit' }, U.icon(U.I.send), 'Send reply');
          replyBox = h('form', { class: 'panel', novalidate: true }, h('div', { class: 'panel-b' }, field('Reply', ta), field('Attachments (optional)', fi), h('div', { class: 'btns' }, btn)));
          replyBox.addEventListener('submit', function (e) {
            e.preventDefault(); if (!ta.value.trim()) return toast('Write a message.', true);
            btn.disabled = true;
            api('ticket.reply', { id: t.id, body: ta.value.trim() }).then(function (r) { return uploadAll('ticket', { ticket_id: t.id, message_id: r.message_id }, fi.files); })
              .then(function () { toast('Reply sent.'); run(); refreshCounts(); }, function (e2) { btn.disabled = false; toast(e2.message, true); });
          });
        } else replyBox = h('div', { class: 'alert', text: 'This ticket is closed. Open a new ticket if you need more help.' });
        g.appendChild(h('div', { class: 'stack' }, U.panel('Conversation', thread), replyBox));
        g.appendChild(h('div', { class: 'stack' }, U.panel('Ticket', U.kv([['Reference', h('span', { class: 'mono', text: t.ref })], ['Status', badge(t.status, CLIENT_LABELS)], ['Category', U.label(t.category)], ['Opened', dt(t.created_at)],
          ['Project', d.project ? h('a', { href: '#/projects/' + d.project.id, text: d.project.ref }) : null], ['Invoice', d.invoice ? h('a', { href: '#/invoices/' + d.invoice.id, text: d.invoice.number }) : null]]))));
        body.appendChild(g);
      });
    });
  }

  // ================================================================== 12. NOTIFICATIONS
  routes.notifications = function () {
    setHeader('Notifications', 'Updates about your account and work');
    page(function (body) {
      return api('notifications', { mark_read: true }).then(function (rows) {
        clear(body); setNav('n-unread', 0);
        body.appendChild(rows.length ? h('div', { class: 'panel' }, h('ul', { class: 'notes' }, rows.map(function (n) {
          var link = n.link && n.link.indexOf('/portal/') === 0 ? n.link.replace('/portal/', '') : null;
          return h('li', { class: n.read ? '' : 'unread' }, h('div', { class: 'meta' }, h('span', { class: 'badge', text: U.label(n.kind, { report: 'Report', ranking: 'Rankings', monitor: 'Monitoring', payment: 'Payment', activation: 'Subscription', expiry: 'Subscription', security: 'Security', announcement: 'Announcement', request: 'Request', quotation: 'Quotation', invoice: 'Invoice', project: 'Project', deliverable: 'Files', revision: 'Revision', ticket: 'Support', security: 'Security', info: 'Info', announcement: 'Announcement', renewal: 'Renewal', maintenance: 'Maintenance' }) }), h('span', { text: dt(n.created_at) })),
            h('b', { text: n.title }), h('p', { class: 'pre', text: n.body }), link ? h('a', { class: 'btn sm', href: link, text: 'Open' }) : null);
        }))) : h('div', { class: 'panel' }, h('div', { class: 'empty' }, h('b', { text: 'No notifications yet' }))));
      });
    });
  };

  // ================================================================== 13. AFFILIATE
  routes.affiliate = function () {
    setHeader('Affiliate programme', 'Earn commission on clients you refer');
    var run = page(function (body) {
      return api('affiliate.get').then(function (d) {
        clear(body); var a = d.affiliate, rate = Number(d.rate || 15);
        if (!a) {
          body.appendChild(U.panel('Earn ' + rate + '% commission', [h('p', { text: 'Share your personal link. When someone signs up through it and pays their first invoice, you earn ' + rate + '% of that payment.' }),
            h('ul', { class: 'rules' }, h('li', { text: 'Commission is earned on the referred client’s first paid invoice, once the payment is verified.' }), h('li', { text: 'Referring yourself or existing clients does not count. Suspicious referrals are reviewed before approval.' }),
              h('li', { text: 'Approved commissions can be paid out once they reach ' + money(d.min_payout) + ' (M-Pesa, PayPal or bank).' })),
            d.enabled ? h('button', { class: 'btn primary', type: 'button', text: 'Join and get my link', onclick: function () { api('affiliate.join').then(function () { toast('Welcome to the affiliate programme!'); run(); }, function (e) { toast(e.message, true); }); } })
              : h('div', { class: 'alert', text: 'The programme is closed for new members at the moment.' })]));
          return;
        }
        var link = location.origin + '/signup?ref=' + a.code;
        if (a.status === 'suspended') body.appendChild(h('div', { class: 'alert red', text: 'Your affiliate account is suspended' + (a.status_reason ? ': ' + a.status_reason : '.') + ' Open a support ticket if you have questions.' }));
        var linkInp = inp({ value: link, readonly: true, 'aria-label': 'Your referral link' });
        body.appendChild(U.panel('Your referral link', h('div', { class: 'copyrow' }, linkInp, h('button', { class: 'btn primary', type: 'button', onclick: function () {
          (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(function () { toast('Link copied.'); }, function () { linkInp.select(); document.execCommand('copy'); toast('Link copied.'); });
        } }, U.icon(U.I.copy), 'Copy'))));
        var t = d.totals, qualified = d.referrals.filter(function (r) { return r.status === 'qualified'; }).length;
        body.appendChild(h('div', { class: 'grid g-cards', style: 'margin:16px 0' }, U.card('Registered referrals', U.num(d.referrals.length)), U.card('Paid referrals', U.num(qualified)),
          U.card('Pending', money(t.pending), 'Waiting for approval', '#b7791f'), U.card('Approved', money(t.approved), 'Ready to request', '#0b7f7c'), U.card('Paid to you', money(t.paid), null, '#137a46')));
        var det = area({ maxlength: 500, value: a.payout_details || '', placeholder: 'e.g. M-Pesa 0712 345 678 (Jane Doe), or PayPal you@example.com', style: 'min-height:60px' });
        var pending = d.payouts.some(function (p) { return p.status === 'requested'; });
        body.appendChild(U.panel('Request a payout', [h('p', { class: 'muted', text: 'Minimum payout ' + money(d.min_payout) + '. You can request ' + money(t.approved) + ' now.' + (pending ? ' You already have a request waiting.' : '') }), field('Where should we send your money?', det),
          h('button', { class: 'btn primary', type: 'button', disabled: pending || Number(t.approved) < Number(d.min_payout) || a.status !== 'active', text: 'Request ' + money(t.approved), onclick: function () {
            api('payout.request', { details: det.value }).then(function () { toast('Payout requested.'); run(); }, function (e) { toast(e.message, true); });
          } })]));
        var g = h('div', { class: 'grid g-2', style: 'margin-top:16px' });
        g.appendChild(U.panel('Commission history', U.table([{ t: 'Date', f: function (c2) { return dOnly(c2.created_at); } }, { t: 'Payment', cls: 'num', f: function (c2) { return money(c2.base_amount); } }, { t: 'Rate', cls: 'num', f: function (c2) { return c2.rate + '%'; } }, { t: 'Commission', cls: 'num', f: function (c2) { return money(c2.amount); } }, { t: 'Status', f: function (c2) { return h('span', null, badge(c2.status), c2.payout_id && c2.status === 'approved' ? ' (payout requested)' : ''); } }], d.commissions, { emptyTitle: 'No commissions yet' })));
        g.appendChild(U.panel('Referrals', U.table([{ t: 'Client', f: function (r) { return r.client; } }, { t: 'Status', f: function (r) { return badge(r.status); } }, { t: 'Joined', f: function (r) { return dOnly(r.created_at); } }], d.referrals, { emptyTitle: 'No referrals yet', empty: 'Share your link to start earning.' })));
        body.appendChild(g);
        if (d.payouts.length) body.appendChild(h('div', { style: 'margin-top:16px' }, U.panel('Payouts', U.table([{ t: 'Requested', f: function (p) { return dOnly(p.requested_at); } }, { t: 'Amount', cls: 'num', f: function (p) { return money(p.amount); } }, { t: 'Status', f: function (p) { return badge(p.status); } }, { t: 'Reference', f: function (p) { return p.reference || p.note || '—'; } }], d.payouts))));
      });
    });
  };

  // ================================================================== 14. PROFILE   15. SECURITY
  routes.profile = function () {
    setHeader('Profile', 'Your personal information');
    page(function (body) {
      return api('profile.get').then(function (p) {
        clear(body);
        var f = { full_name: inp({ value: p.full_name || '', maxlength: 120, autocomplete: 'name' }), phone: inp({ value: p.phone || '', maxlength: 40, autocomplete: 'tel' }), country: inp({ value: p.country || '', maxlength: 60, autocomplete: 'country-name' }), company: inp({ value: p.company || '', maxlength: 120, autocomplete: 'organization' }) };
        var btn = h('button', { class: 'btn primary', type: 'submit', text: 'Save changes' });
        var form = h('form', { class: 'panel', novalidate: true }, h('div', { class: 'panel-b' }, field('Email', inp({ value: p.email, disabled: true }), 'To change your email address, open a support ticket.'),
          h('div', { class: 'row2' }, field('Full name', f.full_name), field('Phone', f.phone)), h('div', { class: 'row2' }, field('Country', f.country), field('Company / business', f.company)), h('div', { class: 'btns' }, btn)));
        form.addEventListener('submit', function (e) {
          e.preventDefault(); btn.disabled = true;
          api('profile.update', { data: { full_name: f.full_name.value, phone: f.phone.value, country: f.country.value, company: f.company.value } }).then(function () { toast('Profile saved.'); btn.disabled = false; U.$('#who').textContent = f.full_name.value || ME.email; }, function (e2) { toast(e2.message, true); btn.disabled = false; });
        });
        body.appendChild(form);
        body.appendChild(h('p', { class: 'muted', style: 'margin-top:12px', text: 'Client since ' + dOnly(p.created_at) + '.' }));
      });
    });
  };
  routes.security = function () {
    setHeader('Security & account', 'Password, sign-in history and your data');
    page(function (body) {
      return api('profile.get').then(function (p) {
        clear(body);
        var cur = inp({ type: 'password', autocomplete: 'current-password' }), n1 = inp({ type: 'password', autocomplete: 'new-password', minlength: 8 }), n2 = inp({ type: 'password', autocomplete: 'new-password' });
        var btn = h('button', { class: 'btn primary', type: 'submit', text: 'Change password' });
        var pwForm = h('form', { novalidate: true }, field('Current password', cur), h('div', { class: 'row2' }, field('New password', n1, 'At least 8 characters with letters and numbers.'), field('Repeat new password', n2)), h('div', { class: 'btns' }, btn));
        pwForm.addEventListener('submit', function (e) {
          e.preventDefault();
          if (n1.value !== n2.value) return toast('The new passwords do not match.', true);
          if (n1.value.length < 8 || !/[A-Za-z]/.test(n1.value) || !/\d/.test(n1.value)) return toast('Use at least 8 characters with letters and numbers.', true);
          btn.disabled = true;
          api('security.password', { current_password: cur.value, new_password: n1.value }).then(function () { toast('Password changed. We emailed you a confirmation. Your other devices were signed out.'); sb.auth.signOut({ scope: 'others' }).catch(function () {}); cur.value = n1.value = n2.value = ''; btn.disabled = false; }, function (e2) { toast(e2.message, true); btn.disabled = false; });
        });
        var g = h('div', { class: 'grid g-2' });
        g.appendChild(U.panel('Change password', pwForm));
        g.appendChild(U.panel('Recent sign-ins', p.logins.length ? U.table([{ t: 'When', f: function (l) { return h('span', { class: 'nowrap', text: dt(l.at) }); } }, { t: 'IP address', f: function (l) { return l.ip || '—'; } }, { t: 'Device', f: function (l) { return h('span', { title: l.user_agent || '', text: l.user_agent ? window.STPortal.device(l.user_agent) : '—' }); } }], p.logins) : h('p', { class: 'muted', text: 'No sign-ins recorded yet.' })));
        body.appendChild(g);
        var del = (p.data_requests || []).filter(function (x) { return x.kind === 'deletion' && x.status === 'pending'; })[0];
        body.appendChild(h('div', { class: 'grid g-2', style: 'margin-top:16px' },
          U.panel('Download your data', [h('p', { class: 'muted', text: 'Get a copy of everything we store about you: profile, requests, quotations, projects, invoices, payments, tickets, notifications, websites, saved results and SEO reports, as one JSON file.' }),
            h('button', { class: 'btn', type: 'button', onclick: function () { Promise.all([api('data.export'), window.STPortal.exportExtra ? window.STPortal.exportExtra() : null]).then(function (x) { var d = Object.assign({}, x[0], { account_tools: x[1] }); U.download('socialtush-my-data-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(d, null, 2), 'application/json'); toast('Your data was downloaded.'); }, function (e) { toast(e.message, true); }); } }, U.icon(U.I.dl), 'Download my data')]),
          U.panel('Delete my account', del ? h('div', { class: 'alert amber', text: 'Your deletion request from ' + dOnly(del.created_at) + ' is being processed. We will confirm by email.' }) : [h('p', { class: 'muted', text: 'We will delete your account and personal data. Invoices and payment records are kept as the law requires.' }),
            h('button', { class: 'btn danger', type: 'button', text: 'Request account deletion', onclick: function () {
              var note = area({ maxlength: 1000, placeholder: 'Optional: tell us why' });
              U.modal({ title: 'Request account deletion?', body: [h('p', { text: 'Open projects and unpaid invoices are reviewed first. This cannot be undone once processed.' }), field('Reason', note)], submit: 'Send deletion request', danger: true,
                onSubmit: function () { return api('data.delete_request', { note: note.value }); } }).then(function (ok) { if (ok) { toast('Deletion request sent.'); routes.security(); } });
            } })])));
      });
    });
  };

  // the account screens (account-hub.js) plug in here
  window.STPortal = { sb: sb, api: api, routes: routes, page: page, setHeader: setHeader, back: back, refreshCounts: refreshCounts, view: function () { return view; }, me: function () { return ME; }, exportExtra: null };

  // ------------------------------------------------------------------ boot
  function gate(title, text, actions) {
    var box = clear(U.$('#gate .box'));
    box.appendChild(h('img', { src: '/assets/images/400_640c7883f383c.png', alt: '' })); box.appendChild(h('h1', { text: title })); box.appendChild(h('p', { text: text }));
    box.appendChild(h('div', { class: 'btns', style: 'justify-content:center' }, actions));
  }
  U.$('#menu').addEventListener('click', function () { document.body.classList.toggle('nav-open'); });
  U.$('#scrim').addEventListener('click', function () { document.body.classList.remove('nav-open'); });
  U.$('#logout').addEventListener('click', function () { sb.auth.signOut({ scope: 'local' }).then(function () { location.href = '/login'; }); });
  var themeBtn = U.$('#theme');
  function syncTheme() { themeBtn.textContent = document.documentElement.getAttribute('data-theme') === 'dark' ? 'Light mode' : 'Dark mode'; }
  themeBtn.addEventListener('click', function () {
    var dark = document.documentElement.getAttribute('data-theme') !== 'dark';
    if (dark) document.documentElement.setAttribute('data-theme', 'dark'); else document.documentElement.removeAttribute('data-theme');
    try { localStorage.setItem('st-admin-theme', dark ? 'dark' : 'light'); } catch (e) {}
    syncTheme();
  });
  syncTheme();

  function attachReferral() {
    var code = null; try { code = localStorage.getItem('st-ref'); } catch (e) {}
    if (!code || !/^[A-Z0-9]{6,12}$/i.test(code)) return;
    api('referral.attach', { code: code }).then(function () { try { localStorage.removeItem('st-ref'); } catch (e) {} }, function () {});
  }
  // "Buy now" from the public pages: remember the product while the visitor logs in or signs up
  try { if (/^#\/buy\/[a-z0-9-]{2,80}$/.test(location.hash)) localStorage.setItem('st-buy-next', location.hash); } catch (e) {}
  function resumeBuy() {
    var nx = null; try { nx = localStorage.getItem('st-buy-next'); localStorage.removeItem('st-buy-next'); } catch (e) {}
    if (nx && /^#\/buy\/[a-z0-9-]{2,80}$/.test(nx) && (!location.hash || location.hash === '#/' || location.hash === '#')) location.hash = nx;
  }
  sb.auth.getSession().then(function (r) {
    if (!r.data.session) return gate('Log in to your dashboard', 'Sign in to manage your requests, projects, invoices and support tickets.', [h('a', { class: 'btn primary', href: '/login?next=portal/index.html', text: 'Log in' }), h('a', { class: 'btn', href: '/signup', text: 'Create an account' })]);
    return sb.auth.mfa.getAuthenticatorAssuranceLevel().then(function (l) {
      if (l.data && l.data.nextLevel === 'aal2' && l.data.currentLevel !== 'aal2') { location.replace('/login?next=portal/index.html'); return; }
      return enter();
    });
  });
  function enter() {
    return api('whoami').then(function (me) {
      ME = me;
      if (me.status !== 'active') return gate('Account ' + (me.status || 'unavailable'), me.status === 'suspended' ? 'Your account is suspended. Contact support@socialtush.com for help.' : 'Your account is not active.', [h('a', { class: 'btn', href: 'mailto:support@socialtush.com', text: 'Email support' })]);
      U.$('#who').textContent = me.email; if (me.role) U.$('#admin-link').hidden = false;
      U.$('#gate').hidden = true; U.$('#app').hidden = false;
      attachReferral(); refreshCounts(); resumeBuy();
      window.addEventListener('hashchange', go); go();
    }, function (e) {
      if (e.status === 401) gate('Session expired', 'Please log in again.', [h('a', { class: 'btn primary', href: '/login?next=portal/index.html', text: 'Log in' })]);
      else gate('Could not load', e.message, [h('button', { class: 'btn primary', type: 'button', text: 'Try again', onclick: function () { location.reload(); } })]);
    });
  }
})();
