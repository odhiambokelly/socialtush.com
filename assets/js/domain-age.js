/* SocialTush domain age checker and availability check (domain-age-checker.html). Registry data comes from server/seo-fetch/domain.php. */
import { serverFetch, ENDPOINT, remote } from './seo-audit.js?v=10';
import { h } from './seo-dom.js?v=1';
import { age, readRdap, statusText, dropping, alternatives } from './domain-core.js?v=1';

const $ = (id) => document.getElementById(id);
const form = $('dm-form'), input = $('dm-q'), go = $('dm-go'), err = $('dm-err'), out = $('dm-out'), live = $('dm-live');
let run = 0, timer = 0;
const num = (n) => n.toLocaleString('en-US');
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const plural = (n, w) => num(n) + ' ' + w + (n === 1 ? '' : 's');

async function ask(mode, params) {
  const r = await serverFetch(ENDPOINT + '?' + new URLSearchParams({ mode, ...params }), { cache: 'no-store' });
  const d = await r.json();
  if (d.error) throw new Error(d.message || 'The check could not be finished. Please try again.');
  return d;
}
async function lookup(domain) {
  const d = await ask('domain', { domain });
  if (!d.ask) return d;
  try {   // the registry limits our server: ask it from this browser
    const r = await fetch(d.ask, { headers: { Accept: 'application/rdap+json' }, signal: AbortSignal.timeout(9000), referrerPolicy: 'no-referrer' });
    const x = readRdap(r.status, r.headers.get('content-type'), await r.text(), d.domain);
    if (x.state === 'unknown' || (x.state === 'available' && d.state === 'registered')) return d;
    for (const k in x) if (x[k] != null && !(Array.isArray(x[k]) && !x[k].length)) d[k] = x[k];
    d.source = { type: 'RDAP', server: new URL(d.ask).hostname };
  } catch (e) { /* keep the server's answer */ }
  return d;
}

