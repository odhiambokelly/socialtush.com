/* SocialTush SSL certificate generator page (ssl-certificate-generator.html). The cryptography and the Let's Encrypt client are in cert-core.js. */
import { serverFetch, ENDPOINT } from './seo-audit.js?v=10';
import { h } from './seo-dom.js?v=1';
import * as C from './cert-core.js?v=2';

const $ = (id) => document.getElementById(id), live = $('ct-live');
const TEST = new URLSearchParams(location.search).get('practice') === '1', STORE = 'st-cert-order' + (TEST ? '-test' : '');
const day = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const store = { get() { try { return JSON.parse(localStorage.getItem(STORE)); } catch (e) { return null; } }, set(v) { try { if (v) localStorage.setItem(STORE, JSON.stringify(v)); else localStorage.removeItem(STORE); } catch (e) { /* private window */ } } };
let unsaved = false;
addEventListener('beforeunload', (e) => { if (unsaved) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- tabs ---------- */
const tabs = [...document.querySelectorAll('.ct-tabs [role=tab]')];
function tab(t, focus) { for (const x of tabs) { const on = x === t; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; $(x.getAttribute('aria-controls')).hidden = !on; } if (focus) t.focus(); }
tabs.forEach((t, i) => { t.addEventListener('click', () => { tab(t); history.replaceState(null, '', '#' + t.dataset.k); }); t.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); tab(tabs[(i + d + tabs.length) % tabs.length], true); } }); });
tab(tabs.find((t) => '#' + t.dataset.k === location.hash) || tabs[0]);

