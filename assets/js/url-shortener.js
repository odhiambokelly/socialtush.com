/* SocialTush URL shortener page. Short links are stored by server/short-links/worker.js (Cloudflare Worker on /go/*).
   The private key that lets you edit a link is kept only in this browser. */
import qrcode from '../vendor/qrcode-generator-2.0.4.js';

const API = '/go/api/', STORE = 'st-short-links', SHOW = 'socialtush.com/go/';
const $ = (id) => document.getElementById(id);
const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props || {}); n.append(...kids); return n; };
const load = () => { try { const v = JSON.parse(localStorage.getItem(STORE) || '[]'); return Array.isArray(v) ? v.filter((x) => x && x.slug && x.key) : []; } catch { return []; } };
let canSave = true;
const save = (v) => { try { localStorage.setItem(STORE, JSON.stringify(v.slice(0, 200))); } catch { canSave = false; } };
const full = (slug) => 'https://' + SHOW + slug;
let links = load(), stats = {};

async function call(name, body) {
  let r, j;
  try { r = await fetch(API + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw new Error('No connection. Check your internet and try again.'); }
  try { j = await r.json(); } catch { throw new Error('The short link service is not available right now. Please try again in a few minutes.'); }
  if (!r.ok) throw new Error(j.error || 'That did not work. Please try again.');
  return j;
}
async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); }
  catch { const t = el('textarea', { value: text }); document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); }
  const old = btn.textContent; btn.textContent = 'Copied'; $('us-live').textContent = 'Short link copied.';
  setTimeout(() => { btn.textContent = old; }, 1600);
}
function qr(slug) {
  const q = qrcode(0, 'M'); q.addData(full(slug)); q.make();
  const n = q.getModuleCount(), s = Math.ceil(720 / (n + 8)), c = el('canvas', { width: (n + 8) * s, height: (n + 8) * s }), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#14201f';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) x.fillRect((k + 4) * s, (r + 4) * s, s, s);
  c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'QR code for ' + SHOW + slug);
  return c;
}
function button(text, fn, cls) { const b = el('button', { type: 'button', className: cls || 'us-act', textContent: text }); b.addEventListener('click', () => fn(b)); return b; }

/* ---------- create ---------- */
const nameBox = $('us-name'), urlBox = $('us-url'), go = $('us-go'), err = $('us-err');
const tidy = (s) => s.toLowerCase().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-{2,}/g, '-').slice(0, 40);
nameBox.addEventListener('input', () => { const t = tidy(nameBox.value); if (t !== nameBox.value) nameBox.value = t; $('us-see').textContent = SHOW + (t || 'your-name'); });
function fail(msg) { err.textContent = msg; err.hidden = !msg; const bad = /name/i.test(msg) && nameBox.value ? nameBox : urlBox; [urlBox, nameBox].forEach((i) => i.removeAttribute('aria-invalid')); if (msg) { bad.setAttribute('aria-invalid', 'true'); bad.focus(); } }

