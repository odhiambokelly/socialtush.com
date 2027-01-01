/**
 * SocialTush Website Status Checker.
 * Real checks only:
 *  - Globalping (globalping.io, free public network of probes) opens the site from ~15 cities on every continent;
 *  - our own server in India checks it too (fetch.php status mode);
 *  - Google Public DNS gives the site's IP addresses; ipapi.is gives where each IP is registered.
 * The verdict: ONLINE if every location got an answer below HTTP 500, OFFLINE if none did, otherwise partly down.
 */
import { createGlobe } from './globe.js?v=2';
import { ENDPOINT, serverFetch } from './seo-audit.js?v=10';

const GP = 'https://api.globalping.io/v1/measurements';
const LOCATIONS = [{ continent: 'NA', limit: 3 }, { continent: 'SA', limit: 2 }, { continent: 'EU', limit: 3 }, { continent: 'AS', limit: 3 }, { continent: 'AF', limit: 2 }, { continent: 'OC', limit: 2 }];
const CDN = /cloudflare|akamai|fastly|amazon|cloudfront|google|microsoft|azure|incapsula|imperva|stackpath|bunny|cdn77|edgecast|vercel|netlify/i;
const CONT = { NA: 'North America', SA: 'South America', EU: 'Europe', AS: 'Asia', AF: 'Africa', OC: 'Oceania' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const geoCache = new Map();

async function geo(ip) {
  if (geoCache.has(ip)) return geoCache.get(ip);
  const p = fetch('https://api.ipapi.is/?q=' + encodeURIComponent(ip), { credentials: 'omit' }).then((r) => r.ok ? r.json() : null).then((j) => j && typeof j.lat === 'number' ? { ip, lat: j.lat, lon: j.lon, city: j.city || '', country: j.country || '', company: typeof j.company === 'string' ? j.company : (j.company && j.company.name) || '', asn: typeof j.asn === 'string' ? j.asn : (j.asn && j.asn.org) || '' } : null).catch(() => null);
  geoCache.set(ip, p);
  return p;
}
async function dns(host) {
  const q = async (type) => { try { const j = await (await fetch('https://dns.google/resolve?name=' + encodeURIComponent(host) + '&type=' + type, { credentials: 'omit' })).json(); return j; } catch (e) { return null; } };
  const [a, aaaa] = await Promise.all([q('A'), q('AAAA')]);
  const pick = (j, t) => (j && j.Answer || []).filter((x) => x.type === t).map((x) => x.data);
  return { ok: !!a, nx: a && a.Status === 3, v4: pick(a, 1), v6: pick(aaaa, 28) };
}

/** Starts a Globalping HTTP check and calls onUpdate with the partial results until it finishes. */
async function worldCheck(u, onUpdate) {
  const body = { type: 'http', target: u.hostname, inProgressUpdates: true, locations: LOCATIONS,
    measurementOptions: { protocol: u.protocol === 'https:' ? 'HTTPS' : 'HTTP', port: u.port ? +u.port : undefined, request: { method: 'HEAD', path: u.pathname || '/', query: u.search ? u.search.slice(1) : undefined } } };
  const r = await fetch(GP, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'omit' });
  if (r.status === 429) throw new Error('The worldwide checking network allows a limited number of checks per hour from your connection. Please try again later.');
  const start = await r.json().catch(() => null);
  if (!r.ok || !start || !start.id) throw new Error((start && start.error && start.error.message) || 'The worldwide checking network did not accept the check (HTTP ' + r.status + ').');
  for (let i = 0; i < 40; i++) {
    await sleep(i < 3 ? 700 : 1000);
    const m = await (await fetch(GP + '/' + start.id, { credentials: 'omit' })).json().catch(() => null);
    if (!m) continue;
    onUpdate(m.results || [], m.status);
    if (m.status !== 'in-progress') return m;
  }
  return null;
}

function verdictOf(rows) {
  const done = rows.filter((x) => x.ok !== null);
  const up = done.filter((x) => x.ok).length;
  if (!done.length) return { state: 'checking' };
  if (up === done.length) return { state: 'online', up, total: done.length };
  if (!up) return { state: 'offline', up, total: done.length };
  return { state: 'partial', up, total: done.length };
}

