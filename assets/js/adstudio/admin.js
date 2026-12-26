/* SocialTush AI Ad Studio administration. All permissions are enforced by the adstudio Edge Function:
 * admins can view, only the superadmin can change settings or rules. */
(function () {
  'use strict';
  var FN = 'https://uqkwygjmhpegfwaxejut.supabase.co/functions/v1/adstudio';
  var $ = function (id) { return document.getElementById(id); };
  var cfg = window.SOCIALTUSH_AUTH || {}, msg = $('aa-msg'), token = null, state = null;
  function el(tag, text) { var e = document.createElement(tag); if (text != null) e.textContent = text; return e; }
  function table(head, rows) { var t = el('table'); t.className = 'fc-table'; var tr = el('tr'); head.forEach(function (h) { tr.appendChild(el('th', h)); }); t.appendChild(tr); rows.forEach(function (r) { var x = el('tr'); r.forEach(function (c) { x.appendChild(el('td', c == null ? '' : String(c))); }); t.appendChild(x); }); var w = el('div'); w.className = 'fc-table-wrap'; w.appendChild(t); return w; }
  async function call(action, body) {
    var r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(Object.assign({ action: action }, body || {})) });
    var j = await r.json().catch(function () { return {}; }); if (!r.ok) throw new Error(j.error || 'Request failed (' + r.status + ')'); return j;
  }
  var PLATS = Object.keys(window.ST_AD_RULES.platforms);
  $('aa-builtin').textContent = window.ST_AD_RULES.version;
  function fill(d) {
    var s = d.settings; state = d;
    $('aa-enabled').checked = d.enabled; $('aa-img').checked = s.image_generation;
    ['gpu', 'cpu', 'quality'].forEach(function (k) { var m = s.models[k] || {}; $('aa-' + k + '-id').value = m.id || ''; $('aa-' + k + '-file').value = m.file || ''; $('aa-' + k + '-mb').value = m.mb || ''; });
    $('aa-l-plat').value = s.limits.max_platforms; $('aa-l-desc').value = s.limits.max_description; $('aa-l-days').value = s.limits.max_calendar_days; $('aa-l-an').value = s.limits.analyses_per_hour;
    $('aa-langs').value = s.languages.join('\n');
    var pb = $('aa-plats'); pb.textContent = ''; PLATS.forEach(function (p) { var l = el('label'), c = el('input'); c.type = 'checkbox'; c.value = p; c.checked = s.platforms.indexOf(p) >= 0; l.appendChild(c); l.appendChild(document.createTextNode(' ' + window.ST_AD_RULES.platforms[p].name)); pb.appendChild(l); });
    var ro = d.role !== 'superadmin'; document.querySelectorAll('#aa-form input, #aa-form textarea, #aa-form button, #aa-rform input, #aa-rform textarea, #aa-rform button').forEach(function (x) { x.disabled = ro; });
    if (ro) $('aa-saved').textContent = 'You are an admin: you can view, only the superadmin can change settings.';
    var rb = $('aa-rules'); rb.textContent = '';
    rb.appendChild(d.rules.length ? table(['Version', 'Active', 'Notes', 'Published'], d.rules.map(function (r) { return [r.version, r.active ? 'Active' : '', r.notes || '', new Date(r.created_at).toLocaleString()]; })) : el('p', 'No custom versions published. The built-in rules (' + window.ST_AD_RULES.version + ') are in use.'));
    if (!$('aa-rjson').value) $('aa-rjson').value = JSON.stringify({ platforms: window.ST_AD_RULES.platforms, risk: window.ST_AD_RULES.risk }, null, 2);
    stats(d.stats);
  }
  function ms(v) { return v == null ? '' : v < 1000 ? v + ' ms' : (v / 1000).toFixed(1) + ' s'; }
  function stats(d) {
    var o = $('aa-stats'); o.textContent = '';
    var cards = el('div'); cards.className = 'aa-cards';
    [['Events', d.total], ['Successful', d.ok], ['Failed', d.failed], ['Last hour', d.last_hour], ['Counter storage', d.table_mb + ' MB']].forEach(function (c) { var x = el('div'); x.appendChild(el('b', String(c[1]))); x.appendChild(document.createTextNode(c[0])); cards.appendChild(x); });
    o.appendChild(cards);
    if (!d.total) { o.appendChild(el('p', 'No usage has been recorded in this period yet.')); return; }
    o.appendChild(el('h3', 'By feature')); o.appendChild(table(['Feature', 'Runs', 'Successful', 'Average time'], (d.features || []).map(function (x) { return [x.feature, x.n, x.ok, ms(x.avg_ms)]; })));
    o.appendChild(el('h3', 'Devices and models')); o.appendChild(table(['Device', 'Model', 'Runs', 'Average time'], (d.devices || []).map(function (x) { return [x.device, x.model || '', x.n, ms(x.avg_ms)]; })));
    o.appendChild(el('h3', 'Failures')); o.appendChild(table(['Feature', 'Error', 'Count', 'Last seen'], (d.errors || []).map(function (x) { return [x.feature, x.error || '', x.n, new Date(x.last_at).toLocaleString()]; })));
    o.appendChild(el('h3', 'Per day')); o.appendChild(table(['Day', 'Events', 'Failed'], (d.per_day || []).map(function (x) { return [x.day, x.n, x.failed]; })));
  }
  async function load() { msg.textContent = 'Loading…'; try { var d = await call('admin.get', { days: +$('aa-days').value }); fill(d); msg.textContent = 'Signed in as ' + d.role + '. Settings last saved ' + (d.updated_at ? new Date(d.updated_at).toLocaleString() : 'never') + '.'; $('aa-app').hidden = false; } catch (e) { msg.textContent = /relation|does not exist|st_adstudio/.test(e.message) ? 'AI Ad Studio is not set up yet: run supabase/adstudio.sql in Supabase.' : e.message; } }
  $('aa-days').addEventListener('change', load);
  $('aa-form').addEventListener('submit', async function (e) {
    e.preventDefault(); $('aa-saved').textContent = 'Saving…';
    var settings = { image_generation: $('aa-img').checked, models: {}, limits: { max_platforms: +$('aa-l-plat').value, max_description: +$('aa-l-desc').value, max_calendar_days: +$('aa-l-days').value, analyses_per_hour: +$('aa-l-an').value },
      languages: $('aa-langs').value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean), platforms: Array.prototype.map.call(document.querySelectorAll('#aa-plats input:checked'), function (x) { return x.value; }) };
    ['gpu', 'cpu', 'quality'].forEach(function (k) { var id = $('aa-' + k + '-id').value.trim(); if (!id) return; settings.models[k] = { id: id, file: $('aa-' + k + '-file').value.trim(), mb: +$('aa-' + k + '-mb').value, label: id.split('/').pop().replace(/-GGUF$/i, '').replace(/-/g, ' ') }; });
    try { await call('admin.set', { enabled: $('aa-enabled').checked, settings: settings }); $('aa-saved').textContent = 'Saved. Visitors get the new settings on their next page load.'; load(); } catch (er) { $('aa-saved').textContent = er.message; }
  });
  $('aa-rform').addEventListener('submit', async function (e) {
    e.preventDefault(); $('aa-rmsg').textContent = 'Publishing…';
    var rules; try { rules = JSON.parse($('aa-rjson').value); } catch (er) { $('aa-rmsg').textContent = 'The rules are not valid JSON: ' + er.message; return; }
    try { await call('admin.rules.publish', { version: $('aa-rv').value.trim(), notes: $('aa-rn').value.trim(), rules: rules }); $('aa-rmsg').textContent = 'Published and active.'; $('aa-rv').value = ''; load(); } catch (er) { $('aa-rmsg').textContent = er.message; }
  });
  $('aa-rbuiltin').addEventListener('click', async function () { try { await call('admin.rules.activate', { version: '' }); $('aa-rmsg').textContent = 'Custom rules deactivated: the built-in rules are in use.'; load(); } catch (er) { $('aa-rmsg').textContent = er.message; } });
  if (!window.supabase || !cfg.supabaseUrl) { msg.textContent = 'The account service is not available. Try again later.'; return; }
  var sb = window.supabase.createClient(cfg.supabaseUrl.replace(/\/$/, ''), cfg.supabaseAnonKey);
  sb.auth.getSession().then(function (r) {
    if (!r.data || !r.data.session) { msg.textContent = ''; msg.appendChild(document.createTextNode('Please ')); var a = el('a', 'log in'); a.href = '/login.html?next=' + encodeURIComponent(location.pathname); msg.appendChild(a); msg.appendChild(document.createTextNode(' with an administrator account.')); return; }
    token = r.data.session.access_token; load();
    sb.auth.onAuthStateChange(function (_e, s) { if (s) token = s.access_token; });
  });
})();
