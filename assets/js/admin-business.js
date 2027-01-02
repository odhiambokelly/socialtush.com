/* SocialTush Control Centre: business operations (services, requests, quotations, projects, deliverables,
 * invoices, payments, credit notes, refunds, support tickets, affiliates, business analytics).
 * Talks to the "portal" Edge Function ("admin.*" actions). The server checks the administrator role on every
 * request; money corrections and catalogue changes are superadmin-only on the server, refunds need the password again. */
(function () {
  'use strict';
  var A = window.STAdmin, U = window.STUI;
  if (!A || !U) return;
  var h = U.h, clear = U.clear, money = U.money, dt = U.dt, dOnly = U.dOnly, badge = U.badge, toast = U.toast, field = U.field, inp = U.inp, area = U.area, sel = U.sel, view = A.view, routes = A.routes;
  var cfg = window.SOCIALTUSH_AUTH || {};
  var FN = (cfg.supabaseUrl || '').replace(/\/$/, '') + '/functions/v1/portal';
  var ADMIN_LABELS = { sent: 'Sent (waiting for customer)', issued: 'Issued (unpaid)', awaiting_client: 'Waiting for customer', awaiting_support: 'Needs reply', awaiting_client_approval: 'Awaiting client approval', converted: 'Converted to project', flagged: 'Flagged' };
  var b = function (s) { return badge(s, ADMIN_LABELS); };

  function token() { return A.sb.auth.getSession().then(function (r) { if (!r.data.session) { location.href = '/login?next=admin/index.html'; throw new Error('Please log in.'); } return r.data.session.access_token; }); }
  function handle(res) { return res.json().catch(function () { return {}; }).then(function (j) { if (!res.ok) { var e = new Error(j.error || ('Request failed (' + res.status + ')')); e.status = res.status; e.code = j.code; throw e; } return j; }); }
  function api(action, params) {
    return token().then(function (t) {
      return fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + t }, body: JSON.stringify(Object.assign({ action: action }, params || {})) })
        .then(handle, function () { throw new Error('Could not reach the server. Check your connection.'); });
    });
  }
  function upload(fields, file) {
    if (file.size > 5 * 1024 * 1024) return Promise.reject(new Error(file.name + ' is larger than 5 MB.'));
    return token().then(function (t) {
      var fd = new FormData(); fd.append('action', 'file.upload'); fd.append('as', 'admin');
      Object.keys(fields).forEach(function (k) { if (fields[k] != null) fd.append(k, fields[k]); }); fd.append('file', file);
      return fetch(FN, { method: 'POST', headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + t }, body: fd }).then(handle);
    });
  }
  function adminApi(action, params) {   // the existing admin-api (settings)
    return token().then(function (t) {
      return fetch((cfg.supabaseUrl || '').replace(/\/$/, '') + '/functions/v1/admin-api', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + t }, body: JSON.stringify(Object.assign({ action: action }, params || {})) }).then(handle);
    });
  }
  function fileInput(multiple) { return h('input', { type: 'file', multiple: !!multiple, accept: 'application/pdf,image/png,image/jpeg,image/webp,image/gif', class: 'input' }); }
  function downloadFile(id) { return api('file.download', { id: id }).then(function (r) { var a = h('a', { href: r.url, rel: 'noopener' }); document.body.appendChild(a); a.click(); a.remove(); }, function (e) { toast(e.message, true); }); }
  function fileList(files) {
    if (!files || !files.length) return h('p', { class: 'muted', text: 'No files.' });
    return h('ul', { class: 'files' }, files.map(function (f) {
      return h('li', null, U.icon(U.I.file), h('span', { class: 'fn' }, h('b', { text: f.file_name }), h('small', { text: U.size(f.size_bytes) + (f.version > 1 ? ' · v' + f.version : '') + ' · ' + (f.uploader_role === 'admin' ? 'SocialTush' : 'client') + ' · ' + dt(f.created_at) + ' · ' + U.num(f.downloads) + ' download' + (f.downloads === 1 ? '' : 's') })),
        h('button', { class: 'btn sm', type: 'button', onclick: function () { downloadFile(f.id); } }, U.icon(U.I.dl), 'Download'));
    }));
  }
  function page(load) { var body = h('div'); view.appendChild(body); function run() { U.loading(body); load(body).catch(function (e) { U.failBox(body, e, run); }); } run(); return run; }
  function back(href, text) { return h('a', { class: 'btn sm', href: href }, U.icon(U.I.back), text); }
  function who(c) { return c ? h('div', { class: 'who' }, h('b', { text: c.full_name || c.email }), h('span', { text: c.email })) : '—'; }
  function superOnly() { if (!A.isSuper()) { toast('Only the superadmin can do this.', true); return false; } return true; }
  function pdf(id, kind) { toast('Preparing PDF…'); return api('invoice.pdf', { id: id, kind: kind }).then(function (r) { U.downloadBase64(r.file_name, r.base64, r.mime); }, function (e) { toast(e.message, true); }); }

  // ================================================================== SERVICE CATALOGUE
  routes.services = function () {
    A.setHeader('Services', 'Business · catalogue', [h('button', { class: 'btn primary', type: 'button', onclick: function () { if (superOnly()) serviceEdit(null, cats, run); } }, U.icon(U.I.plus), 'New service')]);
    var cats = [], st = 'all';
    var run = page(function (body) {
      return api('admin.services').then(function (r) {
        clear(body); cats = r.categories;
        var rows = r.services.filter(function (s) { return st === 'all' ? s.status !== 'archived' : s.status === st; });
        body.appendChild(h('div', { style: 'margin-bottom:14px' }, U.tabs([['all', 'Active'], ['published', 'Published'], ['draft', 'Draft'], ['unpublished', 'Unpublished'], ['archived', 'Archived']], st, function (k) { st = k; run(); })));
        body.appendChild(h('div', { class: 'panel' }, U.table([
          { t: 'Service', f: function (s) { return h('div', { class: 'who' }, h('b', { text: s.name }), h('span', { text: s.category + ' · /' + s.slug })); } },
          { t: 'Price', f: function (s) { return s.price_type === 'quote' ? 'Custom quote' : (s.price_type === 'from' ? 'From ' : '') + money(s.price); } },
          { t: 'Status', f: function (s) { return b(s.status); } }, { t: 'Requests', cls: 'num', f: function (s) { return U.num(s.requests); } },
          { t: '', f: function (s) {
            var acts = [h('button', { class: 'btn sm', type: 'button', text: 'Edit', onclick: function () { if (superOnly()) serviceEdit(s, cats, run); } })];
            var setSt = function (to, lbl, cls) { return h('button', { class: 'btn sm ' + (cls || ''), type: 'button', text: lbl, onclick: function () { if (!superOnly()) return; api('admin.service.status', { id: s.id, status: to }).then(function () { toast(s.name + ': ' + U.label(to) + '.'); run(); }, function (e) { toast(e.message, true); }); } }); };
            if (s.status !== 'published') acts.push(setSt('published', 'Publish', 'primary'));
            if (s.status === 'published') acts.push(setSt('unpublished', 'Unpublish'));
            if (s.status !== 'archived') acts.push(setSt('archived', 'Archive', 'danger'));
            return h('div', { class: 'btns' }, acts);
          } }], rows, { emptyTitle: 'No services', empty: 'Create your first service with “New service”.' })));
        body.appendChild(h('p', { class: 'muted', style: 'margin-top:10px', text: 'Only published services appear in the customer dashboard. Archived services stay on old requests but can no longer be requested. Prices here are shown to clients; every request can still get its own custom quotation.' }));
      });
    });
  };
  function serviceEdit(s, cats, done) {
    s = s || { name: '', category: (cats[0] || {}).name || '', summary: '', description: '', price_type: 'quote', price: '', delivery_days: '', status: 'draft', sort: 0 };
    var dl = h('datalist', { id: 'cat-list' }, cats.map(function (c) { return h('option', { value: c.name }); }));
    var f = { name: inp({ value: s.name, maxlength: 100 }), category: inp({ value: s.category, maxlength: 60, list: 'cat-list' }), summary: area({ value: s.summary || '', maxlength: 300 }), description: area({ value: s.description || '', maxlength: 5000, style: 'min-height:120px' }),
      price_type: sel([['quote', 'Custom quote (no price shown)'], ['fixed', 'Fixed price'], ['from', 'Starting price (“From”)']], s.price_type), price: inp({ type: 'number', min: '0', step: '0.01', value: s.price == null ? '' : s.price }),
      delivery: inp({ type: 'number', min: '1', max: '365', value: s.delivery_days || '' }), status: sel([['draft', 'Draft'], ['published', 'Published'], ['unpublished', 'Unpublished'], ['archived', 'Archived']], s.status), sort: inp({ type: 'number', value: s.sort || 0 }) };
    U.modal({ title: s.id ? 'Edit service' : 'New service', wide: true, submit: 'Save service',
      body: [dl, h('div', { class: 'row2' }, field('Name', f.name), field('Category', f.category, 'Pick one or type a new category.')), field('Short summary', f.summary, 'Shown on the service card.'), field('Full description', f.description),
        h('div', { class: 'row2' }, field('Pricing', f.price_type), field('Price (USD)', f.price)), h('div', { class: 'row2' }, field('Typical delivery (days)', f.delivery), field('Status', f.status)), field('Sort order', f.sort)],
      onSubmit: function () { return api('admin.service.save', { data: { id: s.id, name: f.name.value, category: f.category.value, summary: f.summary.value, description: f.description.value, price_type: f.price_type.value, price: f.price.value, delivery_days: f.delivery.value, status: f.status.value, sort: f.sort.value } }); }
    }).then(function (r) { if (r) { toast('Service saved.'); done(); } });
  }

  // ================================================================== SERVICE REQUESTS
  routes.requests = function (id) {
    if (id) return requestDetail(id);
    A.setHeader('Service requests', 'Business · incoming work');
    var st = '', q = '';
    var run = page(function (body) {
      return api('admin.requests', { status: st, search: q }).then(function (rows) {
        clear(body);
        body.appendChild(h('div', { class: 'btns', style: 'margin-bottom:14px;justify-content:space-between' }, U.tabs([['', 'All'], ['received', 'New'], ['under_review', 'Under review'], ['quoted', 'Quoted'], ['approved', 'Approved'], ['converted', 'Projects'], ['declined', 'Declined'], ['cancelled', 'Cancelled']], st, function (k) { st = k; run(); }),
          U.searchBox(q, 'Search reference, service or client', function (v) { q = v; run(); })));
        body.appendChild(h('div', { class: 'panel' }, U.table([
          { t: 'Reference', f: function (r) { return h('b', { class: 'mono', text: r.ref }); } }, { t: 'Customer', f: function (r) { return who(r.client); } }, { t: 'Service', f: function (r) { return r.service_name; } },
          { t: 'Budget', cls: 'num', f: function (r) { return r.budget != null ? money(r.budget) : '—'; } }, { t: 'Status', f: function (r) { return b(r.status); } }, { t: 'Received', f: function (r) { return U.ago(r.created_at); } }],
          rows, { onRow: function (r) { location.hash = '#/requests/' + r.id; }, emptyTitle: 'No requests', empty: 'Requests clients send from their dashboard appear here.' })));
      });
    });
  };
  function requestDetail(id) {
    A.setHeader('Request', 'Service requests', [back('#/requests', 'All requests')]);
    var run = page(function (body) {
      return api('admin.request.get', { id: id }).then(function (d) {
        clear(body); var r = d.request, c = d.client;
        A.setHeader('Request ' + r.ref, 'Service requests', [back('#/requests', 'All requests'),
          ['approved', 'converted', 'cancelled'].indexOf(r.status) < 0 ? h('button', { class: 'btn primary', type: 'button', onclick: function () { quoteEdit({ request_id: r.id, title: r.service_name, scope: '' }, function (q2) { location.hash = '#/quotations/' + q2.id; }); } }, U.icon(U.I.plus), 'Create quotation') : null]);
        var setStatus = function (to, lbl, cls) { return h('button', { class: 'btn ' + (cls || ''), type: 'button', text: lbl, onclick: function () { api('admin.request.update', { id: r.id, status: to }).then(function () { toast('Request ' + U.label(to).toLowerCase() + '.'); run(); }, function (e) { toast(e.message, true); }); } }); };
        var note = area({ maxlength: 2000, value: r.admin_note || '', placeholder: 'Only administrators see this note.' });
        var g = h('div', { class: 'grid g-side' });
        g.appendChild(h('div', { class: 'stack' },
          U.panel('Request', U.kv([['Service', r.service_name], ['Category', r.category], ['Status', b(r.status)], ['Website', r.website_url ? h('a', { href: r.website_url, target: '_blank', rel: 'noopener nofollow', text: r.website_url }) : null],
            ['Social media', (r.social_urls || []).length ? h('div', null, r.social_urls.map(function (u) { return h('div', null, h('a', { href: u, target: '_blank', rel: 'noopener nofollow', text: u })); })) : null],
            ['Target country', r.target_country], ['Target audience', r.target_audience], ['Budget', r.budget != null ? money(r.budget) : null], ['Timeline', r.timeline], ['Received', dt(r.created_at)]])),
          U.panel('Requirements', h('p', { class: 'pre', text: r.requirements })), r.instructions ? U.panel('Additional instructions', h('p', { class: 'pre', text: r.instructions })) : null,
          U.panel('Customer files', fileList(d.files))));
        g.appendChild(h('div', { class: 'stack' },
          U.panel('Customer', [U.kv([['Name', c.full_name], ['Email', c.email], ['Phone', c.phone], ['Country', c.country], ['Company', c.company]]), h('a', { class: 'btn sm', style: 'margin-top:10px', href: '#/client/' + c.id, text: 'Open client profile' })]),
          U.panel('Status', h('div', { class: 'btns' }, r.status === 'received' ? setStatus('under_review', 'Mark under review', 'primary') : null,
            ['received', 'under_review', 'quoted'].indexOf(r.status) >= 0 ? setStatus('declined', 'Decline', 'danger') : null, ['declined', 'cancelled'].indexOf(r.status) >= 0 ? setStatus('under_review', 'Reopen') : null,
            ['approved', 'converted'].indexOf(r.status) >= 0 ? h('span', { class: 'muted', text: 'Status follows the approved quotation and payment.' }) : null)),
          U.panel('Quotations', d.quotations.length ? h('div', { class: 'todos' }, d.quotations.map(function (q2) { return h('a', { class: 'todo', href: '#/quotations/' + q2.id }, h('b', { text: q2.ref + ' v' + q2.version }), h('span', null, b(q2.status), ' ', money(q2.total))); })) : h('p', { class: 'muted', text: 'No quotation yet.' })),
          d.project ? U.panel('Project', h('a', { class: 'btn', href: '#/projects/' + d.project.id, text: 'Open project ' + d.project.ref })) : null,
          U.panel('Internal note', [note, h('button', { class: 'btn sm', type: 'button', style: 'margin-top:8px', text: 'Save note', onclick: function () { api('admin.request.update', { id: r.id, note: note.value }).then(function () { toast('Note saved.'); }, function (e) { toast(e.message, true); }); } })])));
        body.appendChild(g);
      });
    });
  }

  // ================================================================== QUOTATIONS
  function quoteEdit(q, done) {
    q = q || {};
    var pick = !q.id && !q.request_id ? A.clientPicker() : null;
    var f = { title: inp({ value: q.title || '', maxlength: 140 }), scope: area({ value: q.scope || '', maxlength: 8000, style: 'min-height:130px', placeholder: 'What exactly is included (and what is not).' }),
      deliverables: area({ value: q.deliverables || '', maxlength: 5000, placeholder: 'e.g. SEO audit report (PDF), 10 citations list' }), lines: U.linesEditor(q.items),
      discount: inp({ type: 'number', min: '0', step: '0.01', value: q.discount || '' }), delivery: inp({ type: 'date', value: q.estimated_delivery || '' }),
      expires: inp({ type: 'date', value: q.expires_at || new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10) }) };
    return U.modal({ title: q.id ? 'Edit quotation draft' : 'New quotation', wide: true, submit: 'Save draft',
      body: [pick ? field('Customer', pick.el) : null, field('Title', f.title), field('Scope of work', f.scope), field('Deliverables', f.deliverables), h('div', { class: 'section-title', text: 'Price (USD)' }), f.lines.el,
        h('div', { class: 'row2' }, field('Discount (USD)', f.discount), field('Estimated delivery', f.delivery)), field('Valid until', f.expires, 'The customer must approve before this date. Quotations are always in USD (paid with crypto or card through JamesInvoicing).')],
      onSubmit: function () {
        var data = { id: q.id, request_id: q.request_id, title: f.title.value, scope: f.scope.value, deliverables: f.deliverables.value, items: f.lines.get(), discount: f.discount.value, estimated_delivery: f.delivery.value, expires_at: f.expires.value };
        if (pick) { var c = pick.get()[0]; if (!c) return Promise.reject(new Error('Choose a customer.')); data.user_id = c.id; }
        return api('admin.quote.save', { data: data });
      } }).then(function (r) { if (r) { toast('Quotation draft saved. Review it, then press Send.'); done(r); } });
  }
  routes.quotations = function (id) {
    if (id) return quoteDetail(id);
    A.setHeader('Quotations', 'Business · custom quotes', [h('button', { class: 'btn primary', type: 'button', onclick: function () { quoteEdit({}, function (q) { location.hash = '#/quotations/' + q.id; }); } }, U.icon(U.I.plus), 'New quotation')]);
    var st = '';
    var run = page(function (body) {
      return api('admin.quotes', { status: st }).then(function (rows) {
        clear(body);
        body.appendChild(h('div', { style: 'margin-bottom:14px' }, U.tabs([['', 'All'], ['draft', 'Drafts'], ['sent', 'Sent'], ['approved', 'Approved'], ['declined', 'Declined'], ['expired', 'Expired'], ['withdrawn', 'Withdrawn']], st, function (k) { st = k; run(); })));
        body.appendChild(h('div', { class: 'panel' }, U.table([
          { t: 'Quotation', f: function (q) { return h('div', { class: 'who' }, h('b', { text: q.title }), h('span', { class: 'mono', text: q.ref + ' · v' + q.version })); } }, { t: 'Customer', f: function (q) { return who(q.client); } },
          { t: 'Total', cls: 'num', f: function (q) { return money(q.total); } }, { t: 'Status', f: function (q) { return b(q.status); } }, { t: 'Valid until', f: function (q) { return q.expires_at ? dOnly(q.expires_at) : '—'; } }],
          rows, { onRow: function (q) { location.hash = '#/quotations/' + q.id; }, emptyTitle: 'No quotations' })));
      });
    });
  };
  function quoteDetail(id) {
    A.setHeader('Quotation', 'Quotations', [back('#/quotations', 'All quotations')]);
    var run = page(function (body) {
      return api('admin.quote.get', { id: id }).then(function (d) {
        clear(body); var q = d.quotation;
        var act = function (op, lbl, cls, confirmText) {
          return h('button', { class: 'btn ' + (cls || ''), type: 'button', text: lbl, onclick: function () {
            U.modal({ title: lbl + '?', body: h('p', { text: confirmText }), submit: lbl, danger: cls === 'danger', onSubmit: function () { return api('admin.quote.action', { id: q.id, op: op }); } })
              .then(function (r) { if (!r) return; toast('Done.'); if (op === 'revise') location.hash = '#/quotations/' + r.id; else if (op === 'delete') location.hash = '#/quotations'; else run(); });
          } });
        };
        var actions = [back('#/quotations', 'All quotations')];
        if (q.status === 'draft') actions.push(h('button', { class: 'btn', type: 'button', text: 'Edit', onclick: function () { quoteEdit(q, run); } }), act('send', 'Send to client', 'primary', 'The customer gets an email and can approve or decline in their dashboard. A sent quotation can no longer be edited (only revised).'), act('delete', 'Delete draft', 'danger', 'This draft will be deleted.'));
        if (q.status === 'sent') actions.push(act('withdraw', 'Withdraw', 'danger', 'The customer can no longer approve this quotation and is notified.'), act('revise', 'Create revision', '', 'A new draft version is created. When you send it, it replaces this version.'));
        if (['declined', 'expired', 'withdrawn'].indexOf(q.status) >= 0) actions.push(act('revise', 'Create revision', 'primary', 'A new draft version is created from this one.'));
        A.setHeader('Quotation ' + q.ref + ' v' + q.version, 'Quotations', actions);
        if (q.status === 'approved') body.appendChild(h('div', { class: 'alert green', style: 'margin-bottom:16px' }, 'Approved by the customer on ' + dt(q.responded_at) + '. The accepted scope is locked. ', d.invoices.map(function (i) { return h('a', { href: '#/invoices/' + i.id, text: 'Invoice ' + i.number + ' (' + U.label(i.status, ADMIN_LABELS) + ') ' }); }), d.project ? h('a', { href: '#/projects/' + d.project.id, text: ' · Project ' + d.project.ref }) : ' · The project is created automatically when the invoice is paid in full.'));
        var g = h('div', { class: 'grid g-side' });
        g.appendChild(h('div', { class: 'stack' }, U.panel(q.title, [h('div', { class: 'section-title', text: 'Scope' }), h('p', { class: 'pre', text: q.scope }), q.deliverables ? [h('div', { class: 'section-title', text: 'Deliverables' }), h('p', { class: 'pre', text: q.deliverables })] : null]),
          U.panel('Price', [U.itemsTable(q.items), h('div', { class: 'totals' }, h('div', null, h('span', { text: 'Subtotal' }), h('span', { text: money(q.subtotal) })), Number(q.discount) ? h('div', null, h('span', { text: 'Discount' }), h('span', { text: '−' + money(q.discount) })) : null, h('div', { class: 'grand' }, h('span', { text: 'Total' }), h('span', { text: money(q.total) })))])));
        g.appendChild(h('div', { class: 'stack' }, U.panel('Details', U.kv([['Customer', who(d.client)], ['Status', b(q.status)], ['Version', 'v' + q.version], ['Request', d.request ? h('a', { href: '#/requests/' + d.request.id, text: d.request.ref }) : 'None (direct quotation)'],
          ['Estimated delivery', q.estimated_delivery ? dOnly(q.estimated_delivery) : null], ['Valid until', q.expires_at ? dOnly(q.expires_at) : null], ['Sent', dt(q.sent_at)], ['Customer response', q.responded_at ? dt(q.responded_at) : null], ['Customer note', q.client_note]])),
          d.history.length > 1 ? U.panel('Versions', h('div', { class: 'todos' }, d.history.map(function (x) { return h('a', { class: 'todo' + (x.id === q.id ? ' on' : ''), href: '#/quotations/' + x.id }, h('b', { text: 'v' + x.version }), h('span', null, b(x.status), ' ', money(x.total))); }))) : null));
        body.appendChild(g);
      });
    });
  }

  // ================================================================== PROJECTS
  var PSTATUS = [['request_received', 'Request received'], ['under_review', 'Under review'], ['quotation_sent', 'Quotation sent'], ['awaiting_payment', 'Awaiting payment'], ['payment_confirmed', 'Payment confirmed'], ['in_progress', 'In progress'], ['awaiting_client_approval', 'Awaiting client approval'], ['revision_requested', 'Revision requested'], ['completed', 'Completed'], ['cancelled', 'Cancelled']];
  routes.projects = function (id) {
    if (id) return projectDetail(id);
    A.setHeader('Projects', 'Business · delivery', [h('button', { class: 'btn primary', type: 'button', onclick: newProject }, U.icon(U.I.plus), 'New project')]);
    var st = 'active';
    var run = page(function (body) {
      return api('admin.projects', { status: st }).then(function (rows) {
        clear(body);
        body.appendChild(h('div', { style: 'margin-bottom:14px' }, U.tabs([['active', 'Active'], ['payment_confirmed', 'Ready to start'], ['revision_requested', 'Revisions'], ['awaiting_client_approval', 'Awaiting client'], ['completed', 'Completed'], ['cancelled', 'Cancelled'], ['', 'All']], st, function (k) { st = k; run(); })));
        body.appendChild(h('div', { class: 'panel' }, U.table([
          { t: 'Project', f: function (p) { return h('div', { class: 'who' }, h('b', { text: p.title }), h('span', { class: 'mono', text: p.ref + ' · ' + p.category })); } }, { t: 'Customer', f: function (p) { return who(p.client); } },
          { t: 'Status', f: function (p) { return b(p.status); } }, { t: 'Payment', f: function (p) { return b(p.payment_status); } }, { t: 'Milestones', f: function (p) { return p.milestones; } },
          { t: 'Expected', f: function (p) { return p.expected_completion ? dOnly(p.expected_completion) : '—'; } }, { t: 'Amount', cls: 'num', f: function (p) { return money(p.agreed_amount); } }],
          rows, { onRow: function (p) { location.hash = '#/projects/' + p.id; }, emptyTitle: 'No projects', empty: 'Projects are created automatically when an approved quotation is paid in full, or manually with “New project”.' })));
      });
    });
    function newProject() {
      var pick = A.clientPicker();
      var f = { title: inp({ maxlength: 140 }), category: inp({ maxlength: 60, placeholder: 'e.g. SEO' }), description: area({ maxlength: 8000 }), amount: inp({ type: 'number', min: '0', step: '0.01' }),
        pay: sel([['unpaid', 'Unpaid'], ['partially_paid', 'Part paid'], ['paid', 'Paid']], 'unpaid'), start: inp({ type: 'date', value: new Date().toISOString().slice(0, 10) }), end: inp({ type: 'date' }), status: sel(PSTATUS, 'in_progress') };
      U.modal({ title: 'New project', wide: true, submit: 'Create project', body: [field('Customer', pick.el), h('div', { class: 'row2' }, field('Title', f.title), field('Service category', f.category)), field('Description', f.description),
        h('div', { class: 'row2' }, field('Agreed amount (USD)', f.amount), field('Payment status', f.pay, 'For manual projects. Invoices you issue track the real payments.')), h('div', { class: 'row2' }, field('Start date', f.start), field('Expected completion', f.end)), field('Status', f.status)],
        onSubmit: function () { var c = pick.get()[0]; if (!c) return Promise.reject(new Error('Choose a customer.')); return api('admin.project.save', { data: { user_id: c.id, title: f.title.value, category: f.category.value, description: f.description.value, agreed_amount: f.amount.value, payment_status: f.pay.value, start_date: f.start.value, expected_completion: f.end.value, status: f.status.value } }); }
      }).then(function (p) { if (p) { toast('Project ' + p.ref + ' created.'); location.hash = '#/projects/' + p.id; } });
    }
  };
  function projectDetail(id) {
    A.setHeader('Project', 'Projects', [back('#/projects', 'All projects')]);
    var run = page(function (body) {
      return api('admin.project.get', { id: id }).then(function (d) {
        clear(body); var p = d.project;
        A.setHeader(p.title, 'Project ' + p.ref, [back('#/projects', 'All projects'), h('button', { class: 'btn', type: 'button', text: 'Edit details', onclick: editProject }),
          h('a', { class: 'btn', href: '#/invoices/new?client=' + p.user_id + '&project=' + p.id, text: 'New invoice' }),
          p.status === 'completed' ? h('button', { class: 'btn primary', type: 'button', text: 'Service completion receipt', onclick: function () { newCompletion(p.id, function () { location.hash = '#/documents/completions'; }); } }) : null]);
        function editProject() {
          var f = { title: inp({ value: p.title, maxlength: 140 }), category: inp({ value: p.category, maxlength: 60 }), description: area({ value: p.description || '', maxlength: 8000 }), start: inp({ type: 'date', value: p.start_date || '' }), end: inp({ type: 'date', value: p.expected_completion || '' }),
            amount: inp({ type: 'number', min: '0', step: '0.01', value: p.agreed_amount, disabled: !!p.quotation_id }), pay: sel([['unpaid', 'Unpaid'], ['partially_paid', 'Part paid'], ['paid', 'Paid'], ['refunded', 'Refunded']], p.payment_status, { disabled: !!p.quotation_id }) };
          U.modal({ title: 'Edit project', wide: true, submit: 'Save', body: [h('div', { class: 'row2' }, field('Title', f.title), field('Category', f.category)), field('Description', f.description), h('div', { class: 'row2' }, field('Start date', f.start), field('Expected completion', f.end)),
            h('div', { class: 'row2' }, field('Agreed amount', f.amount, p.quotation_id ? 'Locked to the approved quotation.' : null), field('Payment status', f.pay, p.quotation_id ? 'Follows the invoice payments.' : null))],
            onSubmit: function () { var data = { id: p.id, title: f.title.value, category: f.category.value, description: f.description.value, start_date: f.start.value, expected_completion: f.end.value }; if (!p.quotation_id) { data.agreed_amount = f.amount.value; data.payment_status = f.pay.value; } return api('admin.project.save', { data: data }); } })
            .then(function (r) { if (r) { toast('Project saved.'); run(); } });
        }
        var stSel = sel(PSTATUS, p.status);
        var statusBox = h('div', { class: 'btns' }, stSel, h('button', { class: 'btn primary', type: 'button', text: 'Update status', onclick: function () {
          if (stSel.value === p.status) return toast('Choose a different status.', true);
          api('admin.project.save', { data: { id: p.id, status: stSel.value } }).then(function () { toast('Status updated. The customer was notified.'); run(); }, function (e) { toast(e.message, true); });
        } }));
        var noteTa = area({ maxlength: 5000, placeholder: 'Progress update or internal note…' }), internal = h('input', { type: 'checkbox' });
        var noteBox = h('div', null, noteTa, h('div', { class: 'btns', style: 'margin-top:8px;justify-content:space-between' }, h('label', { class: 'check' }, internal, h('span', { text: 'Internal note (the customer never sees it)' })),
          h('button', { class: 'btn sm primary', type: 'button', text: 'Add note', onclick: function () { if (!noteTa.value.trim()) return; api('admin.project.note', { id: p.id, body: noteTa.value, internal: internal.checked }).then(function () { toast(internal.checked ? 'Internal note saved.' : 'Update posted. The customer was notified.'); run(); }, function (e) { toast(e.message, true); }); } })));
        function msEdit(m) {
          m = m || { title: '', description: '', due_date: '', status: 'pending' };
          var f = { title: inp({ value: m.title, maxlength: 140 }), description: area({ value: m.description || '', maxlength: 2000 }), due: inp({ type: 'date', value: m.due_date || '' }), status: sel([['pending', 'Pending'], ['in_progress', 'In progress'], ['done', 'Done']], m.status) };
          U.modal({ title: m.id ? 'Edit milestone' : 'Add milestone', submit: 'Save', body: [field('Title', f.title), field('Description', f.description), h('div', { class: 'row2' }, field('Due date', f.due), field('Status', f.status))],
            onSubmit: function () { return api('admin.milestone.save', { data: { id: m.id, project_id: p.id, title: f.title.value, description: f.description.value, due_date: f.due.value, status: f.status.value } }); } }).then(function (r) { if (r) { toast('Milestone saved.'); run(); } });
        }
        function delivUpload(dv) {
          var fi = fileInput(false), title = dv ? null : inp({ maxlength: 140, placeholder: 'e.g. SEO audit report' }), desc = dv ? null : area({ maxlength: 2000 }), appr = h('input', { type: 'checkbox', checked: true });
          U.modal({ title: dv ? 'Upload a new version of “' + dv.title + '”' : 'Upload a deliverable', wide: true, submit: 'Upload',
            body: [title ? field('Title', title) : null, desc ? field('Description (optional)', desc) : null, field('File', fi, 'PDF or image, up to 5 MB. Files are private: only this customer and administrators can download them.'),
              h('label', { class: 'check' }, appr, h('span', { text: 'Ask the customer to approve the delivery (status → awaiting client approval)' }))],
            onSubmit: function () {
              if (!fi.files[0]) return Promise.reject(new Error('Choose a file.'));
              var mk = dv ? Promise.resolve(dv) : api('admin.deliverable.create', { project_id: p.id, title: title.value, description: desc.value });
              return mk.then(function (x) { return upload({ scope: 'deliverable', deliverable_id: x.id, request_approval: String(appr.checked) }, fi.files[0]); });
            } }).then(function (r) { if (r) { toast('Uploaded. The customer was notified.'); run(); } });
        }
        function revUpdate(r) {
          var st2 = sel([['open', 'Open'], ['in_progress', 'In progress'], ['resolved', 'Resolved'], ['declined', 'Declined']], r.status), resp = area({ maxlength: 3000, value: r.admin_response || '' });
          U.modal({ title: 'Update revision', submit: 'Save', body: [h('p', { class: 'pre', text: r.details }), field('Status', st2), field('Response to the customer', resp)],
            onSubmit: function () { return api('admin.revision.update', { id: r.id, status: st2.value, response: resp.value }); } }).then(function (x) { if (x) { toast('Revision updated.'); run(); } });
        }
        var done = d.milestones.filter(function (m) { return m.status === 'done'; }).length;
        var g = h('div', { class: 'grid g-side' });
        g.appendChild(h('div', { class: 'stack' },
          U.panel('Status', [statusBox, h('div', { class: 'prog-row' }, h('div', { class: 'prog' }, h('span', { style: 'width:' + (d.milestones.length ? Math.round(100 * done / d.milestones.length) : 0) + '%' })), h('span', { class: 'muted', text: done + ' of ' + d.milestones.length + ' milestones done' }))]),
          U.panel('Milestones', [d.milestones.length ? U.table([{ t: 'Milestone', f: function (m) { return h('b', { text: m.title }); } }, { t: 'Due', f: function (m) { return m.due_date ? dOnly(m.due_date) : '—'; } }, { t: 'Status', f: function (m) { return b(m.status); } },
            { t: '', f: function (m) { return h('div', { class: 'btns' }, m.status !== 'done' ? h('button', { class: 'btn sm primary', type: 'button', text: 'Mark done', onclick: function () { api('admin.milestone.save', { data: { id: m.id, status: 'done' } }).then(function () { toast('Milestone done. The customer was notified.'); run(); }, function (e) { toast(e.message, true); }); } }) : null,
              h('button', { class: 'btn sm', type: 'button', text: 'Edit', onclick: function () { msEdit(m); } }), h('button', { class: 'btn sm danger', type: 'button', text: 'Remove', onclick: function () { U.modal({ title: 'Remove milestone?', body: h('p', { text: m.title }), submit: 'Remove', danger: true, onSubmit: function () { return api('admin.milestone.delete', { id: m.id }); } }).then(function (x) { if (x) run(); }); } })); } }], d.milestones) : h('p', { class: 'muted', text: 'No milestones yet.' }),
            h('button', { class: 'btn sm', type: 'button', style: 'margin-top:10px', onclick: function () { msEdit(); } }, U.icon(U.I.plus), 'Add milestone')]),
          U.panel('Deliverables', [d.deliverables.length ? h('div', { class: 'stack' }, d.deliverables.map(function (x) {
            return h('div', { class: 'deliv' }, h('div', { class: 'deliv-h' }, h('div', null, h('b', { text: x.title }), x.description ? h('p', { class: 'muted', text: x.description }) : null), h('span', { class: 'badge blue', text: 'v' + x.current_version })),
              fileList((x.files || []).slice().reverse()), h('button', { class: 'btn sm', type: 'button', text: 'Upload new version', onclick: function () { delivUpload(x); } }));
          })) : h('p', { class: 'muted', text: 'Nothing delivered yet.' }), h('button', { class: 'btn sm primary', type: 'button', style: 'margin-top:10px', onclick: function () { delivUpload(null); } }, U.icon(U.I.plus), 'Upload deliverable')]),
          U.panel('Notes and updates', [noteBox, h('div', { style: 'margin-top:14px' }, U.timeline(d.updates.map(function (u) { return { text: h('span', null, u.internal ? h('span', { class: 'badge amber', text: 'Internal' }) : null, ' ', u.body), at: u.created_at }; })))])));
        g.appendChild(h('div', { class: 'stack' },
          U.panel('Details', U.kv([['Customer', who(d.client)], ['Reference', h('span', { class: 'mono', text: p.ref })], ['Status', b(p.status)], ['Payment', b(p.payment_status)], ['Agreed amount', money(p.agreed_amount)], ['Category', p.category],
            ['Start', p.start_date ? dOnly(p.start_date) : null], ['Expected completion', p.expected_completion ? dOnly(p.expected_completion) : null], ['Completed', p.completed_at ? dt(p.completed_at) : null], ['Created', dt(p.created_at) + (p.created_by ? '' : ' (automatically after payment)')]])),
          d.quotation ? U.panel('Approved quotation', [h('a', { href: '#/quotations/' + d.quotation.id, text: d.quotation.ref + ' v' + d.quotation.version }), d.quotation.accepted_snapshot ? h('p', { class: 'pre muted', style: 'margin-top:8px', text: d.quotation.accepted_snapshot.scope }) : null]) : null,
          U.panel('Revision requests', d.revisions.length ? h('div', { class: 'todos' }, d.revisions.map(function (r) {
            return h('div', { class: 'todo' }, h('span', null, b(r.status), ' ', dt(r.created_at)), h('p', { class: 'pre', text: r.details }), r.admin_response ? h('p', { class: 'reply', text: 'Response: ' + r.admin_response }) : null, r.files.length ? fileList(r.files) : null,
              h('button', { class: 'btn sm', type: 'button', text: 'Update', onclick: function () { revUpdate(r); } }));
          })) : h('p', { class: 'muted', text: 'No revision requests.' })),
          U.panel('Invoices', d.invoices.length ? h('div', { class: 'todos' }, d.invoices.map(function (i) { return h('a', { class: 'todo', href: '#/invoices/' + i.id }, h('b', { text: i.number }), h('span', null, b(i.status), ' ', money(i.total), Number(i.balance) > 0 ? ' · ' + money(i.balance) + ' due' : '')); })) : h('p', { class: 'muted', text: 'No invoices.' }))));
        body.appendChild(g);
      });
    });
  }

  // ================================================================== INVOICES, PAYMENTS, CREDIT NOTES, REFUNDS
  routes.invoices = function (arg) {
    if (arg && arg.indexOf('new') === 0) return invoiceEdit(null, new URLSearchParams(arg.split('?')[1] || ''));
    if (arg) return invoiceDetail(arg);
    A.setHeader('Invoices', 'Business · billing', [h('a', { class: 'btn primary', href: '#/invoices/new' }, U.icon(U.I.plus), 'New invoice')]);
    var st = 'outstanding';
    var run = page(function (body) {
      return api('admin.invoices', { status: st === 'all' ? '' : st }).then(function (rows) {
        clear(body);
        var due = rows.reduce(function (a, i) { return a + (['issued', 'partially_paid'].indexOf(i.status) >= 0 ? Number(i.balance) : 0); }, 0);
        body.appendChild(h('div', { class: 'btns', style: 'margin-bottom:14px;justify-content:space-between' }, U.tabs([['outstanding', 'Outstanding'], ['draft', 'Drafts'], ['paid', 'Paid'], ['void', 'Void'], ['credited', 'Credited'], ['all', 'All']], st, function (k) { st = k; run(); }),
          st === 'outstanding' ? h('b', { text: 'Outstanding: ' + money(due) }) : null));
        body.appendChild(h('div', { class: 'panel' }, U.table([
          { t: 'Invoice', f: function (i) { return h('b', { class: 'mono', text: i.number }); } }, { t: 'Customer', f: function (i) { return who(i.client); } }, { t: 'Status', f: function (i) { return b(i.status); } },
          { t: 'Total', cls: 'num', f: function (i) { return money(i.total); } }, { t: 'Balance', cls: 'num', f: function (i) { return money(i.balance); } }, { t: 'Issued', f: function (i) { return i.issued_at ? dOnly(i.issued_at) : '—'; } }, { t: 'Due', f: function (i) { return i.due_date ? dOnly(i.due_date) : '—'; } }],
          rows, { onRow: function (i) { location.hash = '#/invoices/' + i.id; }, emptyTitle: 'No invoices here' })));
      });
    });
  };
  function invoiceEdit(inv, q) {
    A.setHeader(inv ? 'Edit draft ' + inv.number : 'New invoice', 'Invoices', [back(inv ? '#/invoices/' + inv.id : '#/invoices', 'Back')]);
    page(function (body) {
      var clientId = inv ? inv.user_id : (q && q.get('client'));
      var pre = clientId ? api('admin.projects', { status: '' }).then(function (ps) { return ps.filter(function (p) { return p.user_id === clientId; }); }) : Promise.resolve([]);
      return pre.then(function (projects) {
        clear(body);
        var pick = clientId ? null : A.clientPicker({ onChange: function () {} });
        var proj = sel([['', 'No project']].concat(projects.map(function (p) { return [p.id, p.ref + ' · ' + p.title]; })), inv ? inv.project_id : (q && q.get('project')) || '');
        var lines = U.linesEditor(inv ? inv.items : null), disc = inp({ type: 'number', min: '0', step: '0.01', value: inv ? inv.discount : '' }), due = inp({ type: 'date', value: inv ? inv.due_date || '' : '' }), notes = area({ maxlength: 2000, value: inv ? inv.notes || '' : '' });
        var btn = h('button', { class: 'btn primary', type: 'submit', text: 'Save draft' });
        var form = h('form', { class: 'panel', novalidate: true }, h('div', { class: 'panel-b' }, pick ? field('Customer', pick.el) : field('Customer', h('span', { class: 'mono', text: inv && inv.client ? inv.client.email : clientId })),
          field('Project (optional)', proj, pick ? 'Choose the customer first and save; projects can be linked when editing the draft.' : null), h('div', { class: 'section-title', text: 'Items (USD)' }), lines.el,
          h('div', { class: 'row2' }, field('Discount (USD)', disc), field('Due date', due, 'Leave empty to use the default payment term.')), field('Notes on the invoice', notes), h('div', { class: 'btns' }, btn)));
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          var data = { id: inv && inv.id, items: lines.get(), discount: disc.value, due_date: due.value, notes: notes.value, project_id: proj.value || null };
          if (!inv) { var cid = clientId || (pick.get()[0] || {}).id; if (!cid) return toast('Choose a customer.', true); data.user_id = cid; }
          btn.disabled = true;
          api('admin.invoice.save', { data: data }).then(function (r) { toast('Draft saved. Review it, then press Issue.'); location.hash = '#/invoices/' + r.id; }, function (e2) { btn.disabled = false; toast(e2.message, true); });
        });
        body.appendChild(form);
      });
    });
  }
  function invoiceDetail(id) {
    A.setHeader('Invoice', 'Invoices', [back('#/invoices', 'All invoices')]);
    var run = page(function (body) {
      return api('admin.invoice.get', { id: id }).then(function (d) {
        clear(body); var i = d.invoice, open = ['issued', 'partially_paid'].indexOf(i.status) >= 0;
        var acts = [back('#/invoices', 'All invoices'), i.status !== 'draft' ? h('button', { class: 'btn', type: 'button', onclick: function () { pdf(i.id, 'invoice'); } }, U.icon(U.I.dl), 'PDF') : null,
          Number(i.amount_paid) > 0 ? h('a', { class: 'btn', href: '#/documents' }, U.icon(U.I.dl), 'Payment receipts') : null];
        if (i.status === 'draft') acts.push(h('button', { class: 'btn', type: 'button', text: 'Edit', onclick: function () { clear(view); invoiceEdit(Object.assign({}, i, { client: d.client }), null); } }),
          h('button', { class: 'btn primary', type: 'button', text: 'Issue to client', onclick: function () { U.modal({ title: 'Issue invoice ' + i.number + '?', body: h('p', { text: 'The customer is emailed and can pay with crypto or card. An issued invoice can no longer be edited; you can void it or issue a credit note.' }), submit: 'Issue invoice', onSubmit: function () { return api('admin.invoice.issue', { id: i.id }); } }).then(function (r) { if (r) { toast('Invoice issued.'); run(); } }); } }));
        if (i.status === 'draft' || (i.status === 'issued' && !d.payments.length)) acts.push(h('button', { class: 'btn danger', type: 'button', text: i.status === 'draft' ? 'Delete draft' : 'Void', onclick: voidIt }));
        A.setHeader('Invoice ' + i.number, 'Invoices', acts);
        function voidIt() {
          if (!superOnly()) return;
          var reason = area({ maxlength: 500 });
          U.modal({ title: i.status === 'draft' ? 'Delete draft?' : 'Void invoice ' + i.number + '?', danger: true, submit: i.status === 'draft' ? 'Delete' : 'Void invoice', body: [h('p', { text: i.status === 'draft' ? 'The draft is deleted.' : 'The customer is told they do not need to pay it. This cannot be undone.' }), field('Reason', reason)],
            onSubmit: function () { return api('admin.invoice.action', { id: i.id, op: 'void', reason: reason.value }); } }).then(function (r) { if (!r) return; toast('Done.'); if (r.deleted) location.hash = '#/invoices'; else run(); });
        }
        function recordPayment() {
          var f = { amount: inp({ type: 'number', min: '0.01', step: '0.01', value: i.balance }), method: sel([['mpesa', 'M-Pesa'], ['bank', 'Bank transfer'], ['paypal', 'PayPal'], ['card', 'Card (manual)'], ['cash', 'Cash'], ['other', 'Other']], 'mpesa'),
            reference: inp({ maxlength: 80, placeholder: 'e.g. M-Pesa code SKT1234ABC' }), at: inp({ type: 'datetime-local' }), note: inp({ maxlength: 200 }) };
          U.modal({ title: 'Record a verified payment', submit: 'Record payment', body: [h('div', { class: 'alert amber', text: 'Only record money you have confirmed in your M-Pesa, bank or PayPal account. Crypto and card payments through JamesInvoicing are recorded automatically.' }),
            h('div', { class: 'row2' }, field('Amount (USD)', f.amount, 'Open balance ' + money(i.balance)), field('Method', f.method)), field('Transaction reference', f.reference), h('div', { class: 'row2' }, field('Received on', f.at, 'Leave empty for now.'), field('Note (optional)', f.note))],
            onSubmit: function () { return api('admin.payment.record', { invoice_id: i.id, amount: f.amount.value, method: f.method.value, reference: f.reference.value, paid_at: f.at.value ? new Date(f.at.value).toISOString() : null, note: f.note.value }); } })
            .then(function (r) { if (r) { toast(r.result && r.result.project_created ? 'Payment recorded. The invoice is paid and the project was created.' : 'Payment recorded.'); run(); } });
        }
        function creditNote() {
          if (!superOnly()) return;
          var amt = inp({ type: 'number', min: '0.01', step: '0.01' }), reason = area({ maxlength: 500 });
          U.modal({ title: 'Issue a credit note', submit: 'Issue credit note', body: [field('Amount (USD)', amt, 'Up to the open balance: ' + money(i.balance)), field('Reason (shown to the customer)', reason)],
            onSubmit: function () { return api('admin.credit_note', { invoice_id: i.id, amount: amt.value, reason: reason.value }); } }).then(function (r) { if (r) { toast('Credit note ' + r.number + ' issued.'); run(); } });
        }
        function refund(p) {
          if (!superOnly()) return;
          var amt = inp({ type: 'number', min: '0.01', step: '0.01', value: p.amount }), method = sel([['mpesa', 'M-Pesa'], ['bank', 'Bank transfer'], ['paypal', 'PayPal'], ['crypto', 'Crypto'], ['card', 'Card'], ['cash', 'Cash'], ['other', 'Other']], p.method === 'jamesinvoicing' ? 'crypto' : p.method),
            ref = inp({ maxlength: 80, placeholder: 'Reference of the money you sent back' }), reason = area({ maxlength: 500 });
          U.modal({ title: 'Record a refund', danger: true, reauth: true, submit: 'Record refund', body: [h('div', { class: 'alert amber', text: 'Send the money back first (M-Pesa, bank, PayPal or crypto), then record it here. Payments are never deleted; the refund is added to the history.' }),
            h('div', { class: 'row2' }, field('Amount (USD)', amt, 'Payment ' + money(p.amount) + ' · ' + p.reference), field('Refunded via', method)), field('Refund reference', ref), field('Reason', reason)],
            onSubmit: function (pw) { return api('admin.refund', { payment_id: p.id, amount: amt.value, method: method.value, reference: ref.value, reason: reason.value, password: pw }); } }).then(function (r) { if (r) { toast('Refund recorded.'); run(); } });
        }
        if (d.checkout) body.appendChild(h('div', { class: 'alert blue', style: 'margin-bottom:16px' }, 'JamesInvoicing checkout open: ' + money(d.checkout.amount) + ' · ' + U.label(d.checkout.status) + ' · expires ' + dt(d.checkout.expires_at) + '. ', h('a', { href: d.checkout.pay_url, target: '_blank', rel: 'noopener', text: 'Open payment page' })));
        var g = h('div', { class: 'grid g-side' });
        g.appendChild(h('div', { class: 'stack' },
          U.panel('Items', [U.itemsTable(i.items), h('div', { class: 'totals' }, h('div', null, h('span', { text: 'Subtotal' }), h('span', { text: money(i.subtotal) })), Number(i.discount) ? h('div', null, h('span', { text: 'Discount' }), h('span', { text: '−' + money(i.discount) })) : null,
            h('div', { class: 'grand' }, h('span', { text: 'Total' }), h('span', { text: money(i.total) })), Number(i.credit_total) ? h('div', null, h('span', { text: 'Credits' }), h('span', { text: '−' + money(i.credit_total) })) : null,
            Number(i.amount_paid) ? h('div', null, h('span', { text: 'Paid' }), h('span', { text: '−' + money(i.amount_paid) })) : null, Number(i.refund_total) ? h('div', null, h('span', { text: 'Refunded' }), h('span', { text: money(i.refund_total) })) : null,
            h('div', { class: 'grand' }, h('span', { text: 'Balance' }), h('span', { text: money(i.balance) }))), i.notes ? h('p', { class: 'muted pre', style: 'margin-top:10px', text: i.notes }) : null]),
          U.panel('Payments', [d.payments.length ? U.table([{ t: 'Date', f: function (p) { return dt(p.paid_at); } }, { t: 'Method', f: function (p) { return U.label(p.method); } }, { t: 'Reference', f: function (p) { return h('span', { class: 'mono', text: p.reference }); } },
            { t: 'Amount', cls: 'num', f: function (p) { return money(p.amount); } }, { t: 'Status', f: function (p) { return b(p.status); } }, { t: '', f: function (p) { return p.status === 'succeeded' && A.isSuper() ? h('button', { class: 'btn sm danger', type: 'button', text: 'Refund', onclick: function () { refund(p); } }) : null; } }], d.payments) : h('p', { class: 'muted', text: 'No payments yet.' }),
            open ? h('div', { class: 'btns', style: 'margin-top:12px' }, h('button', { class: 'btn primary', type: 'button', text: 'Record payment', onclick: recordPayment }), A.isSuper() ? h('button', { class: 'btn', type: 'button', text: 'Credit note', onclick: creditNote }) : null) : null]),
          d.credit_notes.length ? U.panel('Credit notes', U.table([{ t: 'Number', f: function (c) { return c.number; } }, { t: 'Date', f: function (c) { return dt(c.created_at); } }, { t: 'Reason', f: function (c) { return c.reason; } }, { t: 'Amount', cls: 'num', f: function (c) { return money(c.amount); } }], d.credit_notes)) : null,
          d.refunds.length ? U.panel('Refunds', U.table([{ t: 'Date', f: function (r) { return dt(r.created_at); } }, { t: 'Via', f: function (r) { return U.label(r.method); } }, { t: 'Reference', f: function (r) { return r.reference; } }, { t: 'Reason', f: function (r) { return r.reason; } }, { t: 'Amount', cls: 'num', f: function (r) { return money(r.amount); } }], d.refunds)) : null));
        g.appendChild(h('div', { class: 'stack' }, U.panel('Details', U.kv([['Customer', who(d.client)], ['Status', b(i.status)], ['Issued', i.issued_at ? dt(i.issued_at) : null], ['Due', i.due_date ? dOnly(i.due_date) : null], ['Paid', i.paid_at ? dt(i.paid_at) : null], ['Currency', 'USD'],
          ['Quotation', d.quotation ? h('a', { href: '#/quotations/' + d.quotation.id, text: d.quotation.ref + ' v' + d.quotation.version }) : null], ['Project', d.project ? h('a', { href: '#/projects/' + d.project.id, text: d.project.ref }) : null], ['Void reason', i.void_reason]]))));
        body.appendChild(g);
      });
    });
  }

  // ================================================================== SUPPORT TICKETS
  routes.tickets = function (id) {
    if (id) return ticketDetail(id);
    A.setHeader('Support tickets', 'Business · support');
    var st = 'awaiting_support';
    var run = page(function (body) {
      return api('admin.tickets', { status: st }).then(function (rows) {
        clear(body);
        body.appendChild(h('div', { style: 'margin-bottom:14px' }, U.tabs([['awaiting_support', 'Needs reply'], ['open_all', 'All open'], ['awaiting_client', 'Waiting for customer'], ['resolved', 'Resolved'], ['closed', 'Closed'], ['', 'All']], st, function (k) { st = k; run(); })));
        body.appendChild(h('div', { class: 'panel' }, U.table([
          { t: 'Ticket', f: function (t) { return h('div', { class: 'who' }, h('b', { text: t.subject }), h('span', { class: 'mono', text: t.ref + ' · ' + U.label(t.category) })); } }, { t: 'Customer', f: function (t) { return who(t.client); } },
          { t: 'Priority', f: function (t) { return b(t.priority); } }, { t: 'Status', f: function (t) { return b(t.status); } }, { t: 'Messages', cls: 'num', f: function (t) { return U.num(t.messages); } }, { t: 'Updated', f: function (t) { return U.ago(t.updated_at); } }],
          rows, { onRow: function (t) { location.hash = '#/tickets/' + t.id; }, emptyTitle: 'Nothing here', empty: st === 'awaiting_support' ? 'Every ticket has a reply.' : '' })));
      });
    });
  };
  function ticketDetail(id) {
    A.setHeader('Ticket', 'Support tickets', [back('#/tickets', 'All tickets')]);
    var run = page(function (body) {
      return api('admin.ticket.get', { id: id }).then(function (d) {
        clear(body); var t = d.ticket;
        A.setHeader(t.subject, 'Ticket ' + t.ref, [back('#/tickets', 'All tickets')]);
        var byMsg = {}; d.files.forEach(function (f) { (byMsg[f.message_id || 0] = byMsg[f.message_id || 0] || []).push(f); });
        var thread = h('div', { class: 'thread' }, d.messages.map(function (m) { return h('div', { class: 'msg ' + (m.author_role === 'admin' ? 'me' : 'them') }, h('div', { class: 'meta', text: (m.author_role === 'admin' ? 'SocialTush' : (d.client.full_name || d.client.email)) + ' · ' + dt(m.created_at) }), h('div', { class: 'pre', text: m.body }), byMsg[m.id] ? fileList(byMsg[m.id]) : null); }));
        var ta = area({ maxlength: 5000, style: 'min-height:110px', placeholder: 'Reply to the customer (they are emailed)…' }), fi = fileInput(false), btn = h('button', { class: 'btn primary', type: 'submit' }, U.icon(U.I.send), 'Send reply');
        var form = h('form', { class: 'panel', novalidate: true }, h('div', { class: 'panel-b' }, field('Reply', ta), field('Attachment (optional)', fi), h('div', { class: 'btns' }, btn)));
        form.addEventListener('submit', function (e) {
          e.preventDefault(); if (!ta.value.trim()) return;
          btn.disabled = true;
          api('admin.ticket.reply', { id: t.id, body: ta.value }).then(function (r) { return fi.files[0] ? upload({ scope: 'ticket', ticket_id: t.id, message_id: r.message_id }, fi.files[0]) : null; })
            .then(function () { toast('Reply sent.'); run(); }, function (e2) { btn.disabled = false; toast(e2.message, true); });
        });
        var stSel = sel([['open', 'Open'], ['awaiting_support', 'Needs reply'], ['awaiting_client', 'Waiting for customer'], ['resolved', 'Resolved'], ['closed', 'Closed']], t.status), prSel = sel([['low', 'Low'], ['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']], t.priority);
        var g = h('div', { class: 'grid g-side' });
        g.appendChild(h('div', { class: 'stack' }, U.panel('Conversation', thread), form));
        g.appendChild(h('div', { class: 'stack' }, U.panel('Ticket', [U.kv([['Customer', who(d.client)], ['Category', U.label(t.category)], ['Opened', dt(t.created_at)], ['Project', d.project ? h('a', { href: '#/projects/' + d.project.id, text: d.project.ref }) : null], ['Invoice', d.invoice ? h('a', { href: '#/invoices/' + d.invoice.id, text: d.invoice.number }) : null]]),
          h('div', { class: 'row2', style: 'margin-top:12px' }, field('Status', stSel), field('Priority', prSel)), h('button', { class: 'btn', type: 'button', text: 'Save', onclick: function () { api('admin.ticket.update', { id: t.id, status: stSel.value, priority: prSel.value }).then(function () { toast('Ticket updated.'); run(); }, function (e) { toast(e.message, true); }); } })]),
          h('a', { class: 'btn', href: '#/client/' + d.client.id, text: 'Open client profile' })));
        body.appendChild(g);
      });
    });
  }

  // ================================================================== AFFILIATES
  routes.affiliates = function (tabArg) {
    A.setHeader('Affiliates', 'Business · referral programme');
    var tab = tabArg || 'commissions';
    var run = page(function (body) {
      return Promise.all([api('admin.affiliates'), adminApi('settings.get')]).then(function (res) {
        clear(body); var d = res[0], S = {}, raw = res[1].settings || {}; Object.keys(raw).forEach(function (k) { S[k] = raw[k] && raw[k].value; });
        var pendingN = d.commissions.filter(function (c) { return c.status === 'pending'; }).length, payN = d.payouts.filter(function (p) { return p.status === 'requested'; }).length, flagN = d.referrals.filter(function (r) { return r.status === 'flagged'; }).length;
        body.appendChild(h('div', { style: 'margin-bottom:14px' }, U.tabs([['commissions', 'Commissions', pendingN], ['payouts', 'Payout requests', payN], ['referrals', 'Referrals', flagN], ['affiliates', 'Affiliates'], ['settings', 'Programme settings']], tab, function (k) { tab = k; run(); })));
        var decide = function (kind, id, status, needReason, needRef, title) {
          if (!superOnly()) return;
          var reason = area({ maxlength: 500 }), ref = inp({ maxlength: 80 });
          U.modal({ title: title, submit: 'Confirm', danger: status === 'rejected' || status === 'suspended', body: [needRef ? field('Payment reference', ref, 'e.g. the M-Pesa code of the money you sent') : null, field(needReason ? 'Reason' : 'Note (optional)', reason)],
            onSubmit: function () { if (needReason && reason.value.trim().length < 3) return Promise.reject(new Error('Give a reason.')); return api('admin.affiliate.action', { kind: kind, id: id, status: status, reason: reason.value, reference: ref.value }); } }).then(function (r) { if (r) { toast('Saved.'); run(); } });
        };
        if (tab === 'commissions') body.appendChild(h('div', { class: 'panel' }, U.table([{ t: 'Date', f: function (c) { return dOnly(c.created_at); } }, { t: 'Affiliate', f: function (c) { return c.affiliate_email; } }, { t: 'Referred client', f: function (c) { return c.referred_email; } },
          { t: 'Invoice', f: function (c) { return h('a', { href: '#/invoices/' + c.invoice_id, text: c.invoice_number }); } }, { t: 'Commission', cls: 'num', f: function (c) { return money(c.amount) + ' (' + c.rate + '% of ' + money(c.base_amount) + ')'; } }, { t: 'Status', f: function (c) { return h('span', null, b(c.status), c.referral_status === 'flagged' ? h('span', { class: 'badge amber', text: 'Referral flagged' }) : null); } },
          { t: '', f: function (c) { return c.status === 'pending' ? h('div', { class: 'btns' }, h('button', { class: 'btn sm primary', type: 'button', text: 'Approve', onclick: function () { decide('commission', c.id, 'approved', false, false, 'Approve commission of ' + money(c.amount) + '?'); } }), h('button', { class: 'btn sm danger', type: 'button', text: 'Reject', onclick: function () { decide('commission', c.id, 'rejected', true, false, 'Reject this commission?'); } })) : (c.status_reason ? h('span', { class: 'muted', text: c.status_reason }) : null); } }],
          d.commissions, { emptyTitle: 'No commissions yet', empty: 'A commission is created automatically when a referred client’s first invoice is paid and verified.' })));
        if (tab === 'payouts') body.appendChild(h('div', { class: 'panel' }, U.table([{ t: 'Requested', f: function (p) { return dt(p.requested_at); } }, { t: 'Affiliate', f: function (p) { return p.affiliate_email; } }, { t: 'Amount', cls: 'num', f: function (p) { return money(p.amount); } }, { t: 'Pay to', f: function (p) { return h('span', { class: 'pre', text: p.payout_details }); } }, { t: 'Status', f: function (p) { return b(p.status); } },
          { t: '', f: function (p) { return p.status === 'requested' ? h('div', { class: 'btns' }, h('button', { class: 'btn sm primary', type: 'button', text: 'Mark paid', onclick: function () { decide('payout', p.id, 'paid', false, true, 'Mark payout of ' + money(p.amount) + ' as paid?'); } }), h('button', { class: 'btn sm danger', type: 'button', text: 'Reject', onclick: function () { decide('payout', p.id, 'rejected', true, false, 'Reject this payout request?'); } })) : (p.reference || p.note || ''); } }],
          d.payouts, { emptyTitle: 'No payout requests' })));
        if (tab === 'referrals') body.appendChild(h('div', { class: 'panel' }, U.table([{ t: 'Date', f: function (r) { return dt(r.created_at); } }, { t: 'Affiliate', f: function (r) { return r.affiliate_email; } }, { t: 'Referred client', f: function (r) { return r.referred_email; } }, { t: 'Status', f: function (r) { return b(r.status); } }, { t: 'Why', f: function (r) { return r.status_reason || '—'; } },
          { t: '', f: function (r) { return ['registered', 'flagged'].indexOf(r.status) >= 0 ? h('div', { class: 'btns' }, r.status === 'flagged' ? h('button', { class: 'btn sm primary', type: 'button', text: 'Valid', onclick: function () { decide('referral', r.id, 'registered', false, false, 'Mark this referral as valid?'); } }) : null, h('button', { class: 'btn sm danger', type: 'button', text: 'Reject', onclick: function () { decide('referral', r.id, 'rejected', true, false, 'Reject this referral? Its pending commission is rejected too.'); } })) : null; } }],
          d.referrals, { emptyTitle: 'No referrals yet' })));
        if (tab === 'affiliates') body.appendChild(h('div', { class: 'panel' }, U.table([{ t: 'Affiliate', f: function (a) { return who(a); } }, { t: 'Code', f: function (a) { return h('span', { class: 'mono', text: a.code }); } }, { t: 'Referrals', cls: 'num', f: function (a) { return a.referrals + ' (' + a.qualified + ' paid)'; } },
          { t: 'Pending', cls: 'num', f: function (a) { return money(a.pending); } }, { t: 'Approved', cls: 'num', f: function (a) { return money(a.approved); } }, { t: 'Paid', cls: 'num', f: function (a) { return money(a.paid); } }, { t: 'Status', f: function (a) { return b(a.status); } },
          { t: '', f: function (a) { return a.status === 'active' ? h('button', { class: 'btn sm danger', type: 'button', text: 'Suspend', onclick: function () { decide('affiliate', a.user_id, 'suspended', true, false, 'Suspend ' + a.email + '? Pending commissions are rejected.'); } }) : h('button', { class: 'btn sm', type: 'button', text: 'Reactivate', onclick: function () { decide('affiliate', a.user_id, 'active', false, false, 'Reactivate ' + a.email + '?'); } }); } }],
          d.affiliates, { emptyTitle: 'No affiliates yet', empty: 'Customers join from the Affiliate page in their dashboard.' })));
        if (tab === 'settings') {
          var rate = inp({ type: 'number', min: '0.5', max: '50', step: '0.5', value: S.affiliate_rate }), min = inp({ type: 'number', min: '0', step: '1', value: S.affiliate_min_payout }), en = h('input', { type: 'checkbox', checked: S.affiliate_enabled !== false });
          var save = function (k, v) { return adminApi('settings.set', { key: k, value: v }); };
          body.appendChild(U.panel('Programme settings', [h('label', { class: 'check', style: 'margin-bottom:14px' }, en, h('span', { text: 'Open for new affiliates' })), h('div', { class: 'row2' }, field('Commission (%)', rate, 'Applied to the referred client’s first paid invoice. Changes apply to new commissions only.'), field('Minimum payout (USD)', min)),
            h('button', { class: 'btn primary', type: 'button', text: 'Save settings', onclick: function () { if (!superOnly()) return; Promise.all([save('affiliate_enabled', en.checked), save('affiliate_rate', Number(rate.value)), save('affiliate_min_payout', Number(min.value))]).then(function () { toast('Programme settings saved.'); }, function (e) { toast(e.message, true); }); } }),
            h('p', { class: 'muted', style: 'margin-top:12px', text: 'Fraud protection: self-referrals are refused; a customer can be referred only once, only within 7 days of signing up and only before their first payment; referrals from the affiliate’s own network or with mirrored accounts are flagged for your review; commissions only come from verified payments and are rejected automatically if that payment is refunded.' })]));
        }
      });
    });
  };

  // ================================================================== PAYMENT RECEIPTS & SERVICE COMPLETION DOCUMENTS (separate management)
  function downloadDoc(type, id) { return api('document.download', { type: type, id: id }).then(function (r) { var a = h('a', { href: r.url, rel: 'noopener' }); document.body.appendChild(a); a.click(); a.remove(); }, function (e) { toast(e.message, true); }); }
  function docHistory(type, id, title) {
    api('admin.document.history', { type: type, id: id }).then(function (rows) {
      U.modal({ title: 'History: ' + title, wide: true, body: U.table([{ t: 'When', f: function (e) { return dt(e.created_at); } }, { t: 'Action', f: function (e) { return U.label(e.action); } },
        { t: 'By', f: function (e) { return e.actor_email || (e.role === 'system' ? 'System (automatic)' : e.role === 'client' ? 'Customer' : '—'); } }, { t: 'Details', f: function (e) { return e.detail ? h('span', { class: 'mono small clip', text: JSON.stringify(e.detail) }) : (e.ip || '—'); } }], rows, { emptyTitle: 'No history' }) });
    }, function (e) { toast(e.message, true); });
  }
  function completionEdit(doc, done) {
    var f = { service: inp({ value: doc.service, maxlength: 200 }), description: area({ value: doc.description || '', maxlength: 8000, style: 'min-height:120px' }), deliverables: area({ value: doc.deliverables || '', maxlength: 5000, style: 'min-height:90px' }),
      commenced: inp({ type: 'date', value: (doc.commenced_on || '').slice(0, 10) }), completed: inp({ type: 'date', value: (doc.completed_on || '').slice(0, 10) }), status: inp({ value: doc.delivery_status || 'Delivered in full', maxlength: 120 }),
      acceptance: inp({ value: doc.acceptance || '', maxlength: 300 }), notes: area({ value: doc.notes || '', maxlength: 3000 }), sname: inp({ value: doc.signatory_name || '', maxlength: 120, placeholder: 'e.g. Odhiambo Kelly' }), stitle: inp({ value: doc.signatory_title || '', maxlength: 120, placeholder: 'e.g. Director' }) };
    return U.modal({ title: doc.id ? 'Edit completion draft' : 'New service completion receipt', wide: true, submit: 'Save draft',
      body: [h('div', { class: 'alert', text: 'Prefilled from the project and the approved quotation. Check every detail: once issued, the document is locked (corrections create a replacement).' }),
        field('Service delivered', f.service), field('Description of completed work', f.description), field('Agreed deliverables', f.deliverables),
        h('div', { class: 'row2' }, field('Service commenced', f.commenced), field('Service completed', f.completed)), h('div', { class: 'row2' }, field('Final delivery status', f.status), field('Customer acceptance', f.acceptance)),
        field('Completion notes (optional)', f.notes), h('div', { class: 'row2' }, field('Signatory name', f.sname), field('Signatory title', f.stitle))],
      onSubmit: function () { return api('admin.completion.save', { data: { id: doc.id, project_id: doc.project_id, service: f.service.value, description: f.description.value, deliverables: f.deliverables.value, commenced_on: f.commenced.value,
        completed_on: f.completed.value, delivery_status: f.status.value, acceptance: f.acceptance.value, notes: f.notes.value, signatory_name: f.sname.value, signatory_title: f.stitle.value } }); }
    }).then(function (r) { if (r) { toast('Draft saved. Review it, then press Issue.'); done(r); } });
  }
  function newCompletion(projectId, done) {
    api('admin.completion.prefill', { project_id: projectId }).then(function (pf) {
      if (pf.project.status !== 'completed') return toast('Project ' + pf.project.ref + ' is not completed yet. A completion receipt can only be issued for completed work.', true);
      if (!pf.invoice) return toast('Project ' + pf.project.ref + ' has no paid invoice yet.', true);
      completionEdit(Object.assign({ project_id: projectId }, pf), done);
    }, function (e) { toast(e.message, true); });
  }
  routes.documents = function (tabArg) {
    var tab = tabArg === 'completions' ? 'completions' : 'receipts', q = '', from = '', to = '';
    A.setHeader('Payment receipts & service completion documents', 'Business · documents', tab === 'completions' ? [h('button', { class: 'btn primary', type: 'button', onclick: pickProject }, U.icon(U.I.plus), 'New completion receipt')] : []);
    function pickProject() {
      api('admin.projects', { status: 'completed' }).then(function (ps) {
        if (!ps.length) return toast('No completed projects yet. Mark a project completed first.', true);
        var s2 = sel(ps.map(function (p) { return [p.id, p.ref + ' · ' + p.title + ' · ' + ((p.client && p.client.email) || '')]; }), ps[0].id);
        U.modal({ title: 'Choose the completed project', submit: 'Continue', body: [field('Project', s2, 'Only completed projects are listed.')] }).then(function (ok) { if (ok) newCompletion(s2.value, function () { run(); }); });
      }, function (e) { toast(e.message, true); });
    }
    var fromI = inp({ type: 'date', style: 'width:auto', 'aria-label': 'From' }), toI = inp({ type: 'date', style: 'width:auto', 'aria-label': 'To' });
    var run = page(function (body) {
      return api('admin.documents', { kind: tab, search: q, from: from ? new Date(from + 'T00:00:00').toISOString() : null, to: to ? new Date(to + 'T23:59:59').toISOString() : null }).then(function (rows) {
        clear(body);
        body.appendChild(h('div', { style: 'margin-bottom:12px' }, U.tabs([['receipts', 'Payment receipts'], ['completions', 'Service completion receipts']], tab, function (k) { location.hash = '#/documents/' + k; })));
        fromI.value = from; toI.value = to;
        body.appendChild(h('div', { class: 'btns', style: 'margin-bottom:14px' }, U.searchBox(q, tab === 'receipts' ? 'Customer, invoice no., receipt no. or transaction ref.' : 'Customer, invoice no. or completion ref.', function (v) { q = v; run(); }),
          h('span', { class: 'muted', text: tab === 'receipts' ? 'Payment date' : 'Created' }), fromI, toI, h('button', { class: 'btn sm', type: 'button', text: 'Filter', onclick: function () { from = fromI.value; to = toI.value; run(); } }),
          (from || to) ? h('button', { class: 'btn sm', type: 'button', text: 'Clear', onclick: function () { from = to = ''; run(); } }) : null));
        if (tab === 'receipts') {
          body.appendChild(h('div', { class: 'panel' }, U.table([
            { t: 'Receipt no.', f: function (x) { return h('div', { class: 'who' }, h('b', { class: 'mono', text: x.number }), x.replaces ? h('span', { text: 'Replaces ' + x.replaces }) : null); } },
            { t: 'Customer', f: function (x) { return h('div', { class: 'who' }, h('b', { text: x.client_name || x.client_email }), h('span', { text: x.client_email })); } },
            { t: 'Invoice no.', f: function (x) { return x.invoice_id ? h('a', { href: '#/invoices/' + x.invoice_id, text: x.invoice_number }) : (x.invoice_number || '—'); } },
            { t: 'Paid', f: function (x) { return dt(x.paid_at); } }, { t: 'Reference', f: function (x) { return h('span', { class: 'mono', text: x.reference }); } },
            { t: 'Amount', cls: 'num', f: function (x) { return h('span', null, money(x.amount, x.currency), Number(x.refunded) > 0 ? h('small', { class: 'muted', text: ' (' + money(x.refunded) + ' refunded)' }) : null); } },
            { t: 'Status', f: function (x) { return h('span', null, b(x.status === 'issued' ? 'paid' : x.status), x.emailed_at ? h('small', { class: 'muted', text: ' · emailed' }) : null); } },
            { t: '', f: function (x) { return h('div', { class: 'btns' }, x.ready ? h('button', { class: 'btn sm', type: 'button', onclick: function () { downloadDoc('receipt', x.id); } }, U.icon(U.I.dl), 'PDF') : h('span', { class: 'muted small', text: 'PDF pending' }),
              x.status === 'issued' ? h('button', { class: 'btn sm', type: 'button', text: x.ready ? 'Regenerate' : 'Generate', onclick: function () { this.disabled = true; api('admin.receipt.regenerate', { id: x.id }).then(function () { toast('PDF regenerated (same receipt, new layout version).'); run(); }, function (e) { toast(e.message, true); run(); }); } }) : null,
              x.status === 'issued' && A.isSuper() ? h('button', { class: 'btn sm danger', type: 'button', text: 'Correct', onclick: function () {
                var reason = area({ maxlength: 500 });
                U.modal({ title: 'Create a corrected receipt for ' + x.number + '?', danger: true, submit: 'Create replacement', body: [h('p', { text: 'The original stays on record (marked replaced). The new receipt ' + x.number + '-R gets the current client details; the amount, reference and date always come from the verified payment and cannot change.' }), field('Reason for the correction', reason)],
                  onSubmit: function () { return api('admin.receipt.replace', { id: x.id, reason: reason.value }); } }).then(function (r) { if (r) { toast('Corrected receipt created.'); run(); } });
              } }) : null,
              h('button', { class: 'btn sm', type: 'button', text: 'History', onclick: function () { docHistory('receipt', x.id, x.number); } })); } }],
            rows, { emptyTitle: 'No payment receipts', empty: 'A receipt is created automatically for every verified payment.' })));
        } else {
          body.appendChild(h('div', { class: 'panel' }, U.table([
            { t: 'Completion ref.', f: function (x) { return h('div', { class: 'who' }, h('b', { class: 'mono', text: x.number || 'Draft' }), x.replaces ? h('span', { text: 'Replaces ' + x.replaces }) : null); } },
            { t: 'Customer', f: function (x) { return who(x.client); } }, { t: 'Service', f: function (x) { return h('div', { class: 'who' }, h('b', { text: x.service }), h('a', { href: '#/projects/' + x.project_id, text: x.project_ref })); } },
            { t: 'Invoice no.', f: function (x) { return h('a', { href: '#/invoices/' + x.invoice_id, text: x.invoice_number }); } }, { t: 'Completed', f: function (x) { return dOnly(x.completed_on); } },
            { t: 'Status', f: function (x) { return h('span', null, b(x.status === 'issued' ? 'completed' : x.status), x.emailed_at ? h('small', { class: 'muted', text: ' · emailed' }) : null); } },
            { t: '', f: function (x) { return completionActions(x, run); } }], rows, { emptyTitle: 'No completion documents', empty: 'Create one from a completed, paid project with “New completion receipt”.' })));
        }
      });
    });
  };
  function completionActions(x, run) {
    var act = function (op, lbl, cls, text, needReason) {
      return h('button', { class: 'btn sm ' + (cls || ''), type: 'button', text: lbl, onclick: function () {
        var reason = needReason ? area({ maxlength: 500 }) : null;
        U.modal({ title: lbl + '?', submit: lbl, danger: cls === 'danger', body: [h('p', { text: text }), reason ? field('Reason', reason) : null],
          onSubmit: function () { return api('admin.completion.action', { id: x.id, op: op, reason: reason ? reason.value : null }); } })
          .then(function (r) { if (!r) return; toast(op === 'issue' ? 'Issued. The customer can download it now and receives it by email.' : op === 'replace' ? 'Replacement draft created. Edit it, then issue it.' : 'Done.'); run(); });
      } });
    };
    var out = [];
    if (x.status === 'draft') out.push(h('button', { class: 'btn sm', type: 'button', text: 'Edit', onclick: function () { api('admin.completion.get', { id: x.id }).then(function (d) { completionEdit(d.doc, function () { run(); }); }); } }),
      act('issue', 'Issue', 'primary', 'The document gets its ST-SCR number, is locked, and is sent to the customer. Only issue it if the work is really completed and delivered.'), act('delete', 'Delete draft', 'danger', 'The draft is deleted.'));
    if (x.status === 'issued') out.push(x.ready ? h('button', { class: 'btn sm', type: 'button', onclick: function () { downloadDoc('completion', x.id); } }, U.icon(U.I.dl), 'PDF') : h('span', { class: 'muted small', text: 'PDF pending' }),
      h('button', { class: 'btn sm', type: 'button', text: 'Regenerate', onclick: function () { this.disabled = true; api('admin.completion.action', { id: x.id, op: 'regenerate' }).then(function () { toast('PDF regenerated.'); run(); }, function (e) { toast(e.message, true); }); } }),
      act('replace', 'Correct', 'danger', 'The issued document stays on record (marked replaced) and an editable replacement draft is created.', true), act('void', 'Void', 'danger', 'Withdraw this completion document. It stays on record as void.', true));
    out.push(h('button', { class: 'btn sm', type: 'button', text: 'History', onclick: function () { docHistory('completion', x.id, x.number || 'draft'); } }));
    return h('div', { class: 'btns' }, out);
  }

  // ================================================================== BUSINESS ANALYTICS
  var range = { key: '30' };
  function rangeDates() {
    if (range.key === 'custom') return { from: range.from, to: range.to };
    var from = new Date(); from.setHours(0, 0, 0, 0); if (range.key !== 'today') from = new Date(from - (Number(range.key) - 1) * 864e5);
    return { from: from.toISOString(), to: new Date().toISOString() };
  }
  routes.business = function () {
    A.setHeader('Business analytics', 'Business · performance', [h('button', { class: 'btn', type: 'button', text: 'Refresh', onclick: function () { run(); } })]);
    var fromI = inp({ type: 'date', style: 'width:auto', 'aria-label': 'From' }), toI = inp({ type: 'date', style: 'width:auto', 'aria-label': 'To' });
    var picker = h('div', { class: 'btns', style: 'margin-bottom:16px' });
    function drawPicker() {
      clear(picker).appendChild(U.tabs([['today', 'Today'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '12 months'], ['custom', 'Custom']], range.key, function (k) { range.key = k; drawPicker(); if (k !== 'custom') run(); }));
      if (range.key === 'custom') picker.appendChild(h('span', { class: 'btns' }, fromI, toI, h('button', { class: 'btn sm primary', type: 'button', text: 'Apply', onclick: function () {
        if (!fromI.value || !toI.value || fromI.value > toI.value) return toast('Choose a valid range.', true);
        range.from = new Date(fromI.value + 'T00:00:00').toISOString(); range.to = new Date(toI.value + 'T23:59:59').toISOString(); run();
      } })));
    }
    drawPicker(); view.appendChild(picker);
    var run = page(function (body) {
      var r = rangeDates();
      return api('admin.stats', r).then(function (s) {
        clear(body);
        body.appendChild(h('div', { class: 'section-title', text: 'Money' }));
        body.appendChild(h('div', { class: 'grid g-cards' },
          U.card('Verified revenue', money(s.revenue_verified), 'Payments confirmed in this period', '#137a46'), U.card('Refunds', money(s.refunds_total), 'Net ' + money(s.revenue_net), '#c2412d'),
          U.card('Quotations issued', money(s.quotes_value_issued), U.num(s.quotes_sent) + ' sent (not money collected)', '#2257a8'),
          U.card('Outstanding invoices', money(s.outstanding_amount), U.num(s.invoices_outstanding) + ' unpaid now', '#a86500', function () { location.hash = '#/invoices'; }),
          U.card('Affiliate commissions', money(Number(s.commissions.pending) + Number(s.commissions.approved) + Number(s.commissions.paid)), money(s.commissions.paid) + ' paid · ' + money(s.commissions.pending) + ' pending', null, function () { location.hash = '#/affiliates'; })));
        body.appendChild(h('div', { class: 'section-title', text: 'Customers and work' }));
        body.appendChild(h('div', { class: 'grid g-cards' },
          U.card('Total customers', U.num(s.clients_total), U.num(s.clients_new) + ' new in this period'), U.card('Returning clients', U.num(s.clients_returning), 'Paid again in this period'),
          U.card('Service requests', U.num(s.requests), 'In this period', null, function () { location.hash = '#/requests'; }),
          U.card('Approved quotations', U.num(s.quotes_approved), s.conversion_rate == null ? 'No quotations sent in this period' : s.conversion_rate + '% conversion'),
          U.card('Projects', U.num(s.projects_total), U.num(s.projects_active) + ' active · ' + U.num(s.projects_completed) + ' completed in period', '#0b7f7c', function () { location.hash = '#/projects'; })));
        var g = h('div', { class: 'grid g-2', style: 'margin-top:16px' });
        g.appendChild(U.panel('Verified revenue per day', U.chart(s.series, [{ key: 'revenue', cls: 'bar', label: 'Revenue' }], 'bar', function (v) { return '$' + U.num(v); })));
        g.appendChild(U.panel('Service requests per day', U.chart(s.series, [{ key: 'requests', cls: 'bar', label: 'Requests' }], 'bar')));
        g.appendChild(U.panel('Most requested services', U.table([{ t: 'Service', f: function (x) { return x.name; } }, { t: 'Requests', cls: 'num', f: function (x) { return U.num(x.requests); } }], s.top_services, { emptyTitle: 'No requests in this period' })));
        g.appendChild(U.panel('Revenue by service category', U.table([{ t: 'Category', f: function (x) { return x.category; } }, { t: 'Verified revenue', cls: 'num', f: function (x) { return money(x.revenue); } }], s.revenue_by_category, { emptyTitle: 'No revenue in this period' })));
        body.appendChild(g);
        var stamp = r.from.slice(0, 10) + '_to_' + r.to.slice(0, 10);
        body.appendChild(h('div', { style: 'margin-top:16px' }, U.panel('Download CSV reports for this period', h('div', { class: 'btns' }, [['payments', 'Payments'], ['invoices', 'Invoices'], ['quotations', 'Quotations'], ['projects', 'Projects'], ['requests', 'Requests'], ['refunds', 'Refunds'], ['commissions', 'Commissions']].map(function (k) {
          return h('button', { class: 'btn sm', type: 'button', onclick: function () { api('admin.report', Object.assign({ kind: k[0] }, r)).then(function (rows) { U.downloadCSV('socialtush-' + k[0] + '-' + stamp + '.csv', rows); }, function (e) { toast(e.message, true); }); } }, U.icon(U.I.dl), k[1]);
        })))));
        return api('admin.data_requests').then(function (dr) {
          var pend = dr.filter(function (x) { return x.status === 'pending'; });
          body.appendChild(h('div', { style: 'margin-top:16px' }, U.panel('Account deletion requests', U.table([{ t: 'Customer', f: function (x) { return h('a', { href: '#/client/' + x.user_id, text: x.email }); } }, { t: 'Requested', f: function (x) { return dt(x.created_at); } }, { t: 'Note', f: function (x) { return x.note || '—'; } }, { t: 'Status', f: function (x) { return b(x.status); } },
            { t: '', f: function (x) { return x.status === 'pending' ? h('div', { class: 'btns' }, h('button', { class: 'btn sm', type: 'button', text: 'Mark completed', onclick: function () { if (!superOnly()) return; U.modal({ title: 'Mark as completed?', body: h('p', { text: 'Delete the account from the customer profile (Delete permanently) first, then mark the request completed.' }), submit: 'Mark completed', onSubmit: function () { return api('admin.data_request.close', { id: x.id, status: 'completed' }); } }).then(function (ok) { if (ok) run(); }); } }),
              h('button', { class: 'btn sm danger', type: 'button', text: 'Reject', onclick: function () { if (!superOnly()) return; var n = area({ maxlength: 1000 }); U.modal({ title: 'Reject deletion request?', body: field('Reason', n), submit: 'Reject', danger: true, onSubmit: function () { return api('admin.data_request.close', { id: x.id, status: 'rejected', note: n.value }); } }).then(function (ok) { if (ok) run(); }); } })) : x.admin_note || ''; } }],
            dr, { emptyTitle: pend.length ? '' : 'No deletion requests' }))));
        });
      });
    });
  };
})();