const row = (k, ...v) => h('div', null, h('dt', { text: k }), h('dd', null, ...v));
function ageBlock(d) {
  const from = Date.parse(d.created.t), units = [['years', 'Years'], ['months', 'Months'], ['days', 'Days'], ['hours', 'Hours'], ['minutes', 'Minutes'], ['seconds', 'Seconds']];
  const cells = units.map(([k, t]) => { const b = h('b', { text: '0' }); return [k, t, b, h('li', { class: 'dm-u-' + k }, b, h('span', { text: t }))]; });
  const tm = h('b'), td = h('b'), ts = h('b'), spoken = age(from, Date.now());
  const tick = () => {
    const a = age(from, Date.now());
    for (const [k, t, b, li] of cells) { b.textContent = a[k]; li.lastChild.textContent = a[k] === 1 ? t.slice(0, -1) : t; }
    tm.textContent = num(a.totalMonths); td.textContent = num(a.totalDays); ts.textContent = num(a.totalSeconds);
  };
  tick(); clearInterval(timer); timer = setInterval(tick, 1000);
  return h('div', { class: 'dm-age' }, h('h3', { text: 'Domain age' }), h('p', { class: 'dm-sr', text: [plural(spoken.years, 'year'), plural(spoken.months, 'month'), plural(spoken.days, 'day')].join(', ') }),
    h('ul', { class: 'dm-units', 'aria-hidden': 'true' }, cells.map((c) => c[3])),
    h('p', { class: 'dm-totals' }, 'In total: ', tm, ' months, ', td, ' days or ', ts, ' seconds.'),
    d.created.exact ? null : h('p', { class: 'dm-note', text: 'This registry publishes the date without the time, so the clock counts from midnight UTC on that day.' }));
}
async function noAge(box, d, id) {
  if (d.createdText) { box.append(h('h3', { text: 'Domain age' }), h('p', { class: 'dm-big', text: 'Registered ' + d.createdText }), h('p', { class: 'dm-note', text: 'The registry has no exact date for domains this old.' })); return; }
  const p = h('p', { class: 'dm-note', role: 'status', text: 'Looking for the first copy in the Internet Archive…' });
  box.append(h('h3', { text: 'Domain age' }), h('p', { class: 'dm-big', text: 'Creation date not published' }), h('p', { text: 'The .' + d.suffix + ' registry did not give a creation date for this domain.' }), p);
  try {
    const f = await ask('firstseen', { domain: d.domain });
    if (id !== run) return;
    if (!f.first) { p.textContent = 'The Internet Archive has no copy of this website either.'; return; }
    const a = age(Date.parse(f.first), Date.now());
    p.className = ''; p.replaceChildren('The Internet Archive first saved its website on ', h('b', { text: day(f.first) }), ', so it is at least ', h('b', { text: plural(a.years, 'year') + ' and ' + plural(a.months, 'month') }), ' old.');
  } catch (e) { if (id === run) p.textContent = 'The Internet Archive did not answer, so there is no estimate.'; }
}
function shops(name) {
  const u = encodeURIComponent(name);
  return h('p', { class: 'dm-acts' }, h('a', { class: 'btn btn-primary', href: 'https://www.namecheap.com/domains/registration/results/?domain=' + u, target: '_blank', rel: 'noopener nofollow', text: 'See price at Namecheap' }),
    h('a', { class: 'btn btn-ghost', href: 'https://www.hostinger.com/domain-name-results?domain=' + u + '&from=domain-name-search', target: '_blank', rel: 'noopener nofollow', text: 'See price at Hostinger' }));
}
async function ssl(box, host, id) {
  const say = h('p', { role: 'status', text: 'Checking the SSL certificate of ' + host + '…' });
  box.append(h('h3', { text: 'SSL certificate' }), say);
  let c; try { c = await remote('https://' + host + '/', 'ssl', null, 0); } catch (e) { c = { error: 'x', message: e.message }; }
  if (id !== run) return;
  const more = h('p', { class: 'dm-acts' }, h('a', { class: 'btn btn-ghost', href: 'ssl-checker?url=' + encodeURIComponent(host), text: 'Full SSL report' }), h('a', { class: 'btn btn-ghost', href: 'ssl-certificate-generator?domain=' + encodeURIComponent(host), text: 'Get a free certificate' }));
  if (c.error) { say.replaceChildren(h('b', { class: 'dm-bad', text: 'No working certificate. ' }), c.message || ''); box.append(more); return; }
  say.replaceChildren(h('b', { class: c.trusted ? 'dm-good' : 'dm-bad', text: c.trusted ? 'Secure. ' : 'Not trusted by browsers. ' }), c.daysLeft < 0 ? 'It expired on ' + day(c.validTo) + '.' : 'Valid until ' + day(c.validTo) + ' (' + plural(c.daysLeft, 'day') + ' left), issued by ' + c.issuer + '.');
  box.append(more);
}
function others(d, id) {
  const list = h('ul', { class: 'dm-alts' }), b = h('button', { type: 'button', class: 'btn btn-ghost', text: 'Check other endings' });
  b.addEventListener('click', async () => {
    b.remove();
    const names = alternatives(d.name, d.suffix).map((n) => { const s = h('span', { class: 'dm-tag', text: 'Checking…' }); list.append(h('li', null, h('a', { href: '?domain=' + encodeURIComponent(n), text: n }), s)); return [n, s]; });
    await Promise.all(names.map(async ([n, s]) => {
      let x; try { x = await lookup(n); } catch (e) { x = { state: 'unknown' }; }
      s.textContent = x.state === 'available' ? 'Available' : x.state === 'registered' ? 'Taken' : 'No answer'; s.classList.add('is-' + x.state);
    }));
    if (id === run) live.textContent = 'Other endings checked.';
  });
  return h('section', { class: 'dm-part' }, h('h3', { text: 'Same name, other endings' }), list, b);
}

