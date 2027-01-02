/* SocialTush: puts the work of a logged-in customer into their own account. Loaded by platform.js only when someone
 * is logged in and uses a tool. A tool announces a finished run with
 *   document.dispatchEvent(new CustomEvent('st-ran', { detail: { label, el, text, path, status, wait } }))
 * What is kept per tool is decided by the database (supabase/accounts.sql, table "tools"), not here. */
(function () {
  'use strict';
  var R = window.ST_TOOLS; if (!R || window.stTrack) return;
  var slug = location.pathname.replace(/\.html$/, '').replace(/\/$/, '').split('/').pop() || '', tool = R.tools.filter(function (t) { return t.id === slug; })[0];
  if (!tool) { window.stTrack = { ran: function () {}, touch: function () {} }; return; }
  var MAX = 24000, ROWS = 200, last = { k: '', t: 0 }, touched = false, sb = null;
  var SKIP = 'script,style,noscript,svg,canvas,img,video,iframe,button,input,select,form,nav,template,label,progress,.stt-actions,.stt-limit,.sx-src,.no-save,[hidden],[aria-hidden="true"]';
  var BLOCK = 'h1,h2,h3,h4,h5,table,ul,ol,dl,pre,p,section,article,div,details,figure,textarea,output,header,footer,main,blockquote';
  function clean(s, n) { s = String(s || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b]/g, '').replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function words(el, n) { // the readable text of an element without its buttons and icons
    var out = ''; (function go(x) { if (x.nodeType === 3) { out += x.nodeValue.replace(/\s+/g, ' '); return; } if (x.nodeType !== 1 || x.matches(SKIP)) return; if (x.tagName === 'BR') { out += '\n'; return; } var b = getComputedStyle(x).display; if (b === 'none') return; if (b !== 'inline' && out && !/\s$/.test(out)) out += ' '; x.childNodes.forEach(go); if (b !== 'inline') out += ' '; })(el);
    return clean(out, n);
  }
  /** turns a result on the page into plain blocks: heading, paragraph, list, key and value, table */
  function blocks(root) {
    var out = [], size = 0, full = false;
    function add(b) { if (full) return false; var n = JSON.stringify(b).length * 1.15; if (size + n > MAX) { if (b.t && b.t.length > 12) { b.t = b.t.slice(0, Math.max(6, Math.floor(b.t.length * (MAX - size) / n) - 2)); if (JSON.stringify(b).length + size < MAX) out.push(b); } full = true; return false; } size += n; out.push(b); return true; }
    (function walk(el) {
      if (full || el.nodeType !== 1 || el.matches(SKIP) || getComputedStyle(el).display === 'none') return;
      var t = el.tagName, v;
      if (/^H[1-6]$/.test(t)) { v = words(el, 200); if (v) add({ h: v }); return; }
      if (t === 'TEXTAREA') { v = clean(el.value, 12000); if (v) add({ p: v }); return; }
      if (t === 'PRE' || t === 'OUTPUT') { v = clean(el.textContent, 8000); if (v) add({ p: v }); return; }
      if (t === 'TABLE') {
        var rows = [].slice.call(el.rows).slice(0, ROWS + 1).map(function (r) { return [].map.call(r.cells, function (c) { return words(c, 300); }); }).filter(function (r) { return r.some(Boolean); });
        if (!rows.length) return; var head = el.tHead ? rows : [rows[0].map(function () { return ''; })].concat(rows); add({ t: head }); if (el.rows.length > ROWS + 1) add({ p: 'First ' + ROWS + ' rows. Run the tool again for the full list.' }); return;
      }
      if (t === 'DL') { var k = []; el.querySelectorAll('dt').forEach(function (d) { var dd = d.nextElementSibling; if (dd) k.push([words(d, 120), words(dd, 500)]); }); if (k.length) add({ k: k }); return; }
      if (t === 'UL' || t === 'OL') { var l = [].map.call(el.children, function (i) { var s = i.querySelector('.stt-sev'), t = words(i, 600); if (!s) return t; var w = { error: 'Error: ', warning: 'Warning: ', good: 'Good: ' }[s.getAttribute('aria-label')] || 'Note: '; return w + t.slice(words(s, 9).length).trim(); }).filter(Boolean).slice(0, 300); if (l.length) add({ l: l }); return; }
      if (el.classList.contains('stt-stats')) { add({ k: [].map.call(el.children, function (s) { return [words(s.querySelector('.stt-stat-l') || s, 120), words(s.querySelector('.stt-stat-v') || s, 200)]; }) }); return; }
      var kids = [].filter.call(el.children, function (c) { return c.matches(BLOCK) || c.querySelector(BLOCK); });
      if (!kids.length) { v = words(el, 4000); if (v) add({ p: v }); return; }
      el.childNodes.forEach(function (c) { if (c.nodeType === 3) { var s = clean(c.nodeValue, 1000); if (s) add({ p: s }); } else if (c.nodeType === 1) walk(c); });
    })(root);
    if (full) out.push({ p: 'This saved copy was shortened. Run the tool again for the complete result.' });
    return out;
  }
  function client() { return sb || (sb = import('/assets/js/st-store.js?v=1').then(function (m) { return m.client(); })); }
  function say(text, href, link, warn, stay) {
    var old = document.getElementById('st-saved'); if (old) old.remove();
    var b = document.createElement('div'); b.id = 'st-saved'; b.setAttribute('role', 'status');
    b.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);width:max-content;z-index:9990;max-width:calc(100vw - 24px);box-sizing:border-box;display:flex;gap:12px;align-items:center;padding:10px 14px;border-radius:10px;font:600 14px/1.4 "Plus Jakarta Sans",system-ui,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.22);background:' + (warn ? '#fff4dc;color:#6b4200' : '#062e2d;color:#fff');
    b.appendChild(document.createElement('span')).textContent = text; var a = b.appendChild(document.createElement('a')); a.href = href; a.textContent = link; a.style.cssText = 'color:inherit;text-decoration:underline;white-space:nowrap';
    document.body.appendChild(b); if (!stay) setTimeout(function () { b.remove(); }, warn ? 12000 : 5000);
  }
  /* Tools whose page promises that nothing is stored: only the use is counted, and the text is sent when the customer presses Save. */
  var asked = null;
  function count() { var a = asked; if (!a || a.done) return; a.done = true; client().then(function (c) { return c && c.rpc('st_tool_record', { p_tool: tool.id, p_label: null, p_path: null, p_result: null, p_status: 'completed' }); }).catch(function () {}); }
  document.addEventListener('visibilitychange', function () { if (document.hidden) count(); });
  function ask(d) {
    count(); var mine = asked = { done: false }; say('Keep this result in your account?', '#', 'Save', true, true);
    var box = document.getElementById('st-saved'), yes = box.querySelector('a'), no = document.createElement('button');
    no.type = 'button'; no.textContent = '×'; no.setAttribute('aria-label', 'Do not save'); no.style.cssText = 'background:none;border:0;color:inherit;font:inherit;font-size:20px;line-height:1;cursor:pointer;padding:2px 6px'; box.appendChild(no);
    no.addEventListener('click', function () { box.remove(); count(); }); yes.setAttribute('role', 'button');
    yes.addEventListener('click', function (e) { e.preventDefault(); mine.done = true; last.k = ''; box.remove(); ran(Object.assign({}, d, { keep: true })); });
  }
  function ran(d) {
    d = d || {}; touched = true; var label = tool.save === 'none' ? null : clean(d.label, 200) || null, key = label + '|' + (d.status || ''), now = Date.now();
    if (key === last.k && now - last.t < 2500) return Promise.resolve(); last = { k: key, t: now };
    if (tool.ask && !d.keep && d.status !== 'failed') { ask(d); return Promise.resolve(); }
    return Promise.resolve(d.wait).catch(function () {}).then(function () { return new Promise(function (r) { setTimeout(r, 60); }); }).then(function () {
      var res = null; if (tool.save === 'result' && d.status !== 'failed') { res = d.el ? blocks(d.el) : []; if (d.text) res = (d.text.length > 20000 ? [{ p: clean(d.text, 20000) }] : [{ p: clean(d.text, 20000) }]).concat(res); if (!res.length) res = null; }
      return client().then(function (c) { return c && c.rpc('st_tool_record', { p_tool: tool.id, p_label: label, p_path: d.path || null, p_result: res, p_status: d.status || 'completed' }); });
    }).then(function (r) {
      if (!r || r.error) return; var x = r.data || {};
      if (x.saved && d.status !== 'failed') { if (tool.save === 'result') say('Saved to your account.', '/portal/#/run/' + x.id, 'View'); }
      else if (x.why === 'saved_results') say('This result was not saved: your plan keeps ' + x.limit + ' results.', '/portal/#/plan', 'See plans', true);
      else if (x.why === 'tool') say('This result was not saved: you reached your plan’s monthly limit for this tool (' + x.limit + ').', '/portal/#/plan', 'See plans', true);
    }).catch(function () { /* the tool itself must never fail because of this */ });
  }
  // tools without a clear "run" moment count once a visit, when they are really used
  var SELF = ['ip-checker', 'email-checker'];
  function touch() { if (!touched && ((tool.save === 'none' && SELF.indexOf(tool.id) < 0) || tool.id === 'seo-checklist')) ran({}); }
  window.stTrack = { ran: ran, touch: touch, blocks: blocks };
})();
