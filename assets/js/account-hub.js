/* SocialTush customer account: overview, tools, workspace, websites, plan, profile and security screens of /portal/.
 * Adds its screens to portal.js (window.STPortal). Everything is read and written as the signed-in customer: the
 * database only returns their own rows (Row Level Security, supabase/accounts.sql). */
(function () {
  'use strict';
  var P = window.STPortal, U = window.STUI, R = window.ST_TOOLS; if (!P || !U || !R) return;
  var h = U.h, clear = U.clear, sb = P.sb, routes = P.routes, page = P.page, head = P.setHeader, api = P.api, toast = U.toast, field = U.field, inp = U.inp, sel = U.sel, num = U.num, money = U.money, dt = U.dt, dOnly = U.dOnly, ago = U.ago, badge = U.badge;
  var TOOL = {}, CAT = {}; R.tools.forEach(function (t) { TOOL[t.id] = t; }); R.cats.forEach(function (c) { CAT[c[0]] = c[1]; });
  var D = null, old = { home: routes.home, profile: routes.profile, security: routes.security, notifications: routes.notifications };
  var I = { open: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', redo: 'M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5', folder: 'M3 6h7l2 2h9v11H3z', globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', star: 'M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.3L12 17.5 6.5 20.4l1-6.3L3 9.7l6.2-.9z' };

  // ------------------------------------------------------------------ data
  function friendly(e) {
    var m = (e && e.message) || String(e);
    if (e && (e.code === 'PGRST202' || e.code === 'PGRST205' || e.code === '42P01')) m = 'This part of your account is being switched on. Please try again in a few minutes.';
    else if (e && e.code === '42501') m = 'Your sign-in has ended. Please log in again.';
    else if (e && e.code === '23505') m = 'You already have one with this name.';
    else if (/Failed to fetch|NetworkError/i.test(m)) m = 'The server could not be reached. Check your connection.';
    var x = new Error(m); x.code = e && e.code; x.hint = e && e.hint; return x;
  }
  function ok(r) { if (r.error) throw friendly(r.error); return r.data; }
  function q(p) { return Promise.resolve(p).then(ok, function (e) { throw friendly(e); }); }
  function rpc(fn, a) { return q(sb.rpc(fn, a || {})); }
  function dash() { return rpc('st_my_dashboard').then(function (d) { D = d; paintSide(); return d; }); }
  function fail(e) { toast(e.message, true); if (e.hint === 'limit') upgrade(e.message); }
  function b(text, fn, cls, icon) { return h('button', { type: 'button', class: 'btn ' + (cls || ''), onclick: fn }, icon ? U.icon(icon) : null, text); }
  function confirmDo(title, text, label, fn) { return U.modal({ title: title, body: h('p', { text: text }), submit: label, danger: true, onSubmit: function () { return Promise.resolve(fn()).then(function () { return true; }); } }); }
  function empty(title, text, action) { return h('div', { class: 'empty' }, h('b', { text: title }), h('div', { text: text || '' }), action ? h('div', { class: 'btns', style: 'justify-content:center;margin-top:12px' }, action) : null); }
  function toolName(id) { return TOOL[id] ? TOOL[id].name : id; }
  function runHref(r) { return r.path || '/' + r.tool_id; }
  function upgrade(text) { U.modal({ title: 'You have reached a limit of your plan', body: [h('p', { text: text }), h('p', { class: 'muted', text: 'The tools themselves keep working. You can delete something you no longer need, or look at the plans.' })], submit: 'See plans', onSubmit: function () { location.hash = '#/plan'; } }); }
  function bar(used, cap) { var p = cap ? Math.min(100, Math.round(100 * used / cap)) : 0; return h('div', { class: 'prog' + (p >= 100 ? ' full' : p >= 80 ? ' near' : ''), role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(p) }, h('span', { style: 'width:' + p + '%' })); }
  function initials(d) { var n = (d.profile.full_name || d.profile.email || '?').trim().split(/\s+/); return ((n[0] || '')[0] + (n[1] ? n[1][0] : '')).toUpperCase(); }
  function avatar(d, big) { return d.settings && d.settings.avatar ? h('img', { class: 'avatar', src: d.settings.avatar, alt: '', width: big ? 84 : 56, height: big ? 84 : 56 }) : h('div', { class: 'avatar', 'aria-hidden': 'true', text: initials(d) }); }
  function paintSide() { var w = U.$('#who'); if (w && D) { clear(w); w.appendChild(h('a', { href: '#/profile', class: 'side-me' }, avatar(D), h('span', null, h('b', { text: D.profile.full_name || 'Your account' }), h('small', { text: D.profile.email })))); } }
  var WHAT = { saved_results: 'Saved results', websites: 'Websites', monitors: 'Pages monitored', folders: 'Folders' };
  function limitRows(d) { return Object.keys(WHAT).filter(function (k) { return d.limits[k] != null; }).map(function (k) { return h('div', { class: 'lim' }, h('div', null, h('span', { text: WHAT[k] }), h('b', { text: num(d.used[k]) + ' of ' + num(d.limits[k]) })), bar(d.used[k], d.limits[k])); }); }

  // ------------------------------------------------------------------ overview
  routes.home = function () {
    head('Overview', 'My SocialTush', [h('a', { class: 'btn primary', href: '#/tools' }, U.icon(U.I.search), 'Find a tool')]);
    page(function (body) {
      return Promise.all([dash(), P.refreshCounts().catch(function () { return null; }), api('notifications').catch(function () { return []; })]).then(function (all) {
        var d = all[0], o = all[1], notes = all[2], first = (d.profile.full_name || '').split(' ')[0]; clear(body);
        body.appendChild(h('section', { class: 'panel me' }, avatar(d, true), h('div', null, h('h2', { text: 'Welcome' + (Date.now() - new Date(d.profile.created_at) > 864e5 ? ' back' : '') + (first ? ', ' + first : '') }),
          h('div', { class: 'meta' }, badge(d.profile.status), h('span', { text: 'Customer since ' + dOnly(d.profile.created_at) }), h('span', null, 'Plan: ', h('a', { href: '#/plan', text: d.plan ? d.plan.name : 'Free' }), d.plan && d.plan.ends ? (d.plan.cancel_at_period_end || d.plan.complimentary ? ', ends ' : ', renews ') + dOnly(d.plan.ends) : '')))));
        device(body);
        var todo = [];
        if (d.next_plan) todo.push(h('a', { class: 'todo', href: '#/plan' }, h('b', { text: 'Finish starting your ' + d.next_plan.name + ' plan' }), h('span', { text: new Date(d.next_plan.starts) > new Date() ? 'Starts ' + dOnly(d.next_plan.starts) : 'Waiting for payment' })));
        if (o) { o.quotes.forEach(function (x) { todo.push(h('a', { class: 'todo', href: '#/quotations/' + x.id }, h('b', { text: 'Review quotation ' + x.ref }), h('span', { text: x.title + ' · ' + money(x.total) }))); });
          o.invoices.forEach(function (x) { todo.push(h('a', { class: 'todo', href: '#/invoices/' + x.id }, h('b', { text: 'Pay invoice ' + x.number }), h('span', { text: money(x.balance) + (x.due_date ? ' · due ' + dOnly(x.due_date) : '') }))); });
          if (o.counts.tickets_reply) todo.push(h('a', { class: 'todo', href: '#/tickets' }, h('b', { text: 'Support is waiting for your reply' }), h('span', { text: o.counts.tickets_reply + ' ticket' + (o.counts.tickets_reply > 1 ? 's' : '') }))); }
        if (todo.length) body.appendChild(h('div', { style: 'margin-top:16px' }, U.panel('Needs your attention', h('div', { class: 'todos' }, todo))));
        body.appendChild(h('div', { class: 'grid g-cards', style: 'margin-top:16px' },
          U.card('Tools used this month', num(d.usage.month), num(d.usage.total) + ' times in total', null, function () { location.hash = '#/tools'; }),
          U.card('Saved results', num(d.used.saved_results), 'of ' + num(d.limits.saved_results) + ' in your plan', null, function () { location.hash = '#/workspace'; }),
          U.card('Websites', num(d.used.websites), num(d.used.monitors) + ' page' + (d.used.monitors === 1 ? '' : 's') + ' monitored', null, function () { location.hash = '#/websites'; }),
          U.card('SEO reports', num(d.audits), num(d.keyword_lists) + ' keyword list' + (d.keyword_lists === 1 ? '' : 's'), null, function () { location.hash = '#/workspace/reports'; })));
        var used = d.days.some(function (x) { return x.n > 0; });
        var g = h('div', { class: 'grid g-side', style: 'margin-top:16px' });
        g.appendChild(U.panel('Your activity, last 30 days', used ? days(d.days) : empty('No activity yet', 'Use any tool while you are logged in and it shows up here.', [h('a', { class: 'btn primary', href: '#/tools', text: 'Browse the tools' })])));
        g.appendChild(U.panel('Your plan', [h('div', { class: 'lims' }, limitRows(d)), h('p', { class: 'small', style: 'margin:12px 0 0' }, h('a', { href: '#/plan', text: d.plan ? 'Manage my plan' : 'Free plan. See what is included' }))]));
        body.appendChild(g);
        var g2 = h('div', { class: 'grid g-2', style: 'margin-top:16px' });
        g2.appendChild(U.panel('Recent work', d.recent.length ? h('div', { class: 'rows' }, d.recent.map(runLine)) : empty('Nothing saved yet', 'Results of the tools you run are kept here.'), d.recent.length ? h('a', { class: 'btn sm', href: '#/workspace', text: 'All' }) : null));
        g2.appendChild(U.panel('Notifications', notes.length ? h('div', { class: 'rows' }, notes.slice(0, 6).map(function (n) { return h('a', { class: 'rowl' + (n.read ? '' : ' unread'), href: '#/notifications' }, h('span', { class: 'grow' }, h('b', { text: n.title })), h('small', { text: ago(n.created_at) })); })) : empty('No notifications yet', 'Changes on your websites, payments and account notices appear here.'), notes.length ? h('a', { class: 'btn sm', href: '#/notifications', text: 'All' }) : null));
        body.appendChild(g2);
        if (d.top.length) body.appendChild(h('div', null, h('h3', { class: 'section-title', text: 'Tools you use most' }), h('div', { class: 'tools' }, d.top.slice(0, 6).filter(function (t) { return TOOL[t.id]; }).map(function (t) { return toolCard(TOOL[t.id], t); }))));
      });
    });
  };
  function runLine(r) { return h('a', { class: 'rowl', href: r.has_result || r.result ? '#/run/' + r.id : runHref(r) }, h('span', { class: 'grow' }, h('b', { text: r.label || toolName(r.tool_id) }), r.label ? h('small', { text: toolName(r.tool_id) }) : null), r.status === 'failed' ? badge('failed') : null, h('small', { text: ago(r.created_at) })); }
  /** one bar for each day; the day and number show when it is pointed at or focused, and as a table for screen readers */
  function days(list) {
    var max = Math.max.apply(null, list.map(function (x) { return x.n; }).concat(4)), say = h('div', { class: 'days-say', 'aria-hidden': 'true' }), total = list.reduce(function (s, x) { return s + x.n; }, 0);
    var say0 = function () { say.textContent = num(total) + ' tool runs in 30 days'; }; say0();
    var box = h('div', { class: 'days', onmouseleave: say0 }, list.map(function (x) { var s = function () { say.textContent = dOnly(x.day) + ': ' + num(x.n) + (x.n === 1 ? ' run' : ' runs'); }; return h('i', { onmouseenter: s, onclick: s }, h('b', { style: 'height:' + (x.n ? Math.max(4, 100 * x.n / max) : 0) + '%' })); }));
    return h('div', null, say, box, h('div', { class: 'days-x', 'aria-hidden': 'true' }, h('span', { text: dOnly(list[0].day) }), h('span', { text: 'Today' })), h('table', { class: 'sr' }, h('caption', { text: 'Tool runs a day' }), h('tbody', null, list.filter(function (x) { return x.n; }).map(function (x) { return h('tr', null, h('th', { text: dOnly(x.day) }), h('td', { text: String(x.n) })); }))));
  }
  // work that was saved in this browser before logging in
  function device(body) {
    var v = null; try { v = JSON.parse(localStorage.getItem('st-dashboard-v1')); } catch (e) { /* storage is off */ }
    var n = v ? (v.audits || []).length + (v.lists || []).length : 0; if (!n) return;
    var box = h('div', { class: 'alert blue', style: 'margin-top:16px' }, n + ' result' + (n > 1 ? 's are' : ' is') + ' saved only in this browser. ', b('Move to my account', function (e) { var t = e.currentTarget; t.disabled = true; import('/assets/js/st-store.js?v=1').then(function (m) { return m.moveLocalToAccount(); }).then(function () { toast('Moved to your account.'); box.remove(); }, function (x) { t.disabled = false; toast(x.message, true); }); }, 'sm'));
    body.appendChild(box);
  }

  // ------------------------------------------------------------------ tools
  function toolCard(t, use) { return h('a', { class: 'tool', href: '/' + t.id }, h('b', { text: t.name }), h('small', { text: use ? 'Used ' + num(use.n) + (use.n === 1 ? ' time' : ' times') + ', ' + ago(use.last_at) : CAT[t.cat] })); }
  routes.tools = function (arg) {
    head('Tools', R.tools.length + ' tools, all free to use');
    page(function (body) {
      return (D ? Promise.resolve(D) : dash()).then(function (d) {
        clear(body); var use = {}; d.top.forEach(function (x) { use[x.id] = x; });
        var cat = CAT[arg] ? arg : '', text = '', out = h('div'), box = U.searchBox('', 'Search tools', function (v) { text = v.toLowerCase(); draw(); });
        var tabs = h('div', { class: 'tool-cats' });
        function draw() {
          clear(tabs); tabs.appendChild(U.tabs([['', 'All']].concat(R.cats), cat, function (k) { cat = k; history.replaceState(null, '', '#/tools' + (k ? '/' + k : '')); draw(); }));
          clear(out); var words = text.split(/\s+/).filter(Boolean), shown = 0;
          var recent = d.top.slice().sort(function (a, c) { return a.last_at < c.last_at ? 1 : -1; }).slice(0, 6).map(function (x) { return TOOL[x.id]; }).filter(Boolean);
          if (!cat && !words.length && recent.length) out.appendChild(h('div', null, h('h3', { class: 'section-title', text: 'Recently used' }), h('div', { class: 'tools' }, recent.map(function (t) { return toolCard(t, use[t.id]); }))));
          R.cats.forEach(function (c) {
            if (cat && cat !== c[0]) return;
            var list = R.tools.filter(function (t) { var s = (t.name + ' ' + t.words + ' ' + c[1]).toLowerCase(); return t.cat === c[0] && words.every(function (w) { return s.indexOf(w) >= 0; }); }).map(function (t) { return toolCard(t, use[t.id]); });
            if (c[0] === 'business' && words.every(function (w) { return 'business services order quotation consultation project support marketing design website'.indexOf(w) >= 0; })) list = [['#/services', 'Order a service', 'Prices and packages'], ['#/requests', 'My requests', 'What you asked for'], ['#/projects', 'My projects', 'Progress and files'], ['/schedule-booking', 'Book a consultation', 'Pick a date and time'], ['#/tickets', 'Support', 'Ask our team']].map(function (x) { return h('a', { class: 'tool', href: x[0] }, h('b', { text: x[1] }), h('small', { text: x[2] })); });
            if (!list.length) return; shown += list.length;
            out.appendChild(h('div', null, h('h3', { class: 'section-title', text: c[1] }), h('div', { class: 'tools' }, list)));
          });
          if (!shown) out.appendChild(h('div', { class: 'panel' }, empty('No tool matches that', 'Try another word.')));
        }
        body.appendChild(h('div', { class: 'bar' }, box)); body.appendChild(tabs); body.appendChild(out); draw();
      });
    });
  };

  // ------------------------------------------------------------------ workspace
  var WTABS = [['', 'Everything'], ['reports', 'SEO reports'], ['keywords', 'Keywords and rankings'], ['folders', 'Folders'], ['files', 'Files']];
  routes.workspace = function (arg) {
    var parts = (arg || '').split('/'), tab = WTABS.some(function (t) { return t[0] === parts[0]; }) ? parts[0] : '';
    head('My workspace', 'Your saved work');
    P.view().appendChild(h('div', { class: 'bar' }, U.tabs(WTABS, tab, function (k) { location.hash = '#/workspace' + (k ? '/' + k : ''); })));
    page({ '': all, reports: reports, keywords: keywords, folders: folders, files: files }[tab].bind(null, parts[1] || ''));
  };
  var PER = 25;
  function all(folder, body) { return history_(body, { folder: folder }); }
  function history_(body, f) {
    var st = { page: 0, tool: f.tool || '', cat: '', text: '', folder: f.folder || '', host: f.host || '' }, dirs = [], list = h('div', { class: 'panel' });
    function load() {
      U.loading(list);
      var s = sb.from('tool_runs').select('id,tool_id,label,status,created_at,path,folder_id,result->0', { count: 'exact' }).order('created_at', { ascending: false }).range(st.page * PER, st.page * PER + PER - 1);
      if (st.tool) s = s.eq('tool_id', st.tool); else if (st.cat) s = s.in('tool_id', R.tools.filter(function (t) { return t.cat === st.cat; }).map(function (t) { return t.id; }));
      if (st.folder) s = s.eq('folder_id', st.folder);
      var term = (st.text || st.host).replace(/[%_\\,()]/g, ' ').trim(); if (term) s = s.ilike('label', '%' + term + '%');
      return Promise.resolve(s).then(function (r) { var rows = ok(r), n = r.count || 0; clear(list);
        if (!rows.length && st.page) { st.page--; return load(); }
        if (!rows.length) return list.appendChild(st.text || st.tool || st.cat ? empty('Nothing matches', 'Change the search or the filter.') : empty('Nothing saved here yet', f.host ? 'Run a tool on this website and its result is kept here.' : 'Run any tool while you are logged in. Its result is kept here, so you can open it again.', f.host ? null : [h('a', { class: 'btn primary', href: '#/tools', text: 'Browse the tools' })]));
        list.appendChild(U.table([
          { t: 'Work', cls: 'who', f: function (r) { return h('div', { class: 'who' }, h('b', { class: 'clip', text: r.label || toolName(r.tool_id) }), h('span', null, toolName(r.tool_id) + ' ', badge(r.status))); } },
          { t: 'When', f: function (r) { return h('span', { class: 'nowrap', title: dt(r.created_at), text: ago(r.created_at) }); } },
          { t: 'Folder', f: function (r) { return sel([['', 'None']].concat(dirs.map(function (x) { return [x.id, x.name]; })), r.folder_id || '', { 'aria-label': 'Folder for ' + (r.label || toolName(r.tool_id)), class: 'select mini', onchange: function (e) { var t = e.target; q(sb.from('tool_runs').update({ folder_id: t.value || null }).eq('id', r.id)).then(function () { toast('Moved.'); if (st.folder) load(); }, fail); } }); } },
          { t: '', cls: 'num', f: function (r) { return h('div', { class: 'btns acts' }, r.result ? h('a', { class: 'btn sm', href: '#/run/' + r.id, text: 'View' }) : null, h('a', { class: 'btn sm', href: runHref(r), text: 'Run again' }), h('button', { class: 'btn sm danger', type: 'button', 'aria-label': 'Delete ' + (r.label || toolName(r.tool_id)), onclick: function () { confirmDo('Delete this entry?', 'It is removed from your account and cannot be brought back.', 'Delete', function () { return q(sb.from('tool_runs').delete().eq('id', r.id)); }).then(function (y) { if (y) { toast('Deleted.'); D = null; load(); } }); } }, U.icon(I.trash))); } }], rows));
        list.appendChild(h('div', { class: 'pager' }, h('span', { text: (st.page * PER + 1) + ' to ' + (st.page * PER + rows.length) + ' of ' + num(n) }), h('div', { class: 'btns' }, h('button', { class: 'btn sm', type: 'button', text: 'Newer', disabled: !st.page, onclick: function () { st.page--; load(); } }), h('button', { class: 'btn sm', type: 'button', text: 'Older', disabled: (st.page + 1) * PER >= n, onclick: function () { st.page++; load(); } }))));
      }).catch(function (e) { U.failBox(list, e, load); });
    }
    return q(sb.from('folders').select('id,name').order('name')).then(function (x) { dirs = x; clear(body);
      var dir = dirs.filter(function (d) { return d.id === st.folder; })[0];
      if (!f.host) body.appendChild(h('div', { class: 'bar' }, dir ? h('a', { class: 'btn sm', href: '#/workspace/folders' }, U.icon(U.I.back), 'Folders') : null, dir ? h('h2', { text: dir.name }) : null, U.searchBox('', 'Search saved work', function (v) { st.text = v; st.page = 0; load(); }),
        sel([['', 'All categories']].concat(R.cats.slice(0, 8)), '', { 'aria-label': 'Category', onchange: function (e) { st.cat = e.target.value; st.page = 0; load(); } }), dir ? null : b('Clear history', function () { confirmDo('Delete all saved work of your tools?', 'Every result in this list is removed, including those in folders. SEO reports, keyword lists and websites stay. This cannot be undone.', 'Delete everything', function () { return q(sb.from('tool_runs').delete().not('id', 'is', null)); }).then(function (y) { if (y) { toast('Your history is empty.'); D = null; st.page = 0; load(); } }); }, 'danger')));
      body.appendChild(list); load();
    });
  }

  // one saved result
  routes.run = function (id) {
    head('Saved result', 'My workspace', [P.back('#/workspace', 'Workspace')]);
    page(function (body) {
      return q(sb.from('tool_runs').select('id,tool_id,label,status,created_at,path,result').eq('id', /^[0-9a-f-]{36}$/.test(id) ? id : '00000000-0000-0000-0000-000000000000').maybeSingle()).then(function (r) {
        clear(body); if (!r) return body.appendChild(h('div', { class: 'panel' }, empty('This result was not found', 'It may have been deleted.')));
        var name = (r.tool_id + '-' + (r.label || '')).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) + '-' + r.created_at.slice(0, 10), blocks = Array.isArray(r.result) ? r.result : [];
        head(r.label || toolName(r.tool_id), toolName(r.tool_id) + ' · ' + dt(r.created_at), [P.back('#/workspace', 'Workspace'), h('a', { class: 'btn primary', href: runHref(r), text: 'Run again' })]);
        if (!blocks.length) return body.appendChild(h('div', { class: 'panel' }, empty('Only the activity was kept', 'For this tool the content is not stored, to protect your privacy.')));
        body.appendChild(h('div', { class: 'btns no-print', style: 'margin-bottom:12px' }, blocks.some(function (x) { return x.t; }) ? b('Table (CSV)', function () { U.download(name + '.csv', '\ufeff' + blocks.filter(function (x) { return x.t; }).map(function (x) { return x.t.map(function (w) { return w.map(U.csvCell).join(','); }).join('\r\n'); }).join('\r\n\r\n'), 'text/csv;charset=utf-8'); }, '', U.I.dl) : null, b('Text', function () { U.download(name + '.txt', plain(blocks), 'text/plain;charset=utf-8'); }, '', U.I.dl), b('JSON', function () { U.download(name + '.json', JSON.stringify({ tool: toolName(r.tool_id), about: r.label, date: r.created_at, result: blocks }, null, 2), 'application/json'); }, '', U.I.dl), b('Print or PDF', function () { window.print(); })));
        body.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-b report' }, blocks.map(block))));
      });
    });
  };
  function block(x) {
    if (x.h) return h('h3', { text: x.h }); if (x.p) return h('p', { class: 'pre', text: x.p }); if (x.l) return h('ul', null, x.l.map(function (i) { return h('li', { text: i }); }));
    if (x.k) return U.kv(x.k); if (!x.t) return null;
    return h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, x.t[0].map(function (c) { return h('th', { text: c }); }))), h('tbody', null, x.t.slice(1).map(function (w) { return h('tr', null, w.map(function (c) { return h('td', { text: c }); })); }))));
  }
  function plain(bl) { return bl.map(function (x) { return x.h ? '\n' + x.h + '\n' + '-'.repeat(Math.min(60, x.h.length)) : x.p ? x.p : x.l ? x.l.map(function (i) { return '- ' + i; }).join('\n') : x.k ? x.k.map(function (w) { return w[0] + ': ' + w[1]; }).join('\n') : x.t ? x.t.map(function (w) { return w.join('\t'); }).join('\n') : ''; }).join('\n').trim() + '\n'; }

  // SEO reports
  function audits(site) { var s = sb.from('seo_audits').select('id,created_at,site,url,score,pages,errors,warnings,notices').order('created_at', { ascending: false }).limit(300); if (site) s = s.in('site', [site, 'www.' + site]); return q(s); }
  var tone = function (n) { return n >= 80 ? 'green' : n >= 50 ? 'amber' : 'red'; };
  function reports(_a, body) {
    return audits().then(function (rows) { clear(body);
      var run = h('a', { class: 'btn primary', href: '/seo-checker', text: 'Check a website' });
      if (!rows.length) return body.appendChild(h('div', { class: 'panel' }, empty('No SEO reports yet', 'Run the SEO Checker while you are logged in. Each report is saved, so you can compare later.', [run])));
      body.appendChild(h('div', { class: 'bar' }, run, b('Export list (CSV)', function () { U.downloadCSV('seo-reports.csv', rows.map(function (r) { return { date: r.created_at, website: r.site, score: r.score, pages: r.pages, errors: r.errors, warnings: r.warnings, notices: r.notices, address: r.url }; })); }, '', U.I.dl)));
      body.appendChild(h('div', { class: 'panel' }, auditTable(rows, function () { routes.workspace('reports'); }, true)));
    });
  }
  function auditTable(rows, again, withSite) {
    return U.table([withSite ? { t: 'Website', cls: 'who', f: function (r) { return h('div', { class: 'who' }, h('b', { text: r.site }), h('span', { class: 'clip', text: r.url })); } } : null, { t: 'Date', f: function (r) { return dt(r.created_at); } }, { t: 'Score', f: function (r) { return h('span', { class: 'badge plain ' + tone(r.score), text: r.score + ' / 100' }); } }, { t: 'Pages', cls: 'num', f: function (r) { return num(r.pages); } }, { t: 'Errors', cls: 'num', f: function (r) { return num(r.errors); } }, { t: 'Warnings', cls: 'num', f: function (r) { return num(r.warnings); } },
      { t: '', cls: 'num', f: function (r) { return h('div', { class: 'btns acts' }, h('a', { class: 'btn sm', href: '#/report/' + r.id, text: 'View' }), h('button', { class: 'btn sm danger', type: 'button', 'aria-label': 'Delete the report of ' + dt(r.created_at), onclick: function () { confirmDo('Delete this report?', r.site + ', ' + dt(r.created_at) + '. This cannot be undone.', 'Delete', function () { return q(sb.from('seo_audits').delete().eq('id', r.id)); }).then(function (y) { if (y) { clear(P.view()); again(); } }); } }, U.icon(I.trash))); } }].filter(Boolean), rows);
  }
  var SEV = { error: 'Error', warning: 'Warning', notice: 'Notice' };
  function issuesOf(a) { return (a.summary && a.summary.issues) || []; }
  function issueTable(list, title) { return U.table([{ t: 'Problem', f: function (i) { return h('div', null, h('b', { text: i.t }), i.u && i.u.length ? h('details', { class: 'more' }, h('summary', { text: 'Where' }), h('ul', null, i.u.map(function (x) { return h('li', { class: 'clip', text: x }); }))) : null); } }, { t: 'Type', f: function (i) { return h('span', { class: 'badge ' + ({ error: 'red', warning: 'amber' }[i.s] || 'blue'), text: SEV[i.s] || i.s }); } }, { t: 'Affected', cls: 'num', f: function (i) { return i.n ? num(i.n) : 'Whole site'; } }], list, { emptyTitle: title || 'No problems found' }); }
  routes.report = function (id) {
    head('SEO report', 'My workspace', [P.back('#/workspace/reports', 'Reports')]);
    page(function (body) {
      return q(sb.from('seo_audits').select('*').eq('id', Number(id) || 0).maybeSingle()).then(function (a) {
        clear(body); if (!a) return body.appendChild(h('div', { class: 'panel' }, empty('This report was not found', 'It may have been deleted.')));
        head(a.site, 'SEO report · ' + dt(a.created_at), [P.back('#/workspace/reports', 'Reports'), h('a', { class: 'btn primary', href: '/seo-checker?run=1&url=' + encodeURIComponent(a.url), text: 'Check again' })]);
        body.appendChild(h('div', { class: 'grid g-cards' }, U.card('Score', a.score + '/100'), U.card('Pages checked', num(a.pages)), U.card('Errors', num(a.errors), null, '#c2410c'), U.card('Warnings', num(a.warnings), null, '#b7791f'), U.card('Notices', num(a.notices))));
        body.appendChild(h('div', { class: 'btns no-print', style: 'margin:14px 0' }, b('Problems (CSV)', function () { U.downloadCSV('seo-' + a.site + '-' + a.created_at.slice(0, 10) + '.csv', issuesOf(a).map(function (i) { return { type: SEV[i.s] || i.s, problem: i.t, affected: i.n || 'whole site', examples: (i.u || []).join(' ') }; })); }, '', U.I.dl), b('Print or PDF', function () { window.print(); })));
        body.appendChild(h('div', { class: 'panel' }, issueTable(issuesOf(a))));
      });
    });
  };

  // keyword lists, rank tracking and portfolios (made on /seo and in the SEO checker)
  function keywords(_a, body) {
    return Promise.all([q(sb.from('seo_keyword_lists').select('id,created_at,seed,country,language,total,keywords').order('created_at', { ascending: false }).limit(50)), q(sb.from('seo_saved').select('kind,data,updated_at'))]).then(function (x) {
      clear(body); var s = {}; x[1].forEach(function (r) { s[r.kind] = r.data || {}; }); var ranks = Object.keys(s.ranks || {}).map(function (k) { return s.ranks[k]; }), favs = Array.isArray(s.favs) ? s.favs : Object.keys(s.favs || {}), folios = s.folios || {};
      body.appendChild(U.panel('Rank tracking', ranks.length ? U.table([{ t: 'Website', f: function (r) { return h('b', { text: r.domain }); } }, { t: 'Keywords', cls: 'num', f: function (r) { return num(Object.keys(r.kw || {}).length); } }, { t: 'In the top 10', cls: 'num', f: function (r) { return num(Object.keys(r.kw || {}).filter(function (k) { var l = r.kw[k], z = l[l.length - 1]; return z && z.p && z.p <= 10.5; }).length); } }, { t: 'Last check', f: function (r) { var m = ''; Object.keys(r.kw || {}).forEach(function (k) { r.kw[k].forEach(function (z) { if (z.d > m) m = z.d; }); }); return m ? dOnly(m) : 'Not yet'; } }], ranks) : empty('No websites tracked yet', 'Add your website and keywords. You check positions when you want, or import them from Google Search Console.'), h('a', { class: 'btn sm', href: '/seo#ranks', text: 'Open rank tracking' })));
      body.appendChild(h('div', { style: 'margin-top:16px' }, U.panel('Keyword lists', x[0].length ? U.table([{ t: 'Keyword', f: function (l) { return h('b', { text: l.seed }); } }, { t: 'Found', cls: 'num', f: function (l) { return num(l.total); } }, { t: 'Country', f: function (l) { return (l.country || '').toUpperCase() || '—'; } }, { t: 'Saved', f: function (l) { return dOnly(l.created_at); } }, { t: '', cls: 'num', f: function (l) { return h('div', { class: 'btns acts' }, b('CSV', function () { U.downloadCSV('keywords-' + l.seed.replace(/[^\w]+/g, '-') + '.csv', (l.keywords || []).map(function (k) { return { keyword: k.k, intent: k.i || '', question: k.q ? 'yes' : '' }; })); }, 'sm'), h('a', { class: 'btn sm', href: '/seo-checker?kw=' + encodeURIComponent(l.seed) + '#kw-title', text: 'Research again' }), h('button', { class: 'btn sm danger', type: 'button', 'aria-label': 'Delete ' + l.seed, onclick: function () { confirmDo('Delete this keyword list?', l.seed + '. This cannot be undone.', 'Delete', function () { return q(sb.from('seo_keyword_lists').delete().eq('id', l.id)); }).then(function (y) { if (y) { clear(P.view()); routes.workspace('keywords'); } }); } }, U.icon(I.trash))); } }], x[0]) : empty('No keyword lists yet', 'Save a list from the keyword research in the SEO Checker.'), h('a', { class: 'btn sm', href: '/seo#keywords', text: 'Research keywords' }))));
      var g = h('div', { class: 'grid g-2', style: 'margin-top:16px' });
      g.appendChild(U.panel('Starred keywords', favs.length ? h('div', { class: 'chips' }, favs.slice(0, 60).map(function (k) { return h('span', { class: 'badge plain', text: typeof k === 'string' ? k : k.kw || k.q || '' }); })) : empty('None yet', 'Star a keyword in keyword research to keep it here.'), h('a', { class: 'btn sm', href: '/seo#keywords', text: 'Open' })));
      var fk = Object.keys(folios); g.appendChild(U.panel('Website portfolios', fk.length ? h('ul', { class: 'plainlist' }, fk.map(function (k) { var v = folios[k], n = Array.isArray(v) ? v.length : Array.isArray(v && v.sites) ? v.sites.length : null; return h('li', { text: ((v && v.name) || k) + (n != null ? ' · ' + n + ' websites' : '') }); })) : empty('None yet', 'Group websites to watch their link scores together.'), h('a', { class: 'btn sm', href: '/seo#portfolios', text: 'Open' })));
      body.appendChild(g);
    });
  }
  function folders(id, body) {
    if (id) return history_(body, { folder: id });
    return q(sb.from('folders').select('id,name,created_at,tool_runs(count)').order('name')).then(function (rows) { clear(body);
      var edit = function (f) { var n = inp({ value: f ? f.name : '', maxlength: 60, placeholder: 'e.g. Client reports' }); U.modal({ title: f ? 'Rename folder' : 'New folder', body: field('Name', n), submit: 'Save', onSubmit: function () { if (!n.value.trim()) throw new Error('Write a name.'); return f ? q(sb.from('folders').update({ name: n.value.trim() }).eq('id', f.id)) : q(sb.from('folders').insert({ name: n.value.trim() })); } }).then(function (y) { if (y) { clear(P.view()); routes.workspace('folders'); } }); };
      body.appendChild(h('div', { class: 'bar' }, b('New folder', function () { edit(); }, 'primary', U.I.plus)));
      body.appendChild(rows.length ? h('div', { class: 'tools' }, rows.map(function (f) { var n = f.tool_runs && f.tool_runs[0] ? f.tool_runs[0].count : 0; return h('div', { class: 'tool dir' }, h('a', { href: '#/workspace/folders/' + f.id }, U.icon(I.folder), h('b', { text: f.name })), h('small', { text: n + ' item' + (n === 1 ? '' : 's') }), h('div', { class: 'btns' }, b('Rename', function () { edit(f); }, 'sm'), b('Delete', function () { confirmDo('Delete the folder “' + f.name + '”?', 'The saved work inside is kept, without a folder.', 'Delete folder', function () { return q(sb.from('folders').delete().eq('id', f.id)); }).then(function (y) { if (y) { clear(P.view()); routes.workspace('folders'); } }); }, 'sm danger'))); })) : h('div', { class: 'panel' }, empty('No folders yet', 'Make a folder for a client or a project, then choose it next to any saved result.')));
    });
  }
  function files(_a, body) {
    return Promise.all([api('deliverables').catch(function () { return []; }), api('documents').catch(function () { return {}; })]).then(function (x) { clear(body);
      var dl = Array.isArray(x[0]) ? x[0] : (x[0].deliverables || []), rc = (x[1].receipts || []).length + (x[1].completions || []).length;
      body.appendChild(h('div', { class: 'grid g-2' }, U.panel('Files from your projects', [h('p', { text: dl.length ? dl.length + ' delivered file' + (dl.length === 1 ? '' : 's') + '.' : 'Files that SocialTush delivers for your projects appear here.' }), h('a', { class: 'btn', href: '#/files', text: 'Open deliverables' })]), U.panel('Receipts and documents', [h('p', { text: rc ? rc + ' document' + (rc === 1 ? '' : 's') + ' ready to download.' : 'A PDF receipt is made for every payment.' }), h('a', { class: 'btn', href: '#/documents', text: 'Open my documents' })])));
      body.appendChild(h('p', { class: 'muted', style: 'margin-top:14px', text: 'Files and images you compress, convert or edit stay on your own device. We do not upload or keep them, so only the activity is listed in your history.' }));
    });
  }

  // ------------------------------------------------------------------ websites
  var hostOf = function (v) { try { var u = new URL(/^https?:\/\//i.test(v.trim()) ? v.trim() : 'https://' + v.trim()); return u.hostname.toLowerCase().replace(/^www\./, ''); } catch (e) { return ''; } };
  routes.websites = function (id) {
    if (id) return website(id);
    head('Websites', 'The websites you work on', [b('Add website', function () { editSite(); }, 'primary', U.I.plus)]);
    page(function (body) {
      return Promise.all([q(sb.from('websites').select('id,host,name,created_at,verified_at').order('created_at')), audits(), q(sb.from('seo_monitors').select('id,url,paused,last_ok_at,last_error'))]).then(function (x) { clear(body); var rows = x[0];
        if (!rows.length) return body.appendChild(h('div', { class: 'panel' }, empty('Add your first website', 'Its reports, keywords, monitoring and history are then together on one page.', [b('Add website', function () { editSite(); }, 'primary')])));
        body.appendChild(h('div', { class: 'proj-grid' }, rows.map(function (w) { var a = x[1].filter(function (r) { return hostOf(r.site) === w.host; }), m = x[2].filter(function (r) { return hostOf(r.url) === w.host && !r.paused; }), last = a[0], diff = a[1] ? last.score - a[1].score : null;
          return h('a', { class: 'proj', href: '#/websites/' + w.id }, h('div', { class: 'proj-h' }, h('h3', { text: w.name || w.host }), last ? h('span', { class: 'badge plain ' + tone(last.score), text: last.score + ' / 100' }) : null), h('p', { class: 'muted small', text: w.name ? w.host : w.verified_at ? 'Ownership confirmed' : 'Ownership not confirmed' }),
            h('div', { class: 'proj-f' }, h('span', { text: last ? 'Checked ' + ago(last.created_at) + (diff ? ' · ' + (diff > 0 ? 'up ' : 'down ') + Math.abs(diff) : '') : 'No SEO report yet' }), h('b', { text: m.length ? m.length + ' monitored' : 'Not monitored' }))); })));
      });
    });
  };
  function editSite(w) {
    var host = inp({ value: w ? w.host : '', placeholder: 'example.com', disabled: !!w, autocapitalize: 'off', spellcheck: 'false' }), name = inp({ value: (w && w.name) || '', maxlength: 80, placeholder: 'e.g. My shop' });
    U.modal({ title: w ? 'Edit website' : 'Add a website', body: [field('Website address', host), field('Name (optional)', name)], submit: w ? 'Save' : 'Add website', onSubmit: function () {
      if (w) return q(sb.from('websites').update({ name: name.value.trim() || null }).eq('id', w.id)); var v = hostOf(host.value); if (!/^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(v)) throw new Error('Enter an address such as example.com.');
      return q(sb.from('websites').insert({ host: v, name: name.value.trim() || null })); } }).then(function (y) { if (y) { D = null; clear(P.view()); if (w) website(w.id); else routes.websites(''); } });
  }
  function website(id) {
    head('Website', 'Websites', [P.back('#/websites', 'Websites')]);
    var run = page(function (body) {
      return q(sb.from('websites').select('id,host,name,created_at,verify_token,verified_at,verified_by').eq('id', /^[0-9a-f-]{36}$/.test(id) ? id : '00000000-0000-0000-0000-000000000000').maybeSingle()).then(function (w) {
        if (!w) { clear(body); return body.appendChild(h('div', { class: 'panel' }, empty('This website was not found', 'It may have been removed.'))); }
        head(w.name || w.host, w.host, [P.back('#/websites', 'Websites'), b('Edit', function () { editSite(w); }), b('Remove', function () { confirmDo('Remove ' + w.host + '?', 'It leaves your list. Its SEO reports and saved results stay in your workspace, and page monitors keep running until you stop them.', 'Remove website', function () { return q(sb.from('websites').delete().eq('id', w.id)); }).then(function (y) { if (y) { D = null; location.hash = '#/websites'; } }); }, 'danger'), h('a', { class: 'btn primary', href: '/seo-checker?run=1&url=' + encodeURIComponent('https://' + w.host), text: 'Run SEO audit' })]);
        return Promise.all([audits(w.host), q(sb.from('seo_monitors').select('id,url,label,frequency,paused,last_run_at,last_ok_at,last_error,next_run_at').order('created_at')), q(sb.from('seo_monitor_events').select('monitor_id,created_at,kind,changes').eq('kind', 'change').order('created_at', { ascending: false }).limit(60)), q(sb.from('seo_saved').select('data').eq('kind', 'ranks').maybeSingle())]).then(function (x) {
          clear(body); var a = x[0], mon = x[1].filter(function (m) { return hostOf(m.url) === w.host; }), ids = mon.map(function (m) { return m.id; }), ev = x[2].filter(function (e) { return ids.indexOf(e.monitor_id) >= 0; }), kw = {}; Object.keys((x[3] && x[3].data) || {}).forEach(function (k) { var r = x[3].data[k]; if (r.domain && hostOf(r.domain) === w.host) kw = r.kw || {}; });
          var site = encodeURIComponent('https://' + w.host), page1 = encodeURIComponent(w.host), last = a[0];
          body.appendChild(h('div', { class: 'grid g-cards' }, U.card('SEO score', last ? last.score + '/100' : 'None yet', last ? 'Checked ' + ago(last.created_at) : 'Run an SEO audit'), U.card('Errors to fix', last ? num(last.errors) : '–', a[1] ? (last.errors === a[1].errors ? 'No change' : (last.errors > a[1].errors ? '+' : '') + (last.errors - a[1].errors)) + ' since ' + dOnly(a[1].created_at) : ' ', '#c2410c'), U.card('Pages monitored', num(mon.filter(function (m) { return !m.paused; }).length), mon.length ? 'Checked on a schedule' : 'Not set up'), U.card('Keywords tracked', num(Object.keys(kw).length), 'You start each check', null, function () { location.href = '/seo#ranks'; })));
          body.appendChild(h('div', { style: 'margin-top:16px' }, U.panel('Check this website now', h('div', { class: 'btns' }, [['website-status-checker', 'Is it online?'], ['page-speed-test', 'Page speed'], ['ssl-checker', 'SSL certificate'], ['link-analyzer', 'Links'], ['image-seo-checker', 'Images'], ['mobile-seo-test', 'Mobile'], ['domain-age-checker', 'Domain']].map(function (t) { return h('a', { class: 'btn sm', href: '/' + t[0] + '?url=' + (t[0] === 'domain-age-checker' ? page1 : site), text: t[1] }); }), h('a', { class: 'btn sm', href: '/seo?url=' + page1 + '#backlinks', text: 'Backlinks' })))));
          var g = h('div', { class: 'grid g-2', style: 'margin-top:16px' }); body.appendChild(g);
          g.appendChild(U.panel('SEO score over time', a.length > 1 ? scoreChart(a.slice(0, 30).reverse()) : empty(a.length ? 'One report so far' : 'No reports yet', 'Run the audit again later to see the change.')));
          g.appendChild(compare(a));
          body.appendChild(h('div', { style: 'margin-top:16px' }, U.panel('Problems in the latest report', last ? h('div', { id: 'w-issues' }, h('div', { class: 'spin' })) : empty('No report yet', 'Run an SEO audit to see what to fix.'), last ? h('a', { class: 'btn sm', href: '#/report/' + last.id, text: 'Full report' }) : null)));
          if (last) q(sb.from('seo_audits').select('summary').eq('id', last.id).maybeSingle()).then(function (s) { var box = document.getElementById('w-issues'); if (box) { clear(box); box.appendChild(issueTable(issuesOf(s || {}).slice(0, 8))); } }, fail);
          body.appendChild(h('div', { style: 'margin-top:16px' }, monitors(w, mon, ev, run)));
          body.appendChild(h('div', { style: 'margin-top:16px' }, owner(w, run)));
          if (a.length) body.appendChild(h('div', { style: 'margin-top:16px' }, U.panel('All SEO reports', auditTable(a, function () { website(w.id); }))));
          var hist = h('div', { style: 'margin-top:16px' }); body.appendChild(h('h3', { class: 'section-title', text: 'Saved results for this website' })); body.appendChild(hist); history_(hist, { host: w.host }).catch(function (e) { U.failBox(hist, e); });
        });
      });
    });
  }
  function scoreChart(a) {
    var W = Math.max(280, Math.min(900, innerWidth <= 760 ? innerWidth - 76 : (innerWidth - 300) / 2 - 44)), H = 210, L = 34, B = 24, T = 10, n = a.length, x = function (i) { return L + (W - L - 12) * (n < 2 ? .5 : i / (n - 1)); }, y = function (v) { return T + (H - T - B) * (1 - v / 100); }, NS = 'http://www.w3.org/2000/svg', say = h('div', { class: 'days-say' });
    var s = function (t, o, txt) { var e = document.createElementNS(NS, t); for (var k in o) e.setAttribute(k, o[k]); if (txt != null) e.textContent = txt; return e; }, svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'chart score', role: 'img', 'aria-label': 'SEO score: ' + a.map(function (r) { return dOnly(r.created_at) + ' ' + r.score; }).join(', ') });
    [0, 50, 100].forEach(function (v) { svg.appendChild(s('line', { class: 'grid-l', x1: L, x2: W - 6, y1: y(v), y2: y(v) })); svg.appendChild(s('text', { class: 'ax', x: L - 6, y: y(v) + 3, 'text-anchor': 'end' }, v)); });
    svg.appendChild(s('path', { class: 'line', d: 'M' + a.map(function (r, i) { return x(i).toFixed(1) + ',' + y(r.score).toFixed(1); }).join('L') }));
    var tell = function (r) { say.textContent = dOnly(r.created_at) + ': ' + r.score + ' of 100, ' + r.errors + (r.errors === 1 ? ' error' : ' errors'); }; tell(a[n - 1]);
    a.forEach(function (r, i) { var c = s('circle', { class: 'pt', cx: x(i), cy: y(r.score), r: 4 }), t = s('circle', { class: 'hit', cx: x(i), cy: y(r.score), r: 14 }); t.addEventListener('mouseenter', function () { tell(r); }); t.addEventListener('click', function () { location.hash = '#/report/' + r.id; }); svg.appendChild(c); svg.appendChild(t); });
    svg.appendChild(s('text', { class: 'ax', x: L, y: H - 5 }, dOnly(a[0].created_at))); svg.appendChild(s('text', { class: 'ax', x: W - 6, y: H - 5, 'text-anchor': 'end' }, dOnly(a[n - 1].created_at)));
    return h('div', null, say, svg);
  }
  function compare(a) {
    if (a.length < 2) return U.panel('Compare two reports', empty('Needs two reports', 'After the next audit you can see what was fixed and what is new.'));
    var opt = a.map(function (r) { return [r.id, dt(r.created_at) + ' · ' + r.score]; }), s1 = sel(opt, a[1].id, { 'aria-label': 'Earlier report' }), s2 = sel(opt, a[0].id, { 'aria-label': 'Later report' }), out = h('div');
    function go() {
      if (s1.value === s2.value) { clear(out); return out.appendChild(h('p', { class: 'muted', text: 'Choose two different reports.' })); }
      U.loading(out); q(sb.from('seo_audits').select('*').in('id', [Number(s1.value), Number(s2.value)])).then(function (r) { r.sort(function (p, c) { return p.created_at < c.created_at ? -1 : 1; }); var p = r[0], c = r[1], key = function (i) { return i.id || i.t; }, had = {}, has = {}; issuesOf(p).forEach(function (i) { had[key(i)] = i; }); issuesOf(c).forEach(function (i) { has[key(i)] = i; }); clear(out);
        var d = function (v) { return v > 0 ? '+' + v : String(v); };
        out.appendChild(h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['', 'Earlier', 'Later', 'Change'].map(function (t) { return h('th', { text: t }); }))), h('tbody', null, [['Score', 'score'], ['Errors', 'errors'], ['Warnings', 'warnings'], ['Pages', 'pages']].map(function (k) { return h('tr', null, h('td', { text: k[0] }), h('td', { text: num(p[k[1]]) }), h('td', { text: num(c[k[1]]) }), h('td', null, h('b', { text: d(c[k[1]] - p[k[1]]) }))); })))));
        [['No longer found', issuesOf(p).filter(function (i) { return !has[key(i)]; })], ['New problems', issuesOf(c).filter(function (i) { return !had[key(i)]; })]].forEach(function (g) { out.appendChild(h('p', { class: 'small', style: 'margin:10px 0 2px' }, h('b', { text: g[0] + ' (' + g[1].length + ')' }))); if (g[1].length) out.appendChild(h('ul', { class: 'plainlist small' }, g[1].slice(0, 8).map(function (i) { return h('li', { text: i.t }); }))); });
      }).catch(function (e) { U.failBox(out, e, go); });
    }
    s1.addEventListener('change', go); s2.addEventListener('change', go); go(); return U.panel('Compare two reports', [h('div', { class: 'row2' }, s1, s2), out]);
  }
  function monitors(w, mon, ev, again) {
    var url = inp({ value: 'https://' + w.host + '/', 'aria-label': 'Page to monitor' }), fr = sel([['daily', 'Every day'], ['weekly', 'Every week']], 'daily', { 'aria-label': 'How often' });
    var add = h('form', { class: 'bar', style: 'margin:0' }, url, fr, h('button', { class: 'btn primary', type: 'submit', text: 'Monitor this page' })); url.style.flex = '1';
    add.addEventListener('submit', function (e) { e.preventDefault(); var v; try { v = new URL(/^https?:/i.test(url.value) ? url.value : 'https://' + url.value).href; } catch (x) { return toast('Enter a page address.', true); } q(sb.from('seo_monitors').insert({ url: v, frequency: fr.value })).then(function () { toast('Monitoring is on. The first check runs within 10 minutes.'); D = null; again(); }, fail); });
    return U.panel('Scheduled monitoring', [h('p', { class: 'muted', style: 'margin-top:0', text: 'Each page is opened once a day or once a week. You get an email and a notification when its title, description, status, robots rules or other SEO details change, or when it stops answering.' }), add,
      mon.length ? h('div', { style: 'margin-top:12px' }, U.table([{ t: 'Page', f: function (m) { return h('span', { class: 'clip', text: m.label || m.url }); } }, { t: 'Status', f: function (m) { return m.paused ? badge('paused') : m.last_error ? h('span', { class: 'badge red', title: m.last_error, text: 'Problem' }) : m.last_ok_at ? h('span', { class: 'badge green', text: 'OK' }) : h('span', { class: 'badge', text: 'First check soon' }); } }, { t: 'Last check', f: function (m) { return m.last_run_at ? ago(m.last_run_at) : '—'; } }, { t: 'Next check', f: function (m) { return m.paused ? '—' : dt(m.next_run_at); } }, { t: '', cls: 'num', f: function (m) { return h('div', { class: 'btns acts' }, b(m.paused ? 'Resume' : 'Pause', function () { q(sb.from('seo_monitors').update({ paused: !m.paused }).eq('id', m.id)).then(again, fail); }, 'sm'), b('Stop', function () { confirmDo('Stop monitoring this page?', m.url + '. Its change history is deleted.', 'Stop monitoring', function () { return q(sb.from('seo_monitors').delete().eq('id', m.id)); }).then(function (y) { if (y) { D = null; again(); } }); }, 'sm danger')); } }], mon)) : null,
      ev.length ? h('div', { style: 'margin-top:12px' }, h('h3', { class: 'section-title', text: 'Changes found' }), U.timeline(ev.slice(0, 10).map(function (e) { return { text: (e.changes || []).map(function (c) { return c.label; }).join(', ') || 'Change', at: e.created_at }; }))) : null]);
  }
  function owner(w, again) {
    if (w.verified_at) return U.panel('Ownership', h('p', { style: 'margin:0' }, h('span', { class: 'badge green', text: 'Confirmed' }), ' on ' + dOnly(w.verified_at) + ({ file: ' with the file on your website.', tag: ' with the tag on your home page.', dns: ' with the DNS record.' }[w.verified_by] || '.')));
    var code = 'socialtush-verify=' + w.verify_token, tag = '<meta name="socialtush-verify" content="' + w.verify_token + '">', out = h('p', { role: 'status', class: 'muted', style: 'margin:10px 0 0' });
    var copy = function (t) { return h('div', { class: 'copyrow' }, inp({ value: t, readonly: true, 'aria-label': 'Text to copy', class: 'input mono' }), b('Copy', function () { navigator.clipboard.writeText(t).then(function () { toast('Copied.'); }, function () { toast('Select the text and copy it.', true); }); })); };
    var go = b('Check now', function () { go.disabled = true; out.textContent = 'Checking your website…'; var n = 0;
      rpc('st_website_verify', { p_id: w.id }).then(function poll() { return new Promise(function (r) { setTimeout(r, 2500); }).then(function () { return rpc('st_website_verify_result', { p_id: w.id }); }).then(function (r) { if (r.verified) { toast('Ownership confirmed.'); return again(); } if (r.waiting && ++n < 16) return poll(); go.disabled = false; out.textContent = 'The code was not found yet. Check that it is saved and public, then try again. A DNS record can take up to an hour to appear.'; }); }).catch(function (e) { go.disabled = false; out.textContent = e.message; }); }, 'primary');
    return U.panel('Confirm that this is your website (optional)', [h('p', { class: 'muted', style: 'margin-top:0', text: 'Every check works without this. Our team needs it before changing anything on your website. Use one of these:' }),
      field('A. Put this tag inside <head> on your home page', copy(tag)), field('B. Or add a file named socialtush-verify.txt to your website with this text', copy(code)), field('C. Or add a TXT record for ' + w.host + ' in your DNS', copy(code)), go, out]);
  }

  // ------------------------------------------------------------------ plan and payments
  function per(p) { var n = p.period_count || 1, w = p.billing_period; return w === 'one_time' ? 'once' : n > 1 ? 'every ' + n + ' ' + w + 's' : 'a ' + w; }
  routes.plan = function () {
    head('Plan and payments', 'What your account includes');
    var run = page(function (body) {
      return Promise.all([dash(), q(sb.from('plans').select('id,name,description,price,currency,billing_period,period_count,features,limits').order('sort').order('price')), api('payments').catch(function () { return []; }), q(sb.from('platform_settings').select('value').eq('key', 'free_limits').maybeSingle()), q(sb.from('billing_invoices').select('invoice_number,pay_url,amount,currency,status,expires_at,period_start,period_end,created_at,subscription_id').not('subscription_id', 'is', null).order('created_at', { ascending: false }).limit(20))]).then(function (x) {
        var d = x[0], plans = x[1].filter(function (p) { return Number(p.price) > 0 && p.billing_period !== 'one_time'; }), pays = Array.isArray(x[2]) ? x[2] : x[2].payments || [], free = (x[3] && x[3].value) || {}, inv = x[4], open = inv.filter(function (i) { return d.plan && i.subscription_id === d.plan.id && i.status === 'awaiting' && (!i.expires_at || new Date(i.expires_at) > new Date()); })[0]; clear(body);
        var g = h('div', { class: 'grid g-2' }), c = d.plan;
        g.appendChild(U.panel('Current plan', [h('div', { class: 'plan-now' }, h('strong', { text: c ? c.name : 'Free' }), c ? badge('active') : null), h('p', { class: 'muted', text: !c ? 'Every tool is free to use. Your account keeps your work.' : (c.complimentary ? 'Provided by SocialTush' : money(c.price, c.currency)) + (c.ends ? ' · ' + (c.cancel_at_period_end || c.complimentary ? 'ends ' : 'renews ') + dOnly(c.ends) : '') }),
          open ? h('div', { class: 'alert blue' }, 'Your renewal invoice is ready: ' + money(open.amount, open.currency) + '. ', h('a', { class: 'btn sm primary', href: open.pay_url, target: '_blank', rel: 'noopener', text: 'Pay now' })) : null,
          c && !c.complimentary && c.ends ? h('div', { class: 'btns' }, c.cancel_at_period_end ? b('Keep my plan', function () { rpc('st_plan_cancel', { p_sub: c.id, p_resume: true }).then(function () { toast('Your plan will renew as before.'); run(); }, fail); }, 'primary') : b('Cancel plan', function () { confirmDo('Cancel your ' + c.name + ' plan?', 'It stays active until ' + dOnly(c.ends) + ' and does not renew. Your saved work stays. You can change your mind before that day.', 'Cancel plan', function () { return rpc('st_plan_cancel', { p_sub: c.id }); }).then(function (y) { if (y) { toast('Your plan will end on ' + dOnly(c.ends) + '.'); run(); } }); }, 'danger')) : null]));
        g.appendChild(U.panel('What you use', h('div', { class: 'lims' }, limitRows(d)))); body.appendChild(g);
        if (d.next_plan) { var n = d.next_plan, later = new Date(n.starts) > new Date(), pay = n.invoice && n.invoice.pay_url && (!n.invoice.expires_at || new Date(n.invoice.expires_at) > new Date());
          body.appendChild(h('div', { style: 'margin-top:16px' }, U.panel('Your new plan: ' + n.name, [h('p', { text: later ? 'It starts on ' + dOnly(n.starts) + '. The invoice arrives up to 3 days before.' : n.invoice && n.invoice.status === 'detected' ? 'Your payment was seen and is being confirmed. This page updates by itself.' : pay ? 'Pay ' + money(n.invoice.amount, n.invoice.currency) + ' with crypto or card. The plan starts as soon as the payment is confirmed.' : 'Your payment link is being made. This takes a few seconds.' }), h('div', { class: 'btns' }, pay && !later ? h('a', { class: 'btn primary', href: n.invoice.pay_url, target: '_blank', rel: 'noopener', text: 'Pay now' }) : null, b('Do not start this plan', function () { rpc('st_plan_cancel', { p_sub: n.id }).then(function () { toast('Cancelled. Nothing was charged.'); run(); }, fail); }))])));
          if (!later) poll(); }
        body.appendChild(h('h3', { class: 'section-title', text: 'Plans' }));
        var rows = function (l, feats) { return h('ul', { class: 'plan-l' }, Object.keys(WHAT).filter(function (k) { return l[k] != null; }).map(function (k) { return h('li', { text: num(l[k]) + ' ' + WHAT[k].toLowerCase() }); }), (feats || []).map(function (f) { return h('li', { text: typeof f === 'string' ? f : f.text || '' }); })); }, base = Object.assign({ monitors: 5 }, free);
        if (!d.plan && d.limits.monitors != null) base.monitors = d.limits.monitors;
        body.appendChild(h('div', { class: 'plans' }, h('div', { class: 'plan' + (c ? '' : ' on') }, h('h3', { text: 'Free' }), h('div', { class: 'pr' }, h('b', { text: money(0) })), h('p', { class: 'muted', text: 'All ' + R.tools.length + ' tools' }), rows(base), c ? null : h('button', { class: 'btn', type: 'button', disabled: true, text: 'Your plan' })),
          plans.map(function (p) { var mine = c && c.plan_id === p.id, wait = d.next_plan && d.next_plan.plan_id === p.id; return h('div', { class: 'plan' + (mine ? ' on' : '') }, h('h3', { text: p.name }), h('div', { class: 'pr' }, h('b', { text: money(p.price, p.currency) }), ' ' + per(p)), p.description ? h('p', { class: 'muted', text: p.description }) : null, rows(Object.assign({}, base, p.limits), p.features),
            h('button', { class: 'btn' + (mine || wait ? '' : ' primary'), type: 'button', disabled: !!(mine || wait), text: mine ? 'Your plan' : wait ? 'Waiting for payment' : c ? 'Change to ' + p.name : 'Choose ' + p.name, onclick: function () { choose(p, c, run); } })); })));
        if (!plans.length) body.appendChild(h('p', { class: 'muted', style: 'margin-top:12px', text: 'There are no paid plans at the moment. Everything on SocialTush is free to use.' }));
        body.appendChild(h('div', { style: 'margin-top:16px' }, U.panel('Payment history', U.table([{ t: 'Date', f: function (p) { return dOnly(p.paid_at || p.created_at); } }, { t: 'For', f: function (p) { return h('span', { class: 'clip', text: p.description || '—' }); } }, { t: 'Amount', cls: 'num', f: function (p) { return money(p.amount, p.currency); } }, { t: 'Status', f: function (p) { return badge(p.status); } }], pays, { emptyTitle: 'No payments yet' }), h('a', { class: 'btn sm', href: '#/documents', text: 'Invoices and receipts (PDF)' }))));
      });
    });
    var tries = 0; function poll() { if (++tries > 24) return; setTimeout(function () { if (location.hash !== '#/plan' || document.hidden || document.querySelector('.modal-bg')) return location.hash === '#/plan' ? poll() : null; var was = JSON.stringify(D && D.next_plan) + JSON.stringify(D && D.plan); dash().then(function () { if (JSON.stringify(D.next_plan) + JSON.stringify(D.plan) !== was) run(); else poll(); }, poll); }, 5000); }
  };
  function choose(p, c, again) {
    U.modal({ title: (c ? 'Change to ' : 'Start ') + p.name, body: [h('p', { text: money(p.price, p.currency) + ' ' + per(p) + '. You pay with crypto or card on the secure JamesInvoicing page.' }), c ? h('p', { class: 'muted', text: 'A bigger plan starts when its payment is confirmed and replaces your current plan; unused days are not refunded. A cheaper plan starts when your paid period ends.' }) : null, h('p', { class: 'muted', text: 'Nothing renews without your payment: an invoice is sent before each new period.' })], submit: 'Continue to payment', onSubmit: function () { return rpc('st_plan_choose', { p_plan: p.id }); } }).then(function (y) { if (y) { toast('Your plan was chosen.'); again(); } });
  }

  // ------------------------------------------------------------------ notifications: the saved preferences
  routes.notifications = function () { old.notifications(); var a = U.$('#top-actions'); if (a) a.appendChild(h('a', { class: 'btn', href: '#/profile', text: 'Choose what you get' })); };

  // ------------------------------------------------------------------ profile, photo, preferences, privacy
  routes.profile = function () {
    old.profile();
    var box = h('div', { class: 'stack', style: 'margin-top:16px' }); P.view().appendChild(box); U.loading(box);
    dash().then(function (d) { clear(box); var s = d.settings || {}, save = function (v) { return q(sb.from('account_settings').update(v).eq('user_id', P.me().id)).then(function () { Object.assign(s, v); paintSide(); }); };
      var file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true }), pic = h('div', { class: 'prof-head', style: 'padding:0' }), draw = function () { clear(pic); pic.appendChild(avatar(d, true)); pic.appendChild(h('div', { class: 'btns' }, b(s.avatar ? 'Change photo' : 'Add a photo', function () { file.click(); }), s.avatar ? b('Remove', function () { save({ avatar: null }).then(draw, fail); }) : null)); };
      file.addEventListener('change', function () { var f = file.files[0]; file.value = ''; if (f) shrink(f).then(function (u) { return save({ avatar: u }); }).then(function () { draw(); toast('Photo saved.'); }, fail); }); draw();
      box.appendChild(U.panel('Photo', [pic, file, h('p', { class: 'muted small', style: 'margin-bottom:0', text: 'The picture is made small on your device before it is saved. Only you see it.' })]));
      var n = Object.assign({}, s.notify), tick = function (k, t) { var i = h('input', { type: 'checkbox', checked: n[k] !== 'false' && n[k] !== false, onchange: function () { n[k] = i.checked ? 'true' : 'false'; save({ notify: n }).then(function () { toast('Saved.'); }, fail); } }); return h('label', { class: 'check' }, i, h('span', { text: t })); };
      box.appendChild(U.panel('Notifications', [h('p', { class: 'muted', style: 'margin-top:0', text: 'In your dashboard:' }), h('div', { class: 'stack tight' }, tick('reports', 'An SEO report was saved'), tick('ranks', 'Keyword positions changed after a check'), tick('monitors', 'A monitored page changed')), h('p', { class: 'muted', text: 'By email:' }), h('div', { class: 'stack tight' }, tick('email_signin', 'Someone signs in from a new browser'), tick('email_renewal', 'My plan renews or ends soon')), h('p', { class: 'muted small', style: 'margin-bottom:0', text: 'Receipts, invoices and password notices are always emailed. Alert emails of a monitored page stop when you pause it.' })]));
      var keep = h('input', { type: 'checkbox', checked: s.save_history !== false, onchange: function () { save({ save_history: keep.checked }).then(function () { toast(keep.checked ? 'Results will be saved.' : 'Results are no longer saved.'); }, fail); } });
      box.appendChild(U.panel('Privacy', [h('label', { class: 'check' }, keep, h('span', null, h('b', { text: 'Save the results of the tools I use' }), h('br'), h('span', { class: 'muted', text: 'When this is off, only the number of uses is counted.' }))), h('p', { class: 'muted', text: 'Never saved, whatever you choose: passwords you generate, private keys, the files you open, pasted code, and the emails and IP addresses you look up.' }), h('div', { class: 'btns' }, h('a', { class: 'btn', href: '#/workspace', text: 'See or delete my history' }), h('a', { class: 'btn', href: '#/security', text: 'Download or delete my data' })), s.terms_accepted_at ? h('p', { class: 'muted small', style: 'margin-bottom:0', text: 'You accepted the terms on ' + dOnly(s.terms_accepted_at) + '.' }) : null]));
    }).catch(function (e) { U.failBox(box, e); });
  };
  function shrink(f) {
    if (!/^image\/(png|jpeg|webp)$/.test(f.type) || f.size > 15e6) return Promise.reject(new Error('Choose a JPG, PNG or WEBP photo of up to 15 MB.'));
    return createImageBitmap(f).then(function (m) { var S = 192, k = Math.max(S / m.width, S / m.height), c = h('canvas', { width: S, height: S }), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, S, S); x.drawImage(m, (S - m.width * k) / 2, (S - m.height * k) / 2, m.width * k, m.height * k); var u = c.toDataURL('image/jpeg', .85); if (u.length > 79000) u = c.toDataURL('image/jpeg', .6); return u; }, function () { throw new Error('This picture could not be opened.'); });
  }

  // ------------------------------------------------------------------ security: devices and two-step login
  function device_(ua) { ua = ua || ''; if (/^Deno/i.test(ua)) return 'SocialTush server (password check)'; var br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Unknown browser', os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone or iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : ''; return br + (os ? ' on ' + os : ''); }
  P.device = device_;
  routes.security = function () {
    old.security();
    var box = h('div', { class: 'grid g-2', style: 'margin-top:16px' }); P.view().appendChild(box); U.loading(box);
    Promise.all([rpc('st_my_sessions'), q(sb.auth.mfa.listFactors())]).then(function (x) { clear(box); var list = x[0], on = (x[1].totp || [])[0], others = list.filter(function (s) { return !s.current; }).length, end = function (id) { rpc('st_session_end', { p_id: id }).then(function () { toast('Signed out.'); clear(P.view()); routes.security(); }, fail); };
      box.appendChild(U.panel('Signed-in devices', h('div', { class: 'rows' }, list.map(function (s) { return h('div', { class: 'rowl' }, h('span', { class: 'grow' }, h('b', { text: device_(s.user_agent) }), h('small', { text: 'Since ' + dt(s.created_at) + (s.ip ? ' · ' + s.ip : '') })), s.current ? h('span', { class: 'badge green', text: 'This device' }) : b('Sign out', function () { end(s.id); }, 'sm')); })), others ? b('Sign out all others', function () { end(null); }, 'sm') : null));
      box.appendChild(U.panel('Two-step login', on ? [h('p', null, h('span', { class: 'badge green', text: 'On' }), ' You enter a code from your authenticator app each time you log in.'), b('Turn off', function () { confirmDo('Turn off two-step login?', 'Your password alone will then be enough to open your account.', 'Turn off', function () { return q(sb.auth.mfa.unenroll({ factorId: on.id })).then(function () { return rpc('st_security_notice', { p_what: 'two_step_off' }).catch(function () {}); }); }).then(function (y) { if (y) { toast('Two-step login is off.'); sb.auth.refreshSession(); clear(P.view()); routes.security(); } }); }, 'danger')]
        : [h('p', { text: 'Protect your account with a code from an app such as Google Authenticator, in addition to your password.' }), b('Set up two-step login', enroll, 'primary')]));
    }).catch(function (e) { U.failBox(box, e); });
  };
  function enroll() {
    q(sb.auth.mfa.listFactors()).then(function (f) { return Promise.all((f.all || []).filter(function (x) { return x.status !== 'verified'; }).map(function (x) { return sb.auth.mfa.unenroll({ factorId: x.id }); })); }).then(function () { return q(sb.auth.mfa.enroll({ factorType: 'totp', issuer: 'SocialTush', friendlyName: 'Authenticator app' })); }).then(function (f) {
      var code = inp({ inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, placeholder: '123456' });
      return U.modal({ title: 'Set up two-step login', submit: 'Turn on', body: [h('p', { text: '1. Scan this with your authenticator app.' }), h('img', { class: 'qr', src: f.totp.qr_code, alt: 'QR code for your authenticator app', width: 180, height: 180 }), h('details', { class: 'more' }, h('summary', { text: 'I cannot scan it' }), h('p', { class: 'small' }, 'Type this key into the app: ', h('span', { class: 'mono', text: f.totp.secret }))), field('2. Enter the 6-digit code the app shows', code), h('p', { class: 'muted small', text: 'If you lose your phone, our support team has to confirm who you are before you can log in again.' })],
        onSubmit: function () { if (!/^\d{6}$/.test(code.value.trim())) throw new Error('Enter the 6 digits.'); return q(sb.auth.mfa.challengeAndVerify({ factorId: f.id, code: code.value.trim() })).catch(function (e) { throw /invalid|code/i.test(e.message) ? new Error('That code is not correct. Wait for the next one and try again.') : e; }).then(function () { return rpc('st_security_notice', { p_what: 'two_step_on' }).catch(function () {}); }).then(function () { return true; }); } });
    }).then(function (y) { if (y) { toast('Two-step login is on.'); clear(P.view()); routes.security(); } }, fail);
  }

  // the data download also holds everything this file manages
  P.exportExtra = function () { var t = function (n, c) { return q(sb.from(n).select(c || '*')); }; return Promise.all([t('account_settings'), t('websites', 'host,name,created_at,verified_at'), t('folders', 'name,created_at'), t('tool_usage', 'tool_id,day,n'), t('tool_runs', 'tool_id,created_at,status,label,path,result'), t('seo_audits'), t('seo_keyword_lists'), t('seo_saved', 'kind,data,updated_at'), t('seo_monitors', 'url,label,frequency,created_at')]).then(function (x) { return { settings: x[0], websites: x[1], folders: x[2], tool_usage: x[3], saved_results: x[4], seo_reports: x[5], keyword_lists: x[6], seo_work: x[7], page_monitors: x[8] }; }); };
})();