function show(d, id) {
  clearInterval(timer);
  const drop = d.state === 'registered' ? dropping(d.status) : null, head = { registered: 'is taken', available: 'is available', unknown: 'could not be checked' }[d.state];
  let wait = null;
  const top = h('div', { class: 'dm-head is-' + d.state }, h('span', { class: 'dm-tag is-' + d.state, text: { registered: 'Registered', available: 'Available to register', unknown: 'No clear answer' }[d.state] }), h('h2', { tabindex: '-1' }, h('span', { text: d.name }), ' ' + head));
  const kids = [top];
  if (d.host !== d.domain) kids.push(h('p', { class: 'dm-note', text: 'You entered ' + d.host + '. Age and registration belong to the main domain, ' + d.name + '.' }));
  if (d.state === 'available') {
    kids.push(h('p', { text: 'The registry has no registration for this name, so you can normally buy it now. The registrar shows the final price. A few names are reserved or cost more, and you will see that at checkout.' }), shops(d.name));
  } else if (d.state === 'unknown') {
    kids.push(h('p', { text: d.why === 'limit' ? 'The .' + d.suffix + ' registry is limiting checks right now. Try again in a few minutes.' : d.why === 'reserved' ? 'The registry says this name is reserved, so it cannot be registered in the normal way.'
      : d.why === 'no_registry' ? 'The .' + d.suffix + ' registry has no public lookup service, so we cannot tell whether this name is free.' : 'The .' + d.suffix + ' registry did not give a clear answer. We do not guess: try again later, or ask a registrar that sells .' + d.suffix + ' domains.' }));
  } else {
    if (drop) kids.push(h('p', { class: 'dm-warn', text: drop === 'pendingdelete' ? 'This domain has expired and is about to be released. It may become available within days.' : 'This domain has expired. Only the last owner can restore it for now; if they do not, it will be released.' }));
    if (d.created) kids.push(ageBlock(d)); else { const box = h('div', { class: 'dm-age' }); kids.push(box); noAge(box, d, id); }
    const left = d.expires ? Math.floor((Date.parse(d.expires.t) - Date.now()) / 864e5) : null;
    kids.push(h('dl', { class: 'dm-facts' },
      d.created ? row('Registered on', day(d.created.t)) : null,
      d.expires ? row('Expires on', day(d.expires.t), ' ', h('small', { text: left >= 0 ? plural(left, 'day') + ' left' : 'expired' })) : null,
      d.updated ? row('Last changed', day(d.updated.t)) : null,
      d.registrar ? row('Registrar', d.registrar) : null,
      (d.status || []).length ? row('Status', [...new Set(d.status.map(statusText))].join(', ')) : null,
      (d.ns || []).length ? row('Name servers', d.ns.join(', ')) : null,
      d.dnssec == null ? null : row('DNSSEC', d.dnssec ? 'On' : 'Off')));
    const s = h('section', { class: 'dm-part' }); kids.push(s); wait = ssl(s, d.host, id);
  }
  kids.push(others(d, id));
  if (d.source) kids.push(h('p', { class: 'dm-note', text: d.source.type === 'DNS' ? 'This domain has live name servers, so it is in use. Its registry gave no further details.' : 'Source: the official .' + d.suffix.split('.').pop() + ' registry (' + d.source.type + ', ' + d.source.server + ').' }));
  out.replaceChildren(...kids); out.hidden = false;
  document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: d.name, el: out, wait, path: '/domain-age-checker?domain=' + encodeURIComponent(d.host), status: d.state === 'unknown' ? 'failed' : 'completed' } }));
  live.textContent = d.name + ' ' + head + '.'; top.querySelector('h2').focus({ preventScroll: true });
}

form.addEventListener('submit', async (e) => {
  e.preventDefault(); err.hidden = true;
  let q = input.value.trim(); if (/^[^\s.]+$/.test(q)) q += '.com';
  if (!q) { err.textContent = 'Enter a domain name such as example.com.'; err.hidden = false; input.focus(); return; }
  const id = ++run; clearInterval(timer);
  go.disabled = true; live.textContent = 'Checking ' + q + '…';
  out.replaceChildren(h('p', { class: 'dm-wait' }, h('i', { 'aria-hidden': 'true' }), 'Asking the official registry…')); out.hidden = false;
  try {
    const d = await lookup(q); if (id !== run) return;
    input.value = d.name; history.replaceState(null, '', '?domain=' + encodeURIComponent(d.host));
    show(d, id);
  } catch (x) { if (id === run) { out.hidden = true; live.textContent = ''; err.textContent = x instanceof TypeError || x.name === 'TimeoutError' ? 'Our data server could not be reached. Check your connection and try again.' : x.message; err.hidden = false; } }
  finally { if (id === run) go.disabled = false; }
});
const first = new URLSearchParams(location.search); const q0 = first.get('domain') || first.get('url');
if (q0) { input.value = q0.slice(0, 300); form.requestSubmit(); }