$('us-form').addEventListener('submit', async (e) => {
  e.preventDefault(); if (go.disabled) return;
  fail(''); go.disabled = true; go.textContent = 'Shortening\u2026';
  try {
    const slug = nameBox.value.replace(/^-+|-+$/g, '');
    const r = await call('create', { url: urlBox.value, slug: slug || undefined });
    links = [{ slug: r.slug, key: r.key, url: r.url, at: Date.now() }, ...links]; save(links); stats[r.slug] = { clicks: 0, week: 0, status: 'active' };
    result(r); list(); document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: full(r.slug) + ' → ' + r.url, text: 'Short link: https://' + full(r.slug).replace(/^https?:\/\//, '') + '\nOpens: ' + r.url } })); $('us-form').reset(); $('us-see').textContent = SHOW + 'your-name';
  } catch (x) { fail(x.message); }
  go.disabled = false; go.textContent = 'Shorten link';
});
function result(r) {
  const box = $('us-result'), before = r.url.length, after = full(r.slug).length;
  const a = el('a', { href: full(r.slug), target: '_blank', rel: 'noopener', className: 'us-big', textContent: SHOW + r.slug });
  const c = qr(r.slug);
  const dl = button('Download QR code', () => { const d = el('a', { href: c.toDataURL('image/png'), download: r.slug + '-qr.png' }); d.click(); });
  const wa = el('a', { className: 'us-act', href: 'https://wa.me/?text=' + encodeURIComponent(full(r.slug)), target: '_blank', rel: 'noopener', textContent: 'Share on WhatsApp' });
  box.replaceChildren(
    el('div', { className: 'us-rmain' }, el('h2', { textContent: 'Your short link is ready' }), a,
      el('p', { className: 'us-to', textContent: 'Opens ' + r.url }), el('p', { className: 'us-to', textContent: before > after ? before + ' characters down to ' + after + '.' : '' }),
      el('div', { className: 'us-acts' }, button('Copy link', (b) => copy(full(r.slug), b), 'btn btn-primary'), wa, dl)), c);
  if (!canSave) box.append(el('p', { className: 'us-warn', textContent: 'Your browser is not saving data, so you will not be able to edit this link later.' }));
  box.hidden = false; box.focus({ preventScroll: true }); box.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  $('us-live').textContent = 'Your short link is ready: ' + SHOW + r.slug;
}

/* ---------- my links ---------- */
function list() {
  $('us-mine').hidden = !links.length;
  $('us-list').replaceChildren(...links.map((l) => {
    const s = stats[l.slug], li = el('li', { className: 'us-item' }), note = el('p', { className: 'us-note', role: 'status' });
    const n = s && s.status === 'blocked' ? 'Turned off for safety' : s ? (s.clicks === 1 ? '1 click' : s.clicks.toLocaleString('en-US') + ' clicks') + ' \u00b7 ' + s.week.toLocaleString('en-US') + ' in the last 7 days' : 'Clicks not loaded';
    const edit = button('Change address', () => {
      if (li.querySelector('form')) { li.querySelector('form').remove(); return; }
      const i = el('input', { type: 'text', inputMode: 'url', value: l.url, autocomplete: 'off', spellcheck: false }); i.setAttribute('aria-label', 'New address for ' + l.slug);
      const f = el('form', { className: 'us-edit' }, i, el('button', { type: 'submit', className: 'btn btn-primary', textContent: 'Save' }));
      f.addEventListener('submit', async (e) => { e.preventDefault(); note.textContent = 'Saving\u2026'; try { const r = await call('update', { slug: l.slug, key: l.key, url: i.value }); l.url = r.url; save(links); list(); $('us-live').textContent = 'Address changed.'; } catch (x) { note.textContent = x.message; } });
      li.append(f); i.focus(); i.select();
    });
    const del = button('Delete', async (b) => {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Delete for everyone?'; setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Delete'; }, 4000); return; }
      b.disabled = true;
      try { await call('delete', { slug: l.slug, key: l.key }); } catch (x) { if (!/not found/.test(x.message)) { note.textContent = x.message; b.disabled = false; return; } }
      links = links.filter((x) => x !== l); save(links); list(); $('us-live').textContent = 'Short link deleted.';
    }, 'us-act us-del');
    li.append(el('div', { className: 'us-row' }, el('a', { href: full(l.slug), target: '_blank', rel: 'noopener', textContent: SHOW + l.slug }), el('span', { className: 'us-n', textContent: n })),
      el('p', { className: 'us-to', textContent: l.url }), el('div', { className: 'us-acts' }, button('Copy', (b) => copy(full(l.slug), b)), button('QR code', () => { result(l); }), edit, del), note);
    return li;
  }));
}
async function refresh() {
  if (!links.length) return;
  try {
    for (let i = 0; i < links.length; i += 50) {
      const r = await call('stats', { items: links.slice(i, i + 50).map((l) => ({ slug: l.slug, key: l.key })) });
      r.items.forEach((s) => { stats[s.slug] = s; });
    }
    if (!$('us-list').querySelector('form')) list();
  } catch { /* the list still works without the numbers */ }
}
$('us-refresh').addEventListener('click', async (e) => { e.target.disabled = true; await refresh(); e.target.disabled = false; $('us-live').textContent = 'Click numbers updated.'; });
list(); refresh();
