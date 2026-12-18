/* SocialTush SEO checker: keyword research from real Google autocomplete suggestions.
   No search volume, difficulty or CPC is shown: those need a paid data provider and are never estimated here.
   Intent and clusters are rule-based labels (deterministic), not measured data. */
import { ENDPOINT } from './seo-audit.js?v=4';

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

async function suggest(q, hl, gl, signal) {
  const u = ENDPOINT + '?mode=suggest&q=' + encodeURIComponent(q) + '&hl=' + encodeURIComponent(hl) + '&gl=' + encodeURIComponent(gl);
  const r = await fetch(u, { signal, cache: 'no-store' });
  if (r.status === 429) throw new Error('Too many keyword lookups in the last hour. Please try again later.');
  const d = await r.json();
  if (d.error) throw new Error(d.message || 'Suggestions are not available right now.');
  return d.suggestions || [];
}

/** Expand a seed keyword: seed, seed + a–z, question prefixes and common modifiers. */
export async function research(seed, { hl = 'en', gl = '' } = {}, onProgress, signal) {
  seed = norm(seed);
  if (!seed || seed.length > 80) throw new Error('Enter a keyword of up to 80 characters.');
  const queries = [seed, ...'abcdefghijklmnopqrstuvwxyz'.split('').map((c) => seed + ' ' + c),
    ...PREFIXES.map((p) => p + ' ' + seed), ...SUFFIXES.map((s) => seed + ' ' + s)];
  const found = new Map(); // keyword -> query that returned it
  let done = 0, failed = 0, lastErr = null, i = 0;
  async function worker() {
    while (i < queries.length) {
      if (signal && signal.aborted) return;
      const q = queries[i++];
      try { for (const s of await suggest(q, hl, gl, signal)) { const k = norm(s); if (k && !found.has(k)) found.set(k, q); } }
      catch (e) { if (e.name === 'AbortError') return; failed++; lastErr = e; if (/Too many/.test(e.message)) throw e; }
      done++;
      if (onProgress) onProgress({ done, total: queries.length, found: found.size });
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (!found.size && lastErr) throw lastErr;
  const keywords = Array.from(found.keys());
  const rows = keywords.map((k) => ({ keyword: k, intent: intentOf(k), question: isQuestion(k), place: placeOf(k), words: tokens(k).length, from: found.get(k) }));
  return { seed, hl, gl, queries: queries.length, failed, rows, clusters: cluster(keywords, seed), fetchedAt: new Date().toISOString() };
}
