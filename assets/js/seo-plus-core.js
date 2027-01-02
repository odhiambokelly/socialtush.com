/* SocialTush /seo: pure logic of the extra reports (no network, no page), covered by tests/seo-plus.test.mjs */
import { parseCsv, findLinks } from './seo-suite-core.js?v=1';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };
/** readable text from a piece of HTML */
export const plain = (s) => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, d, x, n) => { try { return d ? String.fromCodePoint(+d) : x ? String.fromCodePoint(parseInt(x, 16)) : ENT[n.toLowerCase()] ?? m; } catch (e) { return m; } }).replace(/\s+/g, ' ').trim();
export const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch (e) { return ''; } };
export const within = (u, domain) => { const h = hostOf(u); return h === domain || h.endsWith('.' + domain); };
export const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();

/* ---------- website structure ---------- */
/** rows = [{url, status?, d?, clicks?, impr?, pos?}] -> tree of subdomains and folders. A page counts once in itself and in every folder above it. */
export function siteTree(rows, domain) {
  const make = (name, url) => ({ name, url, pages: 0, broken: 0, last: '', clicks: 0, impr: 0, w: 0, kids: new Map() }), root = make(domain, 'https://' + domain + '/'), seen = new Set();
  for (const r of rows) {
    let u; try { u = new URL(r.url); } catch (e) { continue; }
    const host = u.hostname.toLowerCase().replace(/^www\./, ''); if (!(host === domain || host.endsWith('.' + domain))) continue;
    const parts = u.pathname.split('/').filter(Boolean), id = host + '/' + parts.join('/'); if (seen.has(id)) continue; seen.add(id);
    const path = host === domain ? [root] : [root, root.kids.get(host + '/') || root.kids.set(host + '/', make(host, u.protocol + '//' + u.host + '/')).get(host + '/')];
    let at = path[path.length - 1], href = u.protocol + '//' + u.host;
    for (const p of parts) { href += '/' + p; if (!at.kids.has(p)) { let name = p; try { name = decodeURIComponent(p); } catch (e) { /* keep as it is */ } at.kids.set(p, make('/' + name, href)); } at = at.kids.get(p); path.push(at); }
    const bad = r.status !== undefined && r.status !== null && +r.status >= 400;
    for (const n of path) { if (bad) n.broken++; else n.pages++; if (r.d && r.d > n.last) n.last = r.d; n.clicks += r.clicks || 0; n.impr += r.impr || 0; n.w += (r.pos || 0) * (r.impr || 0); }
  }
  return root;
}
export const avgPos = (n) => n.impr ? Math.round(n.w / n.impr * 10) / 10 : null;
const num = (s) => { const n = parseFloat(String(s ?? '').replace(/[\s\u00a0]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
/** the Pages sheet of a Search Console export */
export function parseGscPages(files) {
  for (const n of Object.keys(files)) { if (!/\.csv$/i.test(n)) continue; const [head, ...rows] = parseCsv(files[n]); if (head && head.length >= 5 && rows.length && /^https?:/i.test(rows[0][0])) return rows.filter((r) => /^https?:/i.test(r[0])).map((r) => ({ url: r[0], clicks: num(r[1]), impr: num(r[2]), pos: num(r[4]) })); }
  return [];
}

/* ---------- links that point to dead pages ---------- */
/** answer of a live check -> ok | moved | home | dead | down | unknown */
export function pageState(r, url) {
  if (r.error) return ['dns', 'connect', 'timeout', 'ssl'].includes(r.error) ? 'down' : 'unknown';
  const s = r.status; if (s === 404 || s === 410) return 'dead';
  if (s >= 500 && ![503, 520, 521, 522, 523, 524].includes(s)) return 'down';
  if (s >= 200 && s < 300) {
    if (!(r.redirects || []).length) return 'ok';
    try { const a = new URL(url), b = new URL(r.finalUrl); if (a.pathname.length > 1 && b.pathname === '/' && !b.search) return 'home'; } catch (e) { /* unreadable address */ }
    return 'moved';
  }
  return 'unknown';
}
export const STATE = { dead: 'Page not found', down: 'Does not open', home: 'Sent to the homepage', moved: 'Redirected', ok: 'Works', unknown: 'Blocked our check' };
const wordsOf = (u) => { try { return new Set(decodeURIComponent(new URL(u).pathname).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !/^(html?|php|aspx?|index|www)$/.test(w))); } catch (e) { return new Set(); } };
/** the working page whose address shares most words with a dead one; null when nothing is close */
export function bestMatch(dead, live) {
  const a = wordsOf(dead); if (!a.size) return null; let best = null, top = 0;
  for (const u of live) { if (u === dead) continue; const b = wordsOf(u); let hit = 0; for (const w of a) if (b.has(w)) hit++; const s = hit / (a.size + b.size - hit || 1); if (s > top) { top = s; best = u; } }
  return top >= .5 ? best : null;
}

/* ---------- pages that link to a website, from public sources ---------- */
export const readWiki = (j, lang) => (j.query?.exturlusage || []).map((x) => ({ source: 'Wikipedia', page: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(x.title.replace(/ /g, '_'))}`, title: x.title, target: x.url, author: null, date: null, votes: null, lang }));
export const readHn = (j, domain) => (j.hits || []).filter((h) => h.url && within(h.url, domain)).map((h) => ({ source: 'Hacker News', page: 'https://news.ycombinator.com/item?id=' + h.objectID, title: plain(h.title), target: h.url, author: h.author, authorUrl: 'https://news.ycombinator.com/user?id=' + encodeURIComponent(h.author), date: h.created_at.slice(0, 10), votes: h.points, comments: h.num_comments }));
export function readSe(j, domain, site) {
  return (j.items || []).flatMap((q) => { const base = { source: site, page: q.link, title: plain(q.title), author: q.owner?.display_name ? plain(q.owner.display_name) : null, authorUrl: q.owner?.link || null, date: new Date(q.creation_date * 1000).toISOString().slice(0, 10), votes: q.score, comments: q.answer_count };
    const l = [...new Set(findLinks(q.body || '', q.link, domain).map((x) => x.url))]; return l.length ? l.map((t) => ({ ...base, target: t })) : [{ ...base, author: null, authorUrl: null, target: null, note: 'in an answer' }]; });
}
/** WordPress.com posts that really link to the website (a post that only names it is left out) */
export const readWp = (j, domain) => (j.posts || []).filter((p) => !within(p.URL, domain)).flatMap((p) => [...new Map(findLinks(p.content || '', p.URL, domain).map((x) => [x.url, x])).values()].map((l) => ({ source: 'WordPress.com blogs', page: p.URL, title: plain(p.title) || p.URL, target: l.url, text: l.text, nofollow: l.nofollow, author: plain(p.author?.name) || null, authorUrl: p.author?.URL || p.site_URL || null, date: String(p.date).slice(0, 10), votes: p.like_count ?? null, comments: p.comment_count ?? p.discussion?.comment_count ?? null })));
/** people behind the links, busiest first */
export function linkAuthors(items) {
  const m = new Map();
  for (const x of items) { if (!x.author) continue; const k = x.source + '|' + x.author, a = m.get(k) || m.set(k, { name: x.author, url: x.authorUrl, source: x.source, pages: new Set(), votes: 0, last: '', items: [] }).get(k); if (!a.pages.has(x.page)) { a.pages.add(x.page); a.votes += x.votes || 0; } if (x.date > a.last) a.last = x.date; a.items.push(x); }
  return [...m.values()].map((a) => ({ ...a, count: a.pages.size })).sort((a, b) => b.count - a.count || b.votes - a.votes);
}

/* ---------- content explorer ---------- */
export const contentWp = (j) => (j.posts || []).map((p) => ({ source: 'WordPress blogs', url: p.URL, title: plain(p.title) || p.URL, host: hostOf(p.URL), author: plain(p.author?.name) || null, date: String(p.date).slice(0, 10), likes: p.like_count ?? null, comments: p.comment_count ?? p.discussion?.comment_count ?? null, words: p.content ? plain(p.content).split(' ').filter(Boolean).length : null }));
export const contentHn = (j) => (j.hits || []).map((h) => ({ source: 'Hacker News', url: h.url || 'https://news.ycombinator.com/item?id=' + h.objectID, talk: 'https://news.ycombinator.com/item?id=' + h.objectID, title: plain(h.title), host: hostOf(h.url || 'https://news.ycombinator.com/'), author: h.author, date: h.created_at.slice(0, 10), likes: h.points, comments: h.num_comments, words: null }));
export const contentDev = (j) => (Array.isArray(j) ? j : []).map((a) => ({ source: 'DEV Community', url: a.url, title: plain(a.title), host: hostOf(a.url), author: a.user?.name || null, date: String(a.published_at).slice(0, 10), likes: a.public_reactions_count, comments: a.comments_count, words: null }));
export const contentSe = (j) => (j.items || []).map((q) => ({ source: 'Stack Exchange', url: q.link, title: plain(q.title), host: hostOf(q.link), author: plain(q.owner?.display_name) || null, date: new Date(q.creation_date * 1000).toISOString().slice(0, 10), likes: q.score, comments: q.answer_count, words: null }));
export function uniqueBy(list, key) { const s = new Set(); return list.filter((x) => { const k = key(x); if (s.has(k)) return false; s.add(k); return true; }); }

/* ---------- Google results ---------- */
const same = (u) => { try { const x = new URL(u); return x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/$/, '') + x.search; } catch (e) { return u; } };
/** two result lists = [{pos, link, title}] */
export function overlap(a, b) {
  const A = new Map(a.map((o) => [same(o.link), o])), shared = [], sites = new Set(), hb = new Set(b.map((o) => hostOf(o.link)));
  for (const o of b) { const p = A.get(same(o.link)); if (p) shared.push({ link: o.link, title: o.title || p.title, a: p.pos, b: o.pos }); }
  for (const o of a) if (hb.has(hostOf(o.link))) sites.add(hostOf(o.link));
  const n = Math.min(a.length, b.length), pct = n ? Math.round(shared.length / n * 100) : 0;
  return { shared, sites: [...sites], pct, advice: !n ? '' : pct >= 40 ? 'Google treats these as nearly the same search. One page can target both.' : pct >= 20 ? 'These searches partly overlap. One strong page may cover both, but check the results first.' : 'Google sees these as different searches. Make a separate page for each.' };
}
/** how one saved result page differs from an older one */
export function serpDiff(old, now) {
  const A = new Map(old.map((o) => [same(o.link), o])), B = new Map(now.map((o) => [same(o.link), o]));
  return { rows: now.map((o) => { const p = A.get(same(o.link)); return { ...o, was: p ? p.pos : null, change: p ? p.pos - o.pos : null }; }), gone: old.filter((o) => !B.has(same(o.link))) };
}

/* ---------- keywords ---------- */
export const parseList = (t, max = 2000) => [...new Set(String(t || '').split(/[\n;,\t]+/).map((x) => x.toLowerCase().replace(/^["'\s]+|["'\s]+$/g, '').replace(/\s+/g, ' ')).filter((x) => x && x.length <= 120))].slice(0, max);
/** groups by meaning: vectors of length 1; each keyword joins the closest group above the limit, groups are compared by their average */
export function clusterVectors(names, vecs, limit = .62) {
  const G = [];
  names.forEach((n, i) => { let best = null, top = limit; for (const g of G) { let d = 0, l = 0; for (let k = 0; k < g.sum.length; k++) { d += g.sum[k] * vecs[i][k]; l += g.sum[k] * g.sum[k]; } const s = d / Math.sqrt(l || 1); if (s >= top) { top = s; best = g; } } if (best) { best.ids.push(i); for (let k = 0; k < best.sum.length; k++) best.sum[k] += vecs[i][k]; } else G.push({ ids: [i], sum: Float64Array.from(vecs[i]) }); });
  return G.map((g) => { let top = -Infinity, lead = g.ids[0]; for (const i of g.ids) { let d = 0; for (let k = 0; k < g.sum.length; k++) d += g.sum[k] * vecs[i][k]; if (d > top + 1e-9) { top = d; lead = i; } } return { name: names[lead], keywords: g.ids.map((i) => names[i]) }; }).sort((a, b) => b.keywords.length - a.keywords.length);
}
export const cosine = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
/** Google suggestions that contain the translated phrase, accents ignored */
export const confirmed = (term, suggestions) => { const t = fold(term); return suggestions.filter((s) => fold(s).includes(t)); };

/* ---------- AI answers ---------- */
/** brands = [{name, domain}]; order = who is named first. The text is what the visitor pasted. */
export function readAnswer(text, brands) {
  const T = String(text || ''), esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rows = brands.map((b) => { const names = [b.name, b.domain].filter(Boolean), re = new RegExp('(?<![\\p{Script=Latin}\\p{N}])(?:' + names.sort((x, y) => y.length - x.length).map(esc).join('|') + ')(?![\\p{Script=Latin}\\p{N}])', 'giu'), at = [...T.matchAll(re)]; return { name: b.name || b.domain, count: at.length, first: at.length ? at[0].index : null, linked: !!b.domain && new RegExp('(?<![\\p{Script=Latin}\\p{N}-])' + esc(b.domain) + '(?![\\p{Script=Latin}\\p{N}-])', 'iu').test(T) }; });
  const order = rows.filter((r) => r.count).sort((a, b) => a.first - b.first); order.forEach((r, i) => { r.place = i + 1; });
  const total = rows.reduce((s, r) => s + r.count, 0); rows.forEach((r) => { r.share = total ? Math.round(r.count / total * 100) : 0; r.place ??= null; }); return rows;
}
export const AI_BOTS = [['GPTBot', 'ChatGPT training'], ['OAI-SearchBot', 'ChatGPT search'], ['ChatGPT-User', 'ChatGPT, when a person asks'], ['ClaudeBot', 'Claude training'], ['Claude-SearchBot', 'Claude search'], ['PerplexityBot', 'Perplexity search'], ['Google-Extended', 'Gemini training'], ['Applebot-Extended', 'Apple AI training'], ['CCBot', 'Common Crawl, used by many AI models'], ['Bytespider', 'ByteDance AI'], ['meta-externalagent', 'Meta AI']];

/* ---------- calendar ---------- */
/** weeks of a month, Monday first; null outside the month */
export function monthGrid(y, m) { const first = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7, n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), c = [...Array(first).fill(null), ...Array.from({ length: n }, (_, i) => `${y}-${String(m + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`)]; while (c.length % 7) c.push(null); return Array.from({ length: c.length / 7 }, (_, i) => c.slice(i * 7, i * 7 + 7)); }

/* ---------- portfolios ---------- */
export function folioTotals(rows) { const s = rows.map((r) => r.score).filter((x) => typeof x === 'number'); return { sites: rows.length, known: s.length, score: s.length ? Math.round(s.reduce((a, b) => a + b, 0) / s.length) : null, links: rows.reduce((a, r) => a + (r.in || 0), 0) }; }

/** Up to 4 translations of a phrase from a MyMemory answer, best first. Its first answer is often a loose match from an old text,
    so rated entries come before it. Left-over English and broken characters are dropped. */
export function translations(j, phrase) {
  const clean = (x) => plain(x).toLowerCase().replace(/[.!?;:,。！？]+$/u, '').trim(), all = [];
  for (const m of j.matches || []) all.push({ t: clean(m.translation), s: +m.match >= .7 ? (+m.quality || 0) / 100 + +m.match : -1 });
  if (j.responseData) all.push({ t: clean(j.responseData.translatedText), s: .5 });
  const good = all.filter((x) => x.t && x.s >= 0 && !x.t.includes('\uFFFD') && x.t.length <= phrase.length * 4 + 20).sort((a, b) => b.s - a.s), list = uniqueBy(good, (x) => x.t).map((x) => x.t);
  const other = list.filter((t) => t !== clean(phrase)); return (other.length ? other.concat(list.includes(clean(phrase)) ? [clean(phrase)] : []) : list).slice(0, 4);
}

/** Adds what `theirs` has to `mine`, changing `mine` in place and losing nothing. Dated lists join by date, plain lists by value;
    for the same entry `mine` wins. */
export function mergeSaved(mine, theirs) {
  const obj = (v) => !!v && typeof v === 'object';
  if (Array.isArray(mine)) {
    if (!Array.isArray(theirs)) return mine; const all = [...mine, ...theirs];
    if (all.every((x) => !obj(x))) { const s = new Set(mine); for (const x of theirs) if (!s.has(x)) { s.add(x); mine.push(x); } }
    else if (all.every((x) => obj(x) && typeof x.d === 'string')) { const id = (x) => x.d + '|' + (x.s && typeof x.s === 'string' ? x.s : ''), s = new Set(mine.map(id)); for (const x of theirs) if (!s.has(id(x))) { s.add(id(x)); mine.push(x); } mine.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0); }
    return mine;
  }
  if (obj(mine) && obj(theirs) && !Array.isArray(theirs)) for (const k of Object.keys(theirs)) { if (k === '__proto__') continue; if (!Object.prototype.hasOwnProperty.call(mine, k)) mine[k] = theirs[k]; else if (obj(mine[k])) mergeSaved(mine[k], theirs[k]); }
  return mine;
}
