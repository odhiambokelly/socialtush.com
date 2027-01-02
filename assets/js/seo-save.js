/* SocialTush /seo: keeps saved work in the visitor's account. Without a login the work lives only in this tab.
   Every save names the version it is based on, so two open devices never overwrite each other: they are merged. */
import { h } from './seo-ui.js?v=1';
import { client, currentUser, notSetUp } from './st-store.js?v=1';
import { mergeSaved } from './seo-plus-core.js?v=1';

const KINDS = ['favs', 'ranks', 'aichecks', 'folios'], HANDOFF = 'st-seo-handoff', DAY = 864e5;
const read = (s, k) => { try { return JSON.parse(s.getItem(k)); } catch (e) { return null; } }, put = (s, k, v) => { try { s.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }, drop = (s, k) => { try { s.removeItem(k); } catch (e) { /* storage is off */ } };
const full = (v) => !!v && typeof v === 'object' && Object.keys(v).length > 0;
const mem = {}, rev = {}, dirty = new Set(); let user = null, sb = null, mode = 'guest', busyNow = null, timer = 0, retry = 0, el = null, note = null;

/** work made in this tab before login, or carried over by the Log in link */
function guestWork() { const o = {}, c = read(localStorage, HANDOFF); for (const k of KINDS) { const v = read(sessionStorage, 'st-seo-' + k); if (full(v)) o[k] = v; else if (c && Date.now() - c.at < DAY && full(c.work && c.work[k])) o[k] = c.work[k]; } return o; }
const clearGuest = () => { KINDS.forEach((k) => drop(sessionStorage, 'st-seo-' + k)); drop(localStorage, HANDOFF); };
/** work saved on this device by the earlier version of the page */
function oldWork() { const o = {}; for (const k of KINDS) { const v = read(localStorage, 'st-seo-' + k); if (full(v)) o[k] = v; } return o; }

export const saved = {
  get(k, d) { return mem[k] ??= d; },
  /** false only when nothing at all could be kept */
  set(k, v) { mem[k] = v; if (mode === 'account') { dirty.add(k); paint('Saving…'); clearTimeout(timer); timer = setTimeout(flush, 500); return true; } const ok = put(mode === 'off' ? localStorage : sessionStorage, 'st-seo-' + k, v); paint(); return ok; },
  note() { return mode === 'account' ? 'Saved in your account.' : mode === 'off' ? 'Saved on this device.' : 'Log in to keep this. Without a login it is gone when you close this tab.'; }
};

const hasLogin = () => { try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^sb-.+-auth-token$/.test(k)) return true; } } catch (e) { /* storage is off */ } return false; };
export async function loadSaved(bar) {
  el = bar; const g = guestWork();
  /* nobody is logged in here: show the tools at once, without loading the account library */
  if (!hasLogin()) { Object.assign(mem, oldWork(), g); return paint(); }
  const soon = (p) => Promise.race([p, new Promise((_, no) => setTimeout(no, 8000, new Error('slow')))]); let got;
  try { user = await soon(currentUser()); if (!user) { Object.assign(mem, oldWork(), g); return paint(); } sb = await client(); got = await soon(sb.from('seo_saved').select('kind,data,rev').then((r) => r)); }
  catch (e) { mode = 'fail'; Object.assign(mem, g); return paint(); }
  sb.auth.onAuthStateChange((e, s) => { const now = s && s.user ? s.user.id : null; if (e !== 'INITIAL_SESSION' && user && now !== user.id) { dirty.clear(); location.reload(); } });
  const { data, error } = got;
  if (error) { mode = notSetUp(error) ? 'off' : 'fail'; Object.assign(mem, mode === 'off' ? oldWork() : {}, g); return paint(); }
  mode = 'account'; for (const r of data) { mem[r.kind] = r.data; rev[r.kind] = r.rev; }
  for (const k in g) { mem[k] = mem[k] ? mergeSaved(g[k], mem[k]) : g[k]; dirty.add(k); }
  paint(); if (dirty.size) flush();   /* in the background: the tools do not wait for it */
}

