/* SocialTush SEO checker: keyword research from real Google autocomplete suggestions.
   No search volume, difficulty or CPC is shown: those need a paid data provider and are never estimated here.
   Intent and clusters are rule-based labels (deterministic), not measured data. */
import { ENDPOINT, serverFetch, forgetWay } from './seo-audit.js?v=10';

export const QUESTION_WORDS = ['how', 'what', 'why', 'where', 'which', 'who', 'when', 'can', 'is', 'are', 'does', 'do', 'should'];
const PREFIXES = ['how', 'what', 'why', 'where', 'which', 'who', 'when', 'can', 'is', 'best', 'top', 'cheap', 'free'];
const SUFFIXES = ['near me', 'for', 'vs', 'price', 'cost', 'with', 'without', 'online', 'for beginners', 'examples', 'ideas', 'tips'];
const STOP = new Set('a an the of to in on for and or with without by at from is are be do does can how what why where which who when vs near me my your i'.split(' '));

export function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
export function tokens(s) { return norm(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean); }

/** Rule-based search intent. Returns one of: local, transactional, commercial, informational, navigational. */
export function intentOf(kw) {
  const k = ' ' + norm(kw) + ' ';
  if (/ near me | nearby | open now /.test(k)) return 'local';
  if (/ (buy|price|prices|cost|costs|cheap|cheapest|discount|coupon|deal|deals|order|hire|for sale|quote|subscription|book|booking|rent|download) /.test(k)) return 'transactional';
  if (/ (login|log in|sign in|official|wikipedia|youtube|facebook|instagram|\.com) /.test(k)) return 'navigational';
  if (/ (meaning|definition|define|examples?|how|what|why|when|who|guide|tutorial|course|courses|pdf|ideas|tips|history|types|is|are) /.test(k)) return 'informational';
  if (/ (best|top|review|reviews|vs|versus|compare|comparison|alternative|alternatives|agency|agencies|company|companies|services|service|provider|providers|software|tool|tools) /.test(k)) return 'commercial';
  return 'informational';
}

export function isQuestion(kw) { const t = tokens(kw); return t.length > 1 && QUESTION_WORDS.includes(t[0]); }

/** Location modifier such as "in nairobi" or "kenya" at the end; returns the place or null. */
export function placeOf(kw) { const m = norm(kw).match(/ in ([\p{L} ]{3,30})$/u); return m ? m[1].trim() : null; }

