/**
 * SocialTush website monitoring page.
 * Lists the signed-in user's monitors (Supabase, owner-only) and lets them add, pause and delete
 * them. Refuses to add monitors until the seo-monitor Edge Function answers a ping, so nobody is
 * told their site is watched when the checker is not running.
 */
import { client, currentUser, notSetUp } from './st-store.js?v=1';
import { h } from './seo-dom.js?v=1';

const root = document.getElementById('mon-root');
const cfg = window.SOCIALTUSH_AUTH || {};
const FN = (cfg.supabaseUrl || '').replace(/\/$/, '') + '/functions/v1/seo-monitor';
const MAX = 5;

const fmt = (iso) => iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const ago = (iso) => { if (!iso) return 'never'; const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
const msg = (text, cls = 'stt-limit') => h('p', { class: cls, role: 'status', text });

async function ping() {
  if (!cfg.supabaseUrl) return false;
  try {
    const r = await fetch(FN + '?action=ping', { headers: { apikey: cfg.supabaseAnonKey }, signal: AbortSignal.timeout(8000) });
    const j = await r.json().catch(() => null);
    return !!(r.ok && j && j.ok && j.service === 'seo-monitor' && j.email === true); // no email key = no alerts, so do not accept monitors
  } catch (e) { return false; }
}

function normUrl(v) {
  let s = String(v || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try { const u = new URL(s); if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return null; u.hash = ''; return u.href; } catch (e) { return null; }
}

function snapshotView(s, paused) {
  if (!s) return h('p', { class: 'stt-muted', text: paused ? 'Paused before the first check.' : 'Waiting for the first check (within 10 minutes of adding).' });
  const row = (k, v) => h('div', { class: 'mon-kv' }, h('span', { text: k }), h('b', { text: v == null || v === '' ? '(none)' : String(v) }));
  return h('div', { class: 'mon-snap' },
    row('Status', s.status ? 'HTTP ' + s.status + (s.redirects ? ' after ' + s.redirects + ' redirect(s)' : '') : (s.error || 'no answer')),
    s.finalUrl && s.finalUrl !== s.url ? row('Ends at', s.finalUrl) : null,
    row('Title', s.title), row('Description', s.description), row('Canonical', s.canonical),
    row('Indexable', s.noindex ? 'No (noindex)' : 'Yes'),
    s.blocked !== undefined ? row('robots.txt', s.blocked ? 'Blocks Google from this page' : 'Allows this page') : null,
    typeof s.sslDays === 'number' ? row('SSL certificate', s.sslDays + ' days left' + (s.sslTrusted === false ? ' (not trusted)' : '')) : null);
}

function eventsView(events) {
  if (!events.length) return null;
  return h('details', { class: 'mon-events' }, h('summary', { text: 'History (' + events.length + ')' }),
    h('ul', null, events.map((e) => h('li', null,
      h('span', { class: 'stt-muted', text: fmt(e.created_at) + ' · ' }),
      e.kind === 'baseline' ? 'First check saved as the starting point.' : e.kind === 'test' ? 'Test email sent.' :
        h('span', null, e.changes.map((c) => c.label).join('; ') + (e.emailed ? ' (emailed)' : ''))))));
}

async function render(sb, user, up) {
  const [{ data: mons, error }, { data: evs }] = await Promise.all([
    sb.from('seo_monitors').select('id,url,label,frequency,paused,created_at,last_run_at,last_ok_at,last_error,next_run_at,snapshot').order('created_at'),
    sb.from('seo_monitor_events').select('monitor_id,created_at,kind,changes,emailed').order('created_at', { ascending: false }).limit(200)
  ]);
  if (error) {
    root.replaceChildren(msg(notSetUp(error) ? 'Monitoring is not switched on yet. Please check back soon.' : 'Could not load your monitors: ' + error.message, 'stt-err'));
    return;
  }
  const status = h('p', { class: 'stt-limit', role: 'status', 'aria-live': 'polite' });
  const list = mons.map((m) => {
    const mine = (evs || []).filter((e) => e.monitor_id === m.id);
    const toggle = async () => { const { error: e } = await sb.from('seo_monitors').update({ paused: !m.paused }).eq('id', m.id); if (e) status.textContent = e.message; else render(sb, user, up); };
    const del = async () => { if (!confirm('Stop monitoring ' + m.url + '? Its history will be deleted.')) return; const { error: e } = await sb.from('seo_monitors').delete().eq('id', m.id); if (e) status.textContent = e.message; else render(sb, user, up); };
    const freq = h('select', { 'aria-label': 'How often to check', onchange: async (ev) => { const { error: e } = await sb.from('seo_monitors').update({ frequency: ev.target.value }).eq('id', m.id); status.textContent = e ? e.message : 'Saved. The new schedule starts after the next check.'; } },
      h('option', { value: 'daily', text: 'Daily', selected: m.frequency === 'daily' ? '' : null }), h('option', { value: 'weekly', text: 'Weekly', selected: m.frequency === 'weekly' ? '' : null }));
    return h('article', { class: 'stt-card mon-item' + (m.paused ? ' paused' : '') },
      h('div', { class: 'mon-head' },
        h('div', { class: 'mon-title' }, h('b', { text: m.label || new URL(m.url).hostname }), h('a', { href: m.url, target: '_blank', rel: 'noopener nofollow', text: m.url })),
        h('div', { class: 'mon-actions' }, freq,
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: toggle, text: m.paused ? 'Resume' : 'Pause' }),
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: del, text: 'Delete' }))),
      h('p', { class: 'stt-muted mon-meta', text: (m.paused ? 'Paused · ' : '') + 'Last checked ' + ago(m.last_ok_at) + (m.paused ? '' : ' · next check around ' + fmt(m.next_run_at)) }),
      m.last_error ? msg(m.last_error + ' We will try again at the next check.', 'stt-warn') : null,
      snapshotView(m.snapshot, m.paused), eventsView(mine));
  });

  const input = h('input', { type: 'text', inputmode: 'url', placeholder: 'https://example.com/page', 'aria-label': 'Page address to monitor', required: '', maxlength: '2048', autocomplete: 'url' });
  const label = h('input', { type: 'text', placeholder: 'Name (optional)', 'aria-label': 'Name for this monitor', maxlength: '80' });
  const freq = h('select', { 'aria-label': 'How often to check' }, h('option', { value: 'daily', text: 'Check daily' }), h('option', { value: 'weekly', text: 'Check weekly' }));
  const full = mons.length >= MAX;
  const form = h('form', { class: 'stt-card mon-add', onsubmit: async (e) => {
    e.preventDefault();
    const url = normUrl(input.value);
    if (!url) { status.textContent = 'Enter a full web address, for example https://example.com/page.'; input.focus(); return; }
    const { error: err } = await sb.from('seo_monitors').insert({ url, label: label.value.trim() || null, frequency: freq.value });
    if (err) { status.textContent = err.code === '23505' ? 'You already monitor that page.' : err.message; return; }
    document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: 'Started monitoring ' + url } }));
    render(sb, user, up);
  } },
    h('h2', { text: 'Add a page to monitor' }),
    !up ? msg('The checker is offline right now, so new monitors cannot be added. Your existing monitors are kept.', 'stt-warn') : null,
    h('div', { class: 'mon-fields' }, input, label, freq, h('button', { type: 'submit', class: 'btn btn-primary', disabled: !up || full ? '' : null, text: 'Start monitoring' })),
    h('p', { class: 'stt-muted', text: full ? 'You are monitoring ' + MAX + ' pages, the most we allow for free. Delete one to add another.' : 'You can monitor up to ' + MAX + ' pages for free. ' + (MAX - mons.length) + ' left.' }));

  const test = mons.length && up ? h('button', { type: 'button', class: 'btn btn-ghost', text: 'Send me a test email', onclick: async (e) => {
    const b = e.currentTarget; b.disabled = true; status.textContent = 'Sending…';
    try {
      const { data } = await sb.auth.getSession();
      const r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + data.session.access_token }, body: JSON.stringify({ action: 'test-email' }) });
      const j = await r.json().catch(() => ({}));
      status.textContent = j.message || (r.ok ? 'Sent.' : 'Could not send the test email.');
    } catch (err) { status.textContent = 'Could not reach the checker. Please try again.'; }
    b.disabled = false;
  } }) : null;

  root.replaceChildren(
    h('p', { class: 'mon-who' }, 'Alerts go to ', h('b', { text: user.email }), user.email_confirmed_at ? null : h('span', { class: 'stt-warn', text: ' (confirm this address to receive alerts)' }), ' ', test),
    status, form, ...(list.length ? list : [h('p', { class: 'stt-muted', text: 'No monitors yet. Add your homepage and your most important pages.' })]));
}

(async () => {
  const sb = await client().catch(() => null);
  if (!sb) { root.replaceChildren(msg('Accounts are not available right now.', 'stt-err')); return; }
  const user = await currentUser();
  if (!user) {
    root.replaceChildren(h('div', { class: 'stt-card' }, h('h2', { text: 'Sign in to set up monitoring' }),
      h('p', { text: 'Monitoring is free with a SocialTush account. We check your pages and email you when something important changes.' }),
      h('p', null, h('a', { class: 'btn btn-primary', href: 'login.html?next=seo-monitor.html', text: 'Sign in or create an account' }))));
    return;
  }
  root.replaceChildren(msg('Loading your monitors…'));
  const up = await ping();
  await render(sb, user, up);
})();