/* ---------- small parts ---------- */
function save(name, data, type = 'application/x-pem-file') {
  const a = h('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function copyBtn(text, label = 'Copy') {
  const b = h('button', { type: 'button', class: 'ct-copy', text: label });
  b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch (e) { b.textContent = 'Press Ctrl+C'; } setTimeout(() => { b.textContent = label; }, 1800); });
  return b;
}
const value = (label, text) => h('div', { class: 'ct-val' }, h('span', { text: label }), h('code', { text }), copyBtn(text));
function zip(files) {   // plain ZIP without compression
  const enc = new TextEncoder(), parts = [], dir = []; let at = 0;
  const crc = (u) => { let c = -1; for (const b of u) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const d = new Date(), dt = ((d.getFullYear() - 1980) << 25 | (d.getMonth() + 1) << 21 | d.getDate() << 16 | d.getHours() << 11 | d.getMinutes() << 5) >>> 0;
  const head = (sig, n, u, sum, extra) => { const v = new DataView(new ArrayBuffer(extra ? 46 : 30)); let o = 0; const w2 = (x) => { v.setUint16(o, x, true); o += 2; }, w4 = (x) => { v.setUint32(o, x, true); o += 4; };
    w4(sig); if (extra) w2(20); w2(20); w2(0x800); w2(0); w4(dt); w4(sum); w4(u.length); w4(u.length); w2(n.length); w2(0); if (extra) { w2(0); w2(0); w2(0); w4(0); w4(at); } return new Uint8Array(v.buffer); };
  for (const [name, text] of files) { const n = enc.encode(name), u = enc.encode(text), s = crc(u); dir.push(head(0x02014b50, n, u, s, true), n); parts.push(head(0x04034b50, n, u, s), n, u); at += 30 + n.length + u.length; }
  const size = dir.reduce((a, x) => a + x.length, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  return new Blob([...parts, ...dir, e.buffer], { type: 'application/zip' });
}
/** Result panel: the files with copy and download, and one ZIP. */
function filesPanel(files, zipName) {
  const list = files.map(([name, text, what, secret]) => h('li', null, h('div', null, h('b', { text: name }), h('span', { text: what })), h('div', { class: 'ct-fb' }, copyBtn(text), (() => { const b = h('button', { type: 'button', class: 'ct-copy', text: 'Download' }); b.addEventListener('click', () => { save(name, text); if (secret) unsaved = false; }); return b; })()),
    h('details', null, h('summary', { text: 'Show text' }), h('textarea', { readonly: true, rows: 7, spellcheck: 'false', 'aria-label': name }, text))));
  const all = h('button', { type: 'button', class: 'btn btn-primary', text: 'Download all files (ZIP)' });
  all.addEventListener('click', () => { save(zipName + '.zip', zip(files), 'application/zip'); unsaved = false; });
  unsaved = true;
  return [h('p', { class: 'dm-acts' }, all), h('p', { class: 'dm-note', text: 'Save the private key now. It was made on this device, we do not have a copy, and it is gone when you close this page. Never share it.' }), h('ul', { class: 'ct-files' }, list)];
}
const fileName = (n) => n.replace(/^\*\./, 'wildcard.').replace(/[^a-z0-9.-]/gi, '_');
function guard(form, run) {
  const err = form.querySelector('.dm-err'), go = form.querySelector('[type=submit]');
  form.addEventListener('submit', async (e) => { e.preventDefault(); err.hidden = true; go.disabled = true; try { await run(); } catch (x) { err.textContent = explain(x); err.hidden = false; live.textContent = ''; } finally { go.disabled = false; } });
}
const explain = (x) => x instanceof TypeError || x instanceof SyntaxError ? 'Let’s Encrypt or our server could not be reached. Check your connection and try again.' : x.message;

/* ---------- 1. trusted certificate ---------- */
const f1 = $('ct-free'), steps = $('ct-steps'), practice = $('ct-practice');
if (TEST) practice.hidden = false;
let acme = null, job = null;
const newAcme = (account) => new C.Acme({ directory: C.DIRECTORY[TEST ? 'test' : 'live'], account });
const method = () => f1.querySelector('[name=ct-method]:checked').value;
const q = new URLSearchParams(location.search).get('domain'); if (q) $('ct-names').value = q.slice(0, 250);
newAcme().terms().then((u) => { if (/^https:\/\//.test(u || '')) $('ct-terms').href = u; }).catch(() => {});

guard(f1, async () => {
  const names = C.parseNames($('ct-names').value, { wildcard: method() === 'dns' }), first = names[0];
  if ($('ct-www').checked && names.length === 1 && !/^(\*|www)\./.test(first)) names.push('www.' + first);
  if (!$('ct-agree').checked) { $('ct-agree').focus(); throw new Error('Tick the box to accept the Let’s Encrypt terms first.'); }
  live.textContent = 'Starting the order at Let’s Encrypt…';
  const old = store.get(); acme = newAcme(old && old.account);
  await acme.register();
  const order = await acme.order(names);
  job = { account: acme.account, order, names, method: method(), key: $('ct-key').value, at: Date.now() }; store.set(job);
  await proofStep();
});
async function proofStep() {
  const type = job.method === 'dns' ? 'dns-01' : 'http-01', proofs = await acme.proofs(job.order, type);
  live.textContent = '';
  f1.hidden = true; steps.hidden = false;
  const state = h('p', { class: 'ct-state', role: 'status' }), go = h('button', { type: 'button', class: 'btn btn-primary', text: proofs.length ? 'Check and get my certificate' : 'Get my certificate' }), back = h('button', { type: 'button', class: 'btn btn-ghost', text: 'Start over' });
  const items = proofs.map((p) => job.method === 'dns'
    ? h('li', null, h('h3', { text: (p.wildcard ? '*.' : '') + p.domain }), value('Type', 'TXT'), value('Name', '_acme-challenge.' + p.domain), value('Value', p.dns))
    : h('li', null, h('h3', { text: p.domain }), value('File name', p.token), value('Text inside', p.text), h('div', { class: 'ct-val' }, h('span', { text: 'Address' }), h('a', { href: 'http://' + p.domain + '/.well-known/acme-challenge/' + p.token, target: '_blank', rel: 'noopener', text: 'Open the file to test it' }), (() => { const b = h('button', { type: 'button', class: 'ct-copy', text: 'Download file' }); b.addEventListener('click', () => save(p.token, p.text, 'application/octet-stream')); return b; })())));
  const twice = job.method === 'dns' && new Set(proofs.map((p) => p.domain)).size < proofs.length;
  steps.replaceChildren(...[h('h2', { tabindex: '-1', text: proofs.length ? 'Prove the domain is yours' : 'Your domain is confirmed' }),
    proofs.length ? h('p', { text: job.method === 'dns' ? 'Sign in where your domain’s DNS is managed (your registrar, hosting or Cloudflare) and add ' + (proofs.length > 1 ? 'these TXT records' : 'this TXT record') + '. Some panels add the domain by themselves: then type only the part of the name before your domain.' : 'In your hosting file manager, open the website’s main folder (often public_html), create the folders .well-known and then acme-challenge inside it, and upload ' + (proofs.length > 1 ? 'these files' : 'this file') + ' there.' }) : null,
    twice ? h('p', { class: 'dm-note', text: 'Two records have the same name but different values. Add both and keep both.' }) : null,
    h('ol', { class: 'ct-proofs' }, items), h('p', { class: 'dm-acts' }, go, back), state,
    h('p', { class: 'dm-note', text: 'You can close this page and come back within 7 days on this browser: your order is kept here.' })].filter(Boolean));
  steps.querySelector('h2').focus({ preventScroll: true }); steps.scrollIntoView({ block: 'start', behavior: 'smooth' });
  back.addEventListener('click', () => { job = null; store.set({ account: acme.account }); steps.hidden = true; steps.replaceChildren(); f1.hidden = false; $('ct-names').focus(); });
  let key = null;   // one key for this order, also when a later step has to be tried again
  const run = async (force) => {
    go.disabled = back.disabled = true; state.className = 'ct-state is-busy'; let skip = null;
    try {
      if (!force) for (const p of proofs) {   // look first: failed tries at Let's Encrypt are limited
        state.textContent = 'Checking ' + p.domain + '…';
        const r = await C.steady(async () => (await serverFetch(ENDPOINT + '?' + new URLSearchParams({ mode: 'acme', kind: job.method, domain: p.domain, value: job.method === 'dns' ? p.dns : p.text, token: p.token }), { cache: 'no-store' })).json());
        if (r.found) continue;
        skip = h('button', { type: 'button', class: 'ct-copy', text: 'Ask Let’s Encrypt anyway' }); skip.addEventListener('click', () => run(true));
        throw new Error(p.domain + ': ' + (r.error ? r.message : job.method === 'dns' ? (r.partly ? 'the record is visible in some places but not everywhere yet. Wait a few minutes and try again.' : r.seen && r.seen.length ? 'a record is there, but with a different value. Copy the value again.' : 'the record is not visible yet. New records can take from a minute to an hour.') : 'the file was not found. ' + (r.why || '')));
      }
      for (const p of proofs) { state.textContent = 'Let’s Encrypt is confirming ' + p.domain + '…'; await acme.confirm(p); }
      state.textContent = 'Making your private key on this device…';
      key = key || await C.makeKey(job.key); const csr = await C.makeCsr(key, job.names);
      state.textContent = 'Let’s Encrypt is issuing your certificate…';
      const chain = await acme.finish(job.order, csr);
      if (!await C.certFits(key, C.unpem(C.splitChain(chain)[0]))) { store.set({ account: acme.account }); throw new Error('This order was already finished in an earlier visit, and its private key is gone. Choose Start over to get a new certificate. Your proof is still accepted, so it is quick.'); }
      await done(key, chain);
    } catch (x) {
      if (['unauthorized', 'connection', 'dns', 'caa'].includes(x.kind)) { state.className = 'ct-state is-bad'; state.replaceChildren(explain(x), ' This order is closed now. Correct the problem, then choose Start over.'); back.disabled = false; store.set({ account: acme.account }); return; }
      state.className = 'ct-state is-bad'; state.replaceChildren(explain(x), ...(skip ? [' ', skip] : [])); go.disabled = back.disabled = false;
    }
  };
  go.addEventListener('click', () => run(false));
}
async function done(key, chain) {
  const certs = C.splitChain(chain), { from, to } = C.certDates(C.unpem(certs[0])), host = job.names[0].replace(/^\*\./, ''), names = job.names;
  const files = [['private.key', await C.keyPem(key), 'Private key. Keep it secret.', true], ['certificate.crt', certs[0] + '\n', 'Your certificate'], ['ca_bundle.crt', certs.slice(1).join('\n') + '\n', 'Let’s Encrypt’s own certificates'], ['fullchain.pem', certs.join('\n') + '\n', 'Both together, for Nginx and newer Apache']];
  store.set({ account: acme.account }); job = null;
  const again = new Date(+from + (to - from) * 2 / 3), cal = h('button', { type: 'button', class: 'btn btn-ghost', text: 'Add a renewal reminder' });
  cal.addEventListener('click', () => { const d = (x) => x.toISOString().slice(0, 10).replace(/-/g, ''); save('renew-ssl-' + fileName(host) + '.ics', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SocialTush//SSL//EN', 'BEGIN:VEVENT', 'UID:' + crypto.randomUUID() + '@socialtush.com', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]|\.\d+/g, ''), 'DTSTART;VALUE=DATE:' + d(again), 'SUMMARY:Renew the SSL certificate of ' + host, 'DESCRIPTION:It expires on ' + day(to) + '. Make a new one at https://socialtush.com/ssl-certificate-generator', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Renew SSL', 'TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n'), 'text/calendar'); });
  steps.replaceChildren(h('span', { class: 'dm-tag is-available', text: TEST ? 'Practice certificate' : 'Certificate issued' }), h('h2', { tabindex: '-1', text: 'Your certificate is ready' }),
    h('p', null, 'It covers ', h('b', { text: names.join(', ') }), ' and is valid until ', h('b', { text: day(to) }), '. It does not renew by itself: make a new one around ' + day(again) + '.'),
    ...filesPanel(files, 'ssl-' + fileName(host)), h('p', { class: 'dm-acts' }, cal, h('a', { class: 'btn btn-ghost', href: 'ssl-checker?url=' + encodeURIComponent(host), target: '_blank', text: 'Check it after installing' })), h('p', { class: 'dm-note', text: 'You can now remove the TXT record or the uploaded file you added as proof.' }));
  steps.querySelector('h2').focus({ preventScroll: true }); steps.scrollIntoView({ block: 'start', behavior: 'smooth' }); live.textContent = 'Your certificate is ready.'; if (!TEST) document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: 'Certificate for ' + names.join(', ') } }));
}
{ // an order that was started earlier in this browser
  const s = store.get();
  if (s && s.order && Date.now() - s.at < 6.5 * 864e5) {
    const box = $('ct-resume'), yes = h('button', { type: 'button', class: 'btn btn-primary', text: 'Continue' }), no = h('button', { type: 'button', class: 'btn btn-ghost', text: 'Remove' }), say = h('p', { class: 'dm-err', role: 'alert', hidden: true });
    box.replaceChildren(h('p', null, 'You have an unfinished order for ', h('b', { text: s.names.join(', ') }), '.'), h('p', { class: 'dm-acts' }, yes, no), say); box.hidden = false;
    no.addEventListener('click', () => { store.set({ account: s.account }); box.hidden = true; });
    yes.addEventListener('click', async () => { yes.disabled = true; try { job = s; acme = newAcme(s.account); await proofStep(); box.hidden = true; } catch (x) { say.textContent = explain(x); say.hidden = false; job = null; yes.disabled = false; } });
  }
}

/* ---------- 2. CSR and 3. self-signed ---------- */
function result(box, title, text, files, zipName) { document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: title.replace(/^Your (.*) is ready$/, '$1') } })); box.replaceChildren(h('h2', { tabindex: '-1', text: title }), h('p', { text }), ...filesPanel(files, zipName)); box.hidden = false; box.querySelector('h2').focus({ preventScroll: true }); box.scrollIntoView({ block: 'start', behavior: 'smooth' }); live.textContent = title + '.'; }
guard($('ct-csr'), async () => {
  const names = C.parseNames($('cs-names').value), v = (i) => $(i).value.trim(), c = v('cs-c').toUpperCase();
  if (c && !/^[A-Z]{2}$/.test(c)) throw new Error('The country is a two-letter code, for example KE or US.');
  const key = await C.makeKey($('cs-key').value), csr = C.pem('CERTIFICATE REQUEST', await C.makeCsr(key, names, { C: c, ST: v('cs-st'), L: v('cs-l'), O: v('cs-o') }));
  result($('cs-out'), 'Your CSR is ready', 'Paste the CSR into your certificate seller’s form. Keep the private key for the day you install the certificate.', [['private.key', await C.keyPem(key), 'Private key. Keep it secret.', true], ['request.csr', csr, 'Certificate signing request']], 'csr-' + fileName(names[0]));
});
guard($('ct-self'), async () => {
  const names = C.parseNames($('se-names').value, { local: true }), days = Math.round(+$('se-days').value);
  if (!(days >= 1 && days <= 3650)) throw new Error('Choose between 1 and 3650 days.');
  const key = await C.makeKey($('se-key').value), crt = C.pem('CERTIFICATE', await C.selfSigned(key, names, days));
  result($('se-out'), 'Your test certificate is ready', 'Browsers show a warning for self-signed certificates, so use it only on your own computer or test server.', [['private.key', await C.keyPem(key), 'Private key. Keep it secret.', true], ['certificate.crt', crt, 'Self-signed certificate, valid for ' + days + ' days']], 'self-signed-' + fileName(names[0]));
});