/** Group keywords by the most frequent extra word (beyond the seed). Deterministic. */
export function cluster(keywords, seed) {
  const seedT = new Set(tokens(seed));
  const extra = (kw) => tokens(kw).filter((t) => !seedT.has(t) && !STOP.has(t) && t.length > 2);
  const freq = new Map();
  for (const kw of keywords) for (const t of new Set(extra(kw))) freq.set(t, (freq.get(t) || 0) + 1);
  const groups = new Map();
  for (const kw of keywords) {
    let key;
    if (placeOf(kw)) key = 'locations';
    else if (isQuestion(kw)) key = 'questions';
    else {
      const cand = extra(kw).filter((t) => freq.get(t) >= 2).sort((a, b) => freq.get(b) - freq.get(a) || a.localeCompare(b));
      key = cand[0] || 'other';
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(kw);
  }
  return Array.from(groups.entries()).map(([name, kws]) => ({ name, keywords: kws })).sort((a, b) => (a.name === 'other') - (b.name === 'other') || b.keywords.length - a.keywords.length);
}

/** Which crawled, indexable pages target a keyword: every significant word appears in the title or H1. */
export function pagesFor(kw, pages) {
  const need = tokens(kw).filter((t) => !STOP.has(t) && t.length > 1);
  if (!need.length) return [];
  const hits = [];
  for (const p of pages) {
    if (p.status !== 200 || p.noindex || !p.title) continue;
    const hay = new Set(tokens(p.title + ' ' + (p.h1 || []).join(' ')));
    if (need.every((t) => hay.has(t) || hay.has(t.replace(/s$/, '')) || hay.has(t + 's'))) hits.push(p.canonical ? p.canonical.replace(/#.*$/, '') : (p.finalUrl || p.url));
  }
  return Array.from(new Set(hits));
}

export const ENGINES = { google: 'Google', ddg: 'DuckDuckGo', youtube: 'YouTube' };
/** fetch + JSON with a time limit that also covers the body, so a server that never answers cannot hang a page.
    A failed or late connection throws an error with down = true; the caller's own cancel stays an AbortError. */
export async function fetchJson(url, signal, seconds) {
  const c = new AbortController(), stop = () => c.abort(); let late = false;
  if (signal) { if (signal.aborted) stop(); else signal.addEventListener('abort', stop); }
  const timer = setTimeout(() => { late = true; stop(); }, seconds * 1000);
  try {
    const r = await serverFetch(url, { signal: c.signal, cache: 'no-store' }), text = await r.text(); let data = null;
    try { data = JSON.parse(text); } catch (e) { /* not JSON */ }
    return { status: r.status, data };
  } catch (e) {
    if (e.name === 'AbortError' && !late) throw e;
    forgetWay();
    throw Object.assign(new Error('Our data server is not answering right now. Please try again in a few minutes.'), { down: true });
  } finally { clearTimeout(timer); if (signal) signal.removeEventListener('abort', stop); }
}
async function suggest(q, hl, gl, signal, engine = 'google') {
  const u = ENDPOINT + '?mode=suggest&engine=' + engine + '&q=' + encodeURIComponent(q) + '&hl=' + encodeURIComponent(hl) + '&gl=' + encodeURIComponent(gl);
  const { status, data: d } = await fetchJson(u, signal, 20);
  if (status === 429) throw new Error('Too many keyword lookups in the last hour. Please try again later.');
  if (!d) throw new Error('The data server gave an unreadable answer (HTTP ' + status + ').');
  if (d.error) throw new Error(d.message || 'Suggestions are not available right now.');
  return d.suggestions || [];
}

/** Expand a seed keyword: Google with seed, seed + a–z, question prefixes and modifiers;
    DuckDuckGo and YouTube with the seed and question prefixes. A keyword suggested by several engines is a stronger signal. */
export async function research(seed, { hl = 'en', gl = '' } = {}, onProgress, signal) {
  seed = norm(seed);
  if (!seed || seed.length > 80) throw new Error('Enter a keyword of up to 80 characters.');
  const gq = [seed, ...'abcdefghijklmnopqrstuvwxyz'.split('').map((c) => seed + ' ' + c),
    ...PREFIXES.map((p) => p + ' ' + seed), ...SUFFIXES.map((s) => seed + ' ' + s)];
  const short = [seed, ...PREFIXES.slice(0, 9).map((p) => p + ' ' + seed), seed + ' for', seed + ' near me'];
  // DuckDuckGo does not localise reliably by country (tested: 'ke-en' = worldwide, 'us-en' returned Indian localities), so it is used only for worldwide searches
  const queries = [...gq.map((q) => ['google', q]), ...(gl ? [] : short.map((q) => ['ddg', q])), ...short.map((q) => ['youtube', q])];
  const found = new Map(); // keyword -> {from, engines:Set}
  let done = 0, lastErr = null, i = 0, answered = 0, downs = 0;
  const all = new AbortController(), cancel = () => all.abort(); if (signal) signal.addEventListener('abort', cancel);
  async function worker() {
    while (i < queries.length) {
      if (signal && signal.aborted) return;
      const [engine, q] = queries[i++];
      try {
        const list = await suggest(q, hl, gl, all.signal, engine); answered++; downs = 0;
        for (const s of list) {
          const k = norm(s); if (!k) continue;
          if (!found.has(k)) found.set(k, { from: q, engines: new Set() });
          found.get(k).engines.add(engine);
        }
      }
      catch (e) { if (e.name === 'AbortError') return; lastErr = e; if (/Too many/.test(e.message)) throw e;
        if (!e.down) downs = 0; else if (++downs >= (answered ? 8 : 4)) { i = queries.length; cancel(); return; } /* the server is gone: do not wait for every query */ }
      done++;
      if (onProgress) onProgress({ done, total: queries.length, found: found.size });
    }
  }
  try { await Promise.all([worker(), worker(), worker(), worker()]); } finally { if (signal) signal.removeEventListener('abort', cancel); }
  if (!found.size && lastErr) throw lastErr;
  const keywords = Array.from(found.keys());
  const rows = keywords.map((k) => ({ keyword: k, intent: intentOf(k), question: isQuestion(k), place: placeOf(k), words: tokens(k).length,
    from: found.get(k).from, engines: Array.from(found.get(k).engines) }));
  rows.sort((a, b) => b.engines.length - a.engines.length);
  return { seed, hl, gl, queries: queries.length, failed: queries.length - answered, rows, clusters: cluster(keywords, seed), fetchedAt: new Date().toISOString() };
}

/* ---------- free competitor comparison (page topics from two crawls) ---------- */
const GENERIC = /\/(contact|about|privacy|terms|cookie|login|log-in|signin|sign-in|register|signup|account|cart|checkout|search|tag|category|author|page\/\d|feed|wp-json|404)(\b|[-_/.])/i;
const BRAND_SPLIT = /\s+[|·•]\s+/;
/** the topic words of a page: its title without the brand part, plus its first H1 */
export function topicWords(p) {
  let brand = '';
  try { brand = new URL(p.finalUrl || p.url).hostname.replace(/^www\./, '').split('.')[0].replace(/[^a-z0-9]/g, ''); } catch (e) { /* no url */ }
  const title = String(p.title || '').split(BRAND_SPLIT).sort((a, b) => b.length - a.length)[0] || '';
  return Array.from(new Set(tokens(title + ' ' + ((p.h1 || [])[0] || '')).filter((t) => !STOP.has(t) && !FILLER.has(t) && t !== brand && t.length > 2 && !/^\d+$/.test(t))));
}
const FILLER = new Set('you your yours our ours their need needs every same less more into onto than then also just get gets make makes made use using used easy easily fast quick quickly simple new all any other now today here there online free best top tool tools file files page pages way ways thing things lovers lover service services website site official home welcome'.split(' '));
const indexable = (p) => p && p.status === 200 && !p.noindex && !p.redirected && p.title && /html/.test(p.type || 'text/html');
/** Which of the competitor's pages cover a topic none of your pages cover? (share of topic words found in your best page < threshold) */
export function compareTopics(yours, theirs, threshold = 0.6) {
  const mine = yours.filter(indexable).map((p) => ({ url: p.canonical || p.finalUrl || p.url, words: new Set(topicWords(p)) })).filter((x) => x.words.size);
  const seen = new Set(), gaps = [], shared = [];
  for (const p of theirs.filter(indexable)) {
    const url = p.canonical || p.finalUrl || p.url;
    if (seen.has(url) || GENERIC.test(new URL(url).pathname)) continue;
    seen.add(url);
    const w = topicWords(p);
    if (w.length < 2) continue;
    let best = null, bestScore = 0;
    for (const m of mine) { const hit = w.filter((t) => m.words.has(t) || m.words.has(t.replace(/s$/, '')) || m.words.has(t + 's')).length / Math.max(2, Math.min(w.length, m.words.size)); if (hit > bestScore) { bestScore = hit; best = m.url; } }
    const row = { url, title: p.title, words: w, depth: p.depth, match: best, score: Math.round(bestScore * 100) };
    (bestScore >= threshold ? shared : gaps).push(row);
  }
  const byDepth = (a, b) => (a.depth ?? 99) - (b.depth ?? 99) || a.title.localeCompare(b.title);
  return { gaps: gaps.sort(byDepth), shared: shared.sort(byDepth) };
}