async function flush() {
  clearTimeout(timer); if (busyNow) return busyNow; if (!dirty.size) return; let bad = null;
  busyNow = (async () => {
    for (const k of [...dirty]) {
      dirty.delete(k);
      try { await push(k); } catch (e) { dirty.add(k); bad = e; break; }
    }
  })(); await busyNow; busyNow = null;
  if (bad) { const big = bad.code === '23514'; paint(big ? 'This is too much to save. Export it and remove something old.' : 'Could not save yet. Keep this page open; we keep trying.', true); if (!big) timer = setTimeout(flush, Math.min(60000, 3000 * 2 ** retry++)); return; }
  retry = 0; if (dirty.size) return flush(); clearGuest(); paint('All changes saved at ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) + '.');
}
async function push(k) {
  const t = sb.from('seo_saved');
  for (let i = 0; i < 4; i++) {
    const r = rev[k] ? await t.update({ data: mem[k] }).eq('user_id', user.id).eq('kind', k).eq('rev', rev[k]).select('rev') : await sb.from('seo_saved').insert({ kind: k, data: mem[k] }).select('rev');
    if (r.error && r.error.code !== '23505') throw r.error;
    if (!r.error && r.data.length) { rev[k] = r.data[0].rev; return; }
    /* another device saved in between: take its version in, then save both */
    const now = await sb.from('seo_saved').select('data,rev').eq('kind', k).maybeSingle(); if (now.error) throw now.error;
    if (!now.data) { rev[k] = 0; continue; }
    mergeSaved(mem[k], now.data.data); rev[k] = now.data.rev; document.dispatchEvent(new CustomEvent('sx-merged', { detail: k }));
  }
  throw new Error('busy');
}
addEventListener('online', () => { if (dirty.size) flush(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && dirty.size) flush(); });
addEventListener('beforeunload', (e) => { if (mode === 'account' && (dirty.size || busyNow)) { flush(); e.preventDefault(); } });

function paint(text, err) {
  if (!el) return; if (text !== undefined) note = { text, err }; el.hidden = false; el.classList.toggle('err', mode === 'fail' || !!(note && note.err));
  const go = (page, t, cls) => h('a', { class: 'btn btn-s ' + cls, href: page + '?next=seo.html', text: t, onclick: () => { const w = {}; for (const k of KINDS) { const v = read(sessionStorage, 'st-seo-' + k); if (full(v)) w[k] = v; } if (full(w)) put(localStorage, HANDOFF, { at: Date.now(), work: w }); } });
  const old = mode === 'account' ? oldWork() : {};
  const say = { guest: () => [h('span', { text: 'Every tool works without an account. Log in to keep your keywords, rankings and portfolios.' }), h('span', { class: 'push' }, go('login.html', 'Log in', 'btn-primary'), ' ', go('signup.html', 'Create free account', 'btn-ghost'))],
    fail: () => [h('span', { text: 'Your saved work could not be loaded, so nothing new is saved. Reload the page to try again.' }), h('span', { class: 'push' }, h('button', { type: 'button', class: 'btn btn-primary btn-s', text: 'Reload', onclick: () => location.reload() }))],
    off: () => [h('span', { text: 'You are logged in, but saving to accounts is not ready yet. Your work is kept on this device.' })],
    account: () => [h('span', {}, h('b', { text: 'Logged in as ' + user.email + '. ' }), (note && note.text) || 'Your work is saved in your account.'), full(old) ? h('span', { class: 'push' }, h('button', { type: 'button', class: 'btn btn-ghost btn-s', text: 'Add earlier work from this device', onclick: async (e) => { e.target.disabled = true; for (const k in old) { mem[k] = mem[k] ? mergeSaved(mem[k], old[k]) : old[k]; dirty.add(k); } await flush(); if (!dirty.size) { for (const k in old) drop(localStorage, 'st-seo-' + k); location.reload(); } else e.target.disabled = false; } })) : null] }[mode];
  el.replaceChildren(...say().filter(Boolean));
}
