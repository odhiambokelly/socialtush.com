/* SocialTush /seo: pure logic (no network, no page), covered by tests/seo-suite.test.mjs */
export function cleanHost(v) {
  let s = String(v || '').trim().toLowerCase(); if (!s) return null;
  try { s = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(s) ? s : 'https://' + s).hostname; } catch (e) { return null; }
  s = s.replace(/\.$/, '').replace(/^www\.(?=[^.]+\.)/, '');
  return /^(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(s) ? s : null;
}
export function scoreBand(v) { return v >= 70 ? { n: 5, label: 'Very strong' } : v >= 55 ? { n: 4, label: 'Strong' } : v >= 40 ? { n: 3, label: 'Medium' } : v >= 25 ? { n: 2, label: 'Low' } : { n: 1, label: 'Very low' }; }
/** average link score of the ranking websites; websites missing from the index are left out, not counted as zero */
export function difficulty(organic) {
  const s = organic.slice(0, 10).map((o) => o.score).filter((x) => typeof x === 'number'); if (s.length < 3) return { score: null, label: 'Too few known websites' };
  const v = Math.round(s.reduce((a, b) => a + b, 0) / s.length); return { score: v, label: v >= 65 ? 'Very hard' : v >= 50 ? 'Hard' : v >= 35 ? 'Possible' : 'Easy' };
}
export function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false; text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; }
  if (f || row.length) { row.push(f); rows.push(row); } return rows;
}
const num = (s) => { const n = parseFloat(String(s ?? '').replace(/[\s\u00a0]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
/** Google Search Console export: {name: csv text} -> queries and daily totals. Column order is fixed in every language: name, clicks, impressions, CTR, position. */
export function parseGsc(files) {
  const out = { queries: [], daily: [] }, names = Object.keys(files).filter((n) => /\.csv$/i.test(n)), one = names.length === 1;
  for (const n of names) {
    const [head, ...rows] = parseCsv(files[n]); if (!head || head.length < 5 || !rows.length) continue;
    if (/^\d{4}-\d\d-\d\d$/.test(rows[0][0])) { out.daily = rows.filter((r) => /^\d{4}-\d\d-\d\d$/.test(r[0])).map((r) => ({ d: r[0], c: num(r[1]), i: num(r[2]) })).sort((a, b) => a.d < b.d ? -1 : 1); continue; }
    if (/^https?:/i.test(rows[0][0])) continue;
    if (/quer/i.test(head[0]) || /quer/i.test(n) || (one && !/countr|device|appearance/i.test(head[0]))) out.queries = rows.filter((r) => r[0] && r.length >= 5 && num(r[4]) > 0).map((r) => ({ q: r[0].trim().toLowerCase(), clicks: num(r[1]), impr: num(r[2]), pos: Math.round(num(r[4]) * 10) / 10 }));
  }
  return out;
}
/** minimal ZIP reader (stored and deflated entries) */
export async function unzip(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf); let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This is not a readable ZIP file.');
  const out = {}; let p = v.getUint32(e + 16, true);
  for (let k = v.getUint16(e + 10, true); k > 0; k--) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('This ZIP file is damaged.');
    const m = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true), name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl));
    if (/\.csv$/i.test(name) && size < 2e7) { const s = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = u.subarray(s, s + size); out[name] = m === 0 ? new TextDecoder().decode(raw) : await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(); }
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}
/** latest position, change, best and average of one keyword. hist = [{d, p|null, n, c, i, s}]; sources are never compared with each other */
export function movement(hist) {
  const l = hist.slice().sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0), z = l[l.length - 1], none = { pos: null, depth: 10, change: null, best: null, avg: null, clicks: null, impr: null, date: null, live: null };
  if (!z) return none;
  const same = l.filter((x) => x.s === z.s), prev = same[same.length - 2], ps = same.map((x) => x.p).filter((x) => x !== null), g = [...l].reverse().find((x) => x.s === 'gsc'), lv = [...l].reverse().find((x) => x.s === 'live'), eff = (x) => x.p === null ? (x.n || 10) + 1 : x.p;
  return { pos: z.p, depth: z.n || 10, change: prev ? Math.round((eff(prev) - eff(z)) * 10) / 10 : null, best: ps.length ? Math.min(...ps) : null, avg: ps.length ? Math.round(ps.reduce((a, b) => a + b, 0) / ps.length * 10) / 10 : null, clicks: g ? g.c : null, impr: g ? g.i : null, date: z.d, live: lv ? lv.d : null };
}
/** links on a page that point to a domain or its subdomains; dofollow ones first */
export function findLinks(html, base, domain) {
  const out = [], clean = String(html).replace(/<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>/gi, '');
  const attr = (s, n) => { const m = new RegExp('(?:^|\\s)' + n + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(s); return m ? (m[2] ?? m[3] ?? m[4]) : ''; };
  const all = /<meta\b[^>]*name\s*=\s*["']?robots["']?[^>]*>/i.exec(clean), page = !!all && /nofollow|\bnone\b/i.test(attr(all[0], 'content'));
  for (const m of clean.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    let u; try { u = new URL(attr(m[1], 'href').replace(/&amp;/g, '&'), base); } catch (e) { continue; }
    if (!/^https?:$/.test(u.protocol) || !(u.hostname === domain || u.hostname.endsWith('.' + domain))) continue;
    out.push({ url: u.href, text: m[2].replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120), nofollow: page || /\b(nofollow|ugc|sponsored)\b/i.test(attr(m[1], 'rel')) });
  }
  return out.sort((a, b) => a.nofollow - b.nofollow);
}