export function mount(root, ui) {
  const { h, urlForm, out, card, table, stats, stat, statusBadge, limitNote, actions, btn } = ui;
  root.append(urlForm({ placeholder: 'mydomain.com', button: 'Check status', label: 'Website' }, async (start) => {
    const u = new URL(start);
    const host = u.hostname;
    // ---- layout
    const banner = h('div', { class: 'ss-banner ss-checking', role: 'status', 'aria-live': 'polite' }, h('span', { class: 'ss-led' }), h('div', null, h('b', { class: 'ss-state', text: 'Checking ' + host + '…' }), h('span', { class: 'ss-sub', text: 'Opening the site from cities on every continent.' })));
    const canvas = h('canvas', { class: 'ss-globe', role: 'img', 'aria-label': 'Globe showing where ' + host + ' was checked from and where its servers are' });
    const tip = h('div', { class: 'ss-tip', hidden: true });
    const legend = h('ul', { class: 'ss-legend' }, h('li', null, h('i', { class: 'ok' }), 'Answered'), h('li', null, h('i', { class: 'bad' }), 'Failed'), h('li', null, h('i', { class: 'wait' }), 'Checking'), h('li', null, h('i', { class: 'srv' }), 'Server IP'));
    const tableBox = h('div');
    const serverBox = h('div');
    const statBox = h('div');
    if (out._globe) out._globe.destroy();
    out.replaceChildren(banner, h('div', { class: 'ss-globe-wrap' }, canvas, tip, legend), statBox, card('Checks from around the world', tableBox), card('Servers (IP addresses)', serverBox));
    const globe = createGlobe(canvas, {
      onHover(m) {
        if (!m) { tip.hidden = true; return; }
        tip.hidden = false;
        tip.textContent = m.ip ? m.ip + ' · ' + [m.city, m.country].filter(Boolean).join(', ') + (m.company ? ' · ' + m.company : '')
          : m.label + ' · ' + (m.ok === null ? 'checking…' : m.text);
      }
    });
    out._globe = globe;

    const rows = []; // { key, label, lat, lon, network, ok, text, code, ms, ip }
    const servers = new Map(); // ip -> geo (only located servers)
    const pending = new Set();
    const draw = () => {
      const probes = rows.filter((r) => typeof r.lat === 'number');
      const links = [];
      for (const r of probes) { const s = r.ip && servers.get(r.ip); if (s) links.push({ from: [r.lon, r.lat], to: [s.lon, s.lat], ok: r.ok }); }
      globe.set({ probes, servers: [...servers.values()], links });
      const v = verdictOf(rows);
      banner.className = 'ss-banner ss-' + v.state;
      const st = banner.querySelector('.ss-state'), sub = banner.querySelector('.ss-sub');
      if (v.state === 'online') { st.textContent = host + ' is ONLINE'; sub.textContent = 'Answered from all ' + v.total + ' locations.'; }
      else if (v.state === 'offline') { st.textContent = host + ' is OFFLINE'; sub.textContent = 'No location could open it (' + v.total + ' tried).'; }
      else if (v.state === 'partial') { const down = rows.filter((r) => r.ok === false).map((r) => r.label); st.textContent = host + ' is DOWN in some places'; sub.textContent = v.up + ' of ' + v.total + ' locations answered. Failing: ' + down.slice(0, 4).join('; ') + (down.length > 4 ? '…' : ''); }
      tableBox.replaceChildren(table(['Location', 'Network', 'Result', 'Time', 'Server IP reached'], rows.map((r) => [
        h('span', null, r.label), r.network || '—', r.ok === null ? h('span', { class: 'stt-badge sev-notice', text: 'checking' }) : statusBadge(r.code, r.ok ? null : r.text),
        r.ms != null ? r.ms + ' ms' : '—', r.ip || '—'])));
      const done = rows.filter((r) => r.ms != null);
      statBox.replaceChildren(stats(stat('Locations', rows.length), stat('Answered', rows.filter((r) => r.ok).length, 'good'), stat('Failed', rows.filter((r) => r.ok === false).length, rows.some((r) => r.ok === false) ? 'error' : null),
        stat('Fastest', done.length ? Math.min(...done.map((r) => r.ms)) + ' ms' : '—'), stat('Slowest', done.length ? Math.max(...done.map((r) => r.ms)) + ' ms' : '—'), stat('Server IPs', servers.size)));
      serverBox.replaceChildren(servers.size ? table(['IP address', 'Registered location', 'Owner'], [...servers.values()].map((s) => [s.ip, [s.city, s.country].filter(Boolean).join(', ') || '—', s.company || s.asn || '—'])) : h('p', { class: 'stt-muted', text: 'Looking up the server addresses…' }),
        [...servers.values()].some((s) => CDN.test(s.company + ' ' + s.asn)) ? h('p', { class: 'stt-limit', text: 'This site uses a CDN (for example Cloudflare). The same IP address is answered by data centres in many cities, so the location shown is where the address is registered, and each visitor reaches the nearest data centre.' }) : null);
    };
    const addServer = async (ip) => { if (!ip || servers.has(ip) || pending.has(ip) || servers.size + pending.size >= 8) return; pending.add(ip); const g = await geo(ip); pending.delete(ip); if (g) servers.set(ip, g); draw(); };

    // ---- DNS first: a domain that does not exist is offline everywhere
    const d = await dns(host);
    if (d.nx) {
      rows.push({ key: 'dns', label: 'DNS (Google Public DNS)', ok: false, text: 'domain not found', code: 0 });
      banner.className = 'ss-banner ss-offline'; draw();
      banner.querySelector('.ss-state').textContent = host + ' is OFFLINE'; banner.querySelector('.ss-sub').textContent = 'The domain does not exist in DNS (NXDOMAIN), so no one can reach it.';
      window.dispatchEvent(new CustomEvent('st-status-checked', { detail: { host, state: 'offline' } }));
      return;
    }
    [...d.v4, ...d.v6].slice(0, 4).forEach(addServer);

    // ---- our server in India
    const ours = (async () => {
      const row = { key: 'st', label: 'Mumbai, IN (SocialTush checker)', network: 'Hostinger', ok: null, lat: 19.08, lon: 72.88 };
      rows.push(row); draw();
      try {
        const r = await serverFetch(ENDPOINT + '?mode=status&url=' + encodeURIComponent(u.href), { credentials: 'omit', cache: 'no-store' });
        const j = await r.json();
        if (j.error && ['blocked', 'invalid', 'rate_limited', 'busy'].includes(j.error)) { rows.splice(rows.indexOf(row), 1); draw(); return; }
        if (j.error && j.status === undefined) Object.assign(row, { ok: false, text: ({ dns: 'DNS failed', connect: 'refused', timeout: 'timed out', ssl: 'TLS error', redirect_loop: 'redirect loop' })[j.error] || j.error, code: 0 });
        else Object.assign(row, { ok: j.status < 500, code: j.status, text: j.status >= 500 ? 'server error' : 'OK', ms: j.ms ?? null });
      } catch (e) { rows.splice(rows.indexOf(row), 1); } // our checker is unavailable: leave it out
      draw();
    })();

    // ---- the worldwide network
    const world = worldCheck(u, (results) => {
      results.forEach((res, i) => {
        const p = res.probe || {}, x = res.result || {};
        let row = rows.find((r) => r.key === 'gp' + i);
        if (!row) { row = { key: 'gp' + i, label: [p.city, p.country].filter(Boolean).join(', ') + (CONT[p.continent] ? ' · ' + CONT[p.continent] : ''), network: p.network, lat: p.latitude, lon: p.longitude, ok: null }; rows.push(row); }
        if (x.status === 'in-progress') return;
        const t = x.timings || {};
        if (x.status === 'finished' && typeof x.statusCode === 'number') Object.assign(row, { ok: x.statusCode < 500, code: x.statusCode, text: x.statusCode >= 500 ? 'server error' : x.statusCodeName || 'OK', ms: t.total ?? null, ip: x.resolvedAddress || null });
        else {
          const raw = String(x.rawOutput || '');
          const why = /ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(raw) ? 'DNS failed' : /timeout|timed out/i.test(raw) ? 'timed out' : /ECONNREFUSED/i.test(raw) ? 'refused' : /certificate|SSL|TLS/i.test(raw) ? 'TLS error' : /ECONNRESET/i.test(raw) ? 'connection reset' : x.status === 'offline' ? 'probe offline' : 'no answer';
          if (x.status === 'offline') { rows.splice(rows.indexOf(row), 1); return; } // the probe itself went away: not the site's fault
          Object.assign(row, { ok: false, code: 0, text: why, ip: x.resolvedAddress || null });
        }
        if (row.ip) addServer(row.ip);
      });
      draw();
    }).catch((e) => { tableBox.prepend(h('p', { class: 'stt-limit', text: e.message + ' The result below uses our own checker only.' })); });

    await Promise.all([ours, world]);
    draw();
    const v = verdictOf(rows);
    window.dispatchEvent(new CustomEvent('st-status-checked', { detail: { host, state: v.state, up: v.up, total: v.total } }));
    if (v.state === 'online' || v.state === 'partial') { const s = [...servers.values()][0]; if (s) globe.focus(s.lon, s.lat); }
    out.append(actions(btn('Check again', () => root.querySelector('form').requestSubmit(), 'btn btn-primary')),
      limitNote('Checked at ' + new Date().toLocaleString() + '. Worldwide checks by the free Globalping network (about 15 cities per check; it allows a limited number of checks per hour from each connection). Server locations from ipapi.is.'));
  }));
}
