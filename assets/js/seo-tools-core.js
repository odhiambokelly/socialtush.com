/* SocialTush free SEO tools: text and data logic with no DOM, so it can be unit-tested in Node.
   Everything here works on input the user gives (or a page the fetcher downloaded); nothing is estimated. */

export const STOPWORDS = new Set(('a about above after again against all am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it its itself just me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who whom why will with you your yours yourself yourselves ' +
  'also get got may might must shall would one two us via per etc ie eg im ive youre dont cant wont isnt arent wasnt didnt doesnt').split(/\s+/));

/** Lower-case word tokens (letters and digits, keeps inner apostrophes and hyphens). Unicode-aware. */
export function words(text) {
  return (String(text || '').toLowerCase().match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []).map((w) => w.replace(/’/g, "'"));
}

/* ------------------------------------------------------------ keyword density */
/**
 * Counts 1-, 2- and 3-word phrases. Density = occurrences × words in phrase ÷ total words (the usual definition),
 * so a 2-word phrase appearing 5 times in 1,000 words is 1.0%.
 */
export function keywordDensity(text, { maxN = 3, skipStop = true, minCount = 2, limit = 50, focus = '' } = {}) {
  const w = words(text);
  const total = w.length;
  const out = {};
  for (let n = 1; n <= maxN; n++) {
    const m = new Map();
    for (let i = 0; i + n <= w.length; i++) {
      const g = w.slice(i, i + n);
      if (skipStop && (STOPWORDS.has(g[0]) || STOPWORDS.has(g[n - 1]))) continue;
      if (g.every((x) => /^\d+$/.test(x))) continue;
      const k = g.join(' ');
      m.set(k, (m.get(k) || 0) + 1);
    }
    out[n] = Array.from(m, ([phrase, count]) => ({ phrase, count, pct: total ? +(count * n / total * 100).toFixed(2) : 0 }))
      .filter((r) => r.count >= minCount).sort((a, b) => b.count - a.count || a.phrase.localeCompare(b.phrase)).slice(0, limit);
  }
  let focusStat = null;
  const f = words(focus);
  if (f.length) {
    let c = 0;
    for (let i = 0; i + f.length <= w.length; i++) if (f.every((x, j) => w[i + j] === x)) c++;
    focusStat = { phrase: f.join(' '), count: c, pct: total ? +(c * f.length / total * 100).toFixed(2) : 0 };
  }
  return { total, unique: new Set(w).size, phrases: out, focus: focusStat };
}

/* ------------------------------------------------------------ keyword combinations */
/** Every combination of one item from each non-empty list, in order. Optional Google Ads match-type wrapping. */
export function combineKeywords(lists, { separator = ' ', match = 'broad', max = 20000 } = {}) {
  const cleaned = lists.map((l) => Array.from(new Set((Array.isArray(l) ? l : String(l || '').split(/\r?\n/)).map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean)))).filter((l) => l.length);
  if (!cleaned.length) return { items: [], total: 0, truncated: false };
  const total = cleaned.reduce((a, l) => a * l.length, 1);
  const items = [];
  const idx = new Array(cleaned.length).fill(0);
  while (items.length < Math.min(total, max)) {
    items.push(cleaned.map((l, i) => l[idx[i]]).join(separator).trim());
    let k = cleaned.length - 1;
    while (k >= 0) { idx[k]++; if (idx[k] < cleaned[k].length) break; idx[k] = 0; k--; }
    if (k < 0) break;
  }
  const wrap = { broad: (s) => s, phrase: (s) => '"' + s + '"', exact: (s) => '[' + s + ']' }[match] || ((s) => s);
  return { items: items.map(wrap), total, truncated: total > max };
}

/* ------------------------------------------------------------ keyword clustering (lexical) */
/** Very small English stemmer (plural and common suffixes) so "shoes"/"shoe" and "running"/"run" group together. */
export function stem(w) {
  if (w.length <= 3) return w;
  let s = w;
  if (/ies$/.test(s) && s.length > 4) s = s.slice(0, -3) + 'y';
  else if (/(ss|us|is)$/.test(s)) { /* keep */ } else if (/s$/.test(s)) s = s.slice(0, -1);
  if (/ing$/.test(s) && s.length > 5) s = s.slice(0, -3);
  else if (/ed$/.test(s) && s.length > 4) s = s.slice(0, -2);
  if (/(.)\1$/.test(s) && !/(ll|ss|zz)$/.test(s)) s = s.slice(0, -1);
  return s;
}
const keyTokens = (kw) => Array.from(new Set(words(kw).filter((w) => !STOPWORDS.has(w)).map(stem)));
/**
 * Groups keywords whose meaningful words overlap (Jaccard similarity ≥ threshold), joining a keyword to the
 * cluster it overlaps most. Lexical only: it does not know that "car" and "auto" mean the same thing.
 */
export function clusterKeywords(list, { threshold = 0.5 } = {}) {
  const kws = Array.from(new Set((Array.isArray(list) ? list : String(list || '').split(/\r?\n/)).map((x) => x.trim().toLowerCase().replace(/\s+/g, ' ')).filter(Boolean)));
  kws.sort((a, b) => keyTokens(a).length - keyTokens(b).length || a.localeCompare(b));
  const clusters = [];
  for (const kw of kws) {
    const t = keyTokens(kw);
    let best = null, bestScore = 0;
    for (const c of clusters) {
      const inter = t.filter((x) => c.tokens.has(x)).length;
      const coreHit = c.core.every((x) => t.includes(x));
      const j = inter / (new Set([...t, ...c.core]).size || 1);
      const score = coreHit ? Math.max(j, threshold) : j;
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (best && bestScore >= threshold) { best.keywords.push(kw); t.forEach((x) => best.tokens.add(x)); }
    else clusters.push({ core: t, tokens: new Set(t), keywords: [kw] });
  }
  return clusters.map((c) => ({ name: c.keywords[0], keywords: c.keywords, size: c.keywords.length }))
    .sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
}

/* ------------------------------------------------------------ readability */
export function syllables(word) {
  let w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const m = w.match(/[aeiouy]{1,2}/g);
  return Math.max(1, m ? m.length : 1);
}
export function sentences(text) {
  return String(text || '').replace(/\s+/g, ' ').split(/(?<=[.!?…])\s+(?=[\p{Lu}\p{N}"“'(])/u).map((s) => s.trim()).filter((s) => words(s).length);
}
/** Standard published formulas (Flesch 1948, Kincaid 1975, Gunning 1952, Coleman–Liau 1975, ARI 1967, SMOG 1969). */
export function readability(text) {
  const sents = sentences(text);
  const w = words(text);
  const nW = w.length, nS = Math.max(1, sents.length);
  if (!nW) return null;
  let syl = 0, complex = 0, letters = 0;
  for (const x of w) { const s = syllables(x); syl += s; if (s >= 3 && !/-/.test(x)) complex++; letters += x.replace(/[^\p{L}\p{N}]/gu, '').length; }
  const wps = nW / nS, spw = syl / nW;
  const r = (v) => Math.round(v * 10) / 10;
  const fre = r(206.835 - 1.015 * wps - 84.6 * spw);
  const long = sents.filter((s) => words(s).length > 25);
  return {
    words: nW, sentences: sents.length, syllables: syl, complexWords: complex, avgWordsPerSentence: r(wps), avgSyllablesPerWord: +spw.toFixed(2),
    fleschReadingEase: fre,
    fleschKincaidGrade: r(0.39 * wps + 11.8 * spw - 15.59),
    gunningFog: r(0.4 * (wps + 100 * complex / nW)),
    colemanLiau: r(0.0588 * (letters / nW * 100) - 0.296 * (nS / nW * 100) - 15.8),
    ari: r(4.71 * (letters / nW) + 0.5 * wps - 21.43),
    smog: sents.length >= 3 ? r(1.043 * Math.sqrt(complex * (30 / nS)) + 3.1291) : null,
    longSentences: long.map((s) => ({ text: s, words: words(s).length })),
    readingMinutes: +(nW / 238).toFixed(1),
    level: fre >= 90 ? 'Very easy (age 11)' : fre >= 80 ? 'Easy' : fre >= 70 ? 'Fairly easy' : fre >= 60 ? 'Plain English (age 13–15)' : fre >= 50 ? 'Fairly difficult' : fre >= 30 ? 'Difficult (college)' : 'Very difficult (graduate)'
  };
}

/* ------------------------------------------------------------ content similarity */
function shingles(w, k) { const s = new Set(); for (let i = 0; i + k <= w.length; i++) s.add(w.slice(i, i + k).join(' ')); return s; }
/** Two measures: shared 5-word sequences (copied passages) and cosine similarity of word counts (same topic/wording). */
export function similarity(a, b, { k = 5 } = {}) {
  const wa = words(a), wb = words(b);
  if (!wa.length || !wb.length) return null;
  const sa = shingles(wa, k), sb = shingles(wb, k);
  let inter = 0; for (const x of sa) if (sb.has(x)) inter++;
  const union = sa.size + sb.size - inter;
  const tf = (w) => { const m = new Map(); w.filter((x) => !STOPWORDS.has(x)).forEach((x) => m.set(x, (m.get(x) || 0) + 1)); return m; };
  const ta = tf(wa), tb = tf(wb);
  let dot = 0, na = 0, nb = 0;
  for (const [x, v] of ta) { na += v * v; if (tb.has(x)) dot += v * tb.get(x); }
  for (const v of tb.values()) nb += v * v;
  // merge overlapping shared shingles in A into readable passages
  const passages = [];
  let cur = null;
  for (let i = 0; i + k <= wa.length; i++) {
    if (sb.has(wa.slice(i, i + k).join(' '))) { if (cur && i <= cur.end) cur.end = i + k; else { cur = { start: i, end: i + k }; passages.push(cur); } }
  }
  return {
    wordsA: wa.length, wordsB: wb.length,
    overlapPct: union ? +(inter / union * 100).toFixed(1) : 0,
    containedInB: sa.size ? +(inter / sa.size * 100).toFixed(1) : 0,
    containedInA: sb.size ? +(inter / sb.size * 100).toFixed(1) : 0,
    cosinePct: na && nb ? +(dot / Math.sqrt(na * nb) * 100).toFixed(1) : 0,
    passages: passages.map((p) => ({ text: wa.slice(p.start, p.end).join(' '), words: p.end - p.start })).sort((x, y) => y.words - x.words).slice(0, 20)
  };
}

/* ------------------------------------------------------------ UTM builder */
export function buildUtm(base, p) {
  let u;
  try { u = new URL(String(base || '').trim()); } catch (e) { return { error: 'Enter the full page address, starting with https://' }; }
  if (!/^https?:$/.test(u.protocol)) return { error: 'Only http and https addresses can be tagged.' };
  const need = ['source', 'medium', 'campaign'];
  const missing = need.filter((k) => !String(p[k] || '').trim());
  if (missing.length) return { error: 'Fill in ' + missing.map((k) => 'utm_' + k).join(', ') + '.' };
  const warnings = [];
  for (const k of ['source', 'medium', 'campaign', 'term', 'content', 'id']) {
    const v = String(p[k] || '').trim();
    if (!v) { u.searchParams.delete('utm_' + k); continue; }
    if (/[A-Z]/.test(v)) warnings.push('utm_' + k + ' has capital letters. Google Analytics treats "Email" and "email" as different sources; use lower case.');
    if (/\s/.test(v)) warnings.push('utm_' + k + ' contains spaces; they become %20 or +. Use - or _ instead.');
    u.searchParams.set('utm_' + k, v);
  }
  if (u.hash) warnings.push('The address has a #fragment. Tags placed after # are ignored, so they were placed before it.');
  return { url: u.toString(), warnings: Array.from(new Set(warnings)) };
}

/* ------------------------------------------------------------ XML sitemaps */
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
/** Builds a sitemaps.org 0.9 document. Entries: {loc, lastmod?, changefreq?, priority?}. Max 50,000 URLs per file. */
export function sitemapXml(entries, { includeLastmod = true } = {}) {
  const list = entries.slice(0, 50000);
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
  for (const e of list) {
    lines.push('  <url>', '    <loc>' + xmlEsc(e.loc) + '</loc>');
    if (includeLastmod && e.lastmod) lines.push('    <lastmod>' + xmlEsc(e.lastmod) + '</lastmod>');
    if (e.changefreq) lines.push('    <changefreq>' + xmlEsc(e.changefreq) + '</changefreq>');
    if (e.priority != null && e.priority !== '') lines.push('    <priority>' + Number(e.priority).toFixed(1) + '</priority>');
    lines.push('  </url>');
  }
  lines.push('</urlset>', '');
  return lines.join('\n');
}
const W3C_DATE = /^\d{4}(-\d{2}(-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?)?)?$/;
/** Rules from sitemaps.org and Google's sitemap guidelines, applied to parsed entries. */
export function validateSitemapEntries(kind, entries, { sitemapUrl = '', byteSize = 0 } = {}) {
  const problems = [];
  const add = (sev, msg, where) => problems.push({ sev, msg, where });
  let host = '';
  try { host = new URL(sitemapUrl).host; } catch (e) { /* none */ }
  if (byteSize > 52428800) add('error', 'The file is larger than 50 MB uncompressed (' + (byteSize / 1048576).toFixed(1) + ' MB). Split it.');
  if (entries.length > 50000) add('error', 'More than 50,000 entries (' + entries.length + '). Split it into several sitemaps with a sitemap index.');
  if (!entries.length) add('error', 'No <' + (kind === 'index' ? 'sitemap' : 'url') + '> entries were found.');
  const seen = new Set();
  entries.forEach((e, i) => {
    const where = e.loc || 'entry ' + (i + 1);
    if (!e.loc) { add('error', 'Missing <loc>.', 'entry ' + (i + 1)); return; }
    let u = null;
    try { u = new URL(e.loc); } catch (x) { add('error', '<loc> is not a full URL.', where); return; }
    if (!/^https?:$/.test(u.protocol)) add('error', '<loc> must use http or https.', where);
    if (e.loc.length > 2048) add('error', 'URL longer than 2,048 characters.', where);
    if (host && u.host !== host) add('warning', 'URL is on a different host (' + u.host + ') from the sitemap. Google ignores it unless the other site is verified for cross-submission.', where);
    if (/\s/.test(e.loc)) add('error', 'URL contains spaces; encode them as %20.', where);
    if (u.hash) add('warning', 'URL contains a #fragment, which search engines ignore.', where);
    if (seen.has(e.loc)) add('warning', 'Duplicate URL.', where); else seen.add(e.loc);
    if (e.lastmod != null && e.lastmod !== '') {
      if (!W3C_DATE.test(e.lastmod.trim())) add('error', '<lastmod> "' + e.lastmod + '" is not in W3C date format (e.g. 2026-12-19 or 2026-12-19T10:00:00+00:00).', where);
      else if (Date.parse(e.lastmod) > Date.now() + 86400000) add('warning', '<lastmod> is in the future.', where);
    }
    if (kind !== 'index') {
      if (e.priority != null && e.priority !== '' && !(+e.priority >= 0 && +e.priority <= 1)) add('error', '<priority> must be between 0.0 and 1.0.', where);
      if (e.changefreq && !/^(always|hourly|daily|weekly|monthly|yearly|never)$/.test(e.changefreq.trim())) add('error', '<changefreq> "' + e.changefreq + '" is not an allowed value.', where);
    }
  });
  return problems;
}

/* ------------------------------------------------------------ SERP snippet width (approximate) */
// Approximate advance widths of Arial at 20 px (Google's desktop title) per character class.
const W20 = { narrow: 5.6, mid: 10, wide: 15, upper: 13.3, space: 5.6, digit: 11.1 };
export function textWidth(s, px = 20) {
  let w = 0;
  for (const ch of String(s || '')) {
    if (ch === ' ') w += W20.space;
    else if (/[iljtf.,;:'!|I()\[\]]/.test(ch)) w += W20.narrow;
    else if (/[mwMW@%]/.test(ch)) w += W20.wide;
    else if (/[0-9]/.test(ch)) w += W20.digit;
    else if (/[A-Z]/.test(ch)) w += W20.upper;
    else w += W20.mid;
  }
  return Math.round(w * px / 20);
}
/** Google shows about 600 px of a desktop title (20 px Arial). Descriptions are cut at roughly 155-160 characters on desktop. */
export function snippetFit(title, description) {
  const tw = textWidth(title, 20);
  const cutPx = (s, max, px) => { let out = ''; for (const ch of String(s || '')) { if (textWidth(out + ch + '…', px) > max) return out.trimEnd() + ' …'; out += ch; } return out; };
  const chars = [...String(description || '')];
  const cutChars = (max) => { const t = chars.slice(0, max).join(''); const sp = t.lastIndexOf(' '); return (sp > max * 0.7 ? t.slice(0, sp) : t).trimEnd() + ' …'; };
  return {
    title: { chars: [...String(title || '')].length, px: tw, max: 600, unit: 'px', fits: tw <= 600, shown: tw <= 600 ? title : cutPx(title, 600, 20) },
    description: { chars: chars.length, max: 160, unit: 'chars', fits: chars.length <= 160, shown: chars.length <= 160 ? description : cutChars(157) }
  };
}
export function titleAdvice(t) {
  const n = [...String(t || '').trim()].length, out = [];
  if (!n) return [{ sev: 'error', msg: 'There is no title. Every page needs a unique <title>.' }];
  if (n < 30) out.push({ sev: 'warning', msg: 'Short (' + n + ' characters). Use 30–60 characters to describe the page and include the main keyword.' });
  if (n > 60) out.push({ sev: 'warning', msg: 'Long (' + n + ' characters). Google usually cuts titles around 60 characters (600 px).' });
  if (/(\b\w+\b)(?:.*\b\1\b){2,}/i.test(t)) out.push({ sev: 'notice', msg: 'A word is repeated three or more times; this can look like keyword stuffing.' });
  if (t === t.toUpperCase() && /[A-Z]/.test(t)) out.push({ sev: 'notice', msg: 'All capitals reads as shouting in results.' });
  if (!out.length) out.push({ sev: 'good', msg: 'Good length (' + n + ' characters).' });
  return out;
}
export function descriptionAdvice(d) {
  const n = [...String(d || '').trim()].length, out = [];
  if (!n) return [{ sev: 'warning', msg: 'There is no meta description. Google will write its own snippet from the page text.' }];
  if (n < 70) out.push({ sev: 'warning', msg: 'Short (' + n + ' characters). Use 70–160 characters so the snippet sells the click.' });
  if (n > 160) out.push({ sev: 'warning', msg: 'Long (' + n + ' characters). Google usually cuts descriptions around 155–160 characters on desktop.' });
  if (!out.length) out.push({ sev: 'good', msg: 'Good length (' + n + ' characters).' });
  return out;
}

/* ------------------------------------------------------------ hreflang */
const LANGS = new Set('aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu'.split(' '));
const REGIONS = new Set('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' '));
/** Checks one hreflang code against Google's rules: ISO 639-1 language, optional script, optional ISO 3166-1 region, or x-default. */
export function checkHreflangCode(code) {
  const c = String(code || '').trim();
  if (/^x-default$/i.test(c)) return null;
  const m = c.match(/^([a-zA-Z]{2,3})(?:-([a-zA-Z]{4}))?(?:-([a-zA-Z]{2}|\d{3}))?$/);
  if (!m) return '"' + c + '" is not a valid code. Use a language (en) or language-region (en-GB), or x-default.';
  if (!LANGS.has(m[1].toLowerCase())) return '"' + m[1] + '" is not an ISO 639-1 language code.' + (REGIONS.has(m[1].toUpperCase()) ? ' It looks like a country code: hreflang needs the language first (e.g. en-' + m[1].toUpperCase() + ').' : '');
  if (m[3] && !/^\d+$/.test(m[3]) && !REGIONS.has(m[3].toUpperCase())) return '"' + m[3] + '" is not an ISO 3166-1 country code' + (m[3].toUpperCase() === 'UK' ? ' (the UK is GB, as in en-GB).' : '.') ;
  return null;
}
/** pages: Map(url → {entries:[{lang, href}], status}) for the start page and every alternate it lists. */
export function validateHreflang(startUrl, pages) {
  const problems = [];
  const add = (sev, msg, where) => problems.push({ sev, msg, where });
  const norm = (u) => { try { const x = new URL(u); x.hash = ''; return x.href; } catch (e) { return u; } };
  const start = pages.get(norm(startUrl));
  if (!start || !start.entries.length) { add('notice', 'The page has no hreflang annotations (in HTML or HTTP headers). That is fine for a single-language site.', startUrl); return problems; }
  for (const [url, p] of pages) {
    if (!p.entries) continue;
    const codes = new Map();
    for (const e of p.entries) {
      const bad = checkHreflangCode(e.lang); if (bad) add('error', bad, url);
      let abs = true; try { if (!/^https?:/.test(new URL(e.href).protocol)) abs = false; } catch (x) { abs = false; }
      if (!abs || !/^https?:\/\//i.test(e.href)) add('error', 'hreflang="' + e.lang + '" uses "' + e.href + '": alternate URLs must be absolute (https://…).', url);
      const k = String(e.lang).toLowerCase();
      if (codes.has(k) && codes.get(k) !== norm(e.href)) add('error', 'hreflang="' + e.lang + '" is listed twice with different URLs.', url);
      codes.set(k, norm(e.href));
    }
    if (p.entries.length && ![...codes.values()].includes(norm(url))) add('error', 'The page does not list itself. Each page must include a hreflang link to its own URL.', url);
    if (p.status && p.status !== 200) add('error', 'This alternate answers HTTP ' + p.status + '. hreflang targets must return 200.', url);
  }
  // return links: if A lists B, B must list A
  for (const e of start.entries) {
    const target = norm(e.href);
    if (target === norm(startUrl)) continue;
    const t = pages.get(target);
    if (!t) continue;
    if (t.error) { add('error', 'Could not open ' + target + ': ' + t.error, target); continue; }
    if (!t.entries.some((x) => norm(x.href) === norm(startUrl))) add('error', 'No return link: ' + target + ' (' + e.lang + ') does not link back to the start page. Google ignores one-way hreflang pairs.', target);
  }
  if (!start.entries.some((e) => /^x-default$/i.test(e.lang))) add('notice', 'No x-default. Optional, but recommended as the fallback for visitors whose language you do not list.', startUrl);
  return problems;
}

/* ------------------------------------------------------------ schema.org (JSON-LD) */
const T = (o) => [].concat(o && o['@type'] || []).map(String);
const has = (o, k) => o && o[k] != null && o[k] !== '' && !(Array.isArray(o[k]) && !o[k].length);
/**
 * Required (and key recommended) properties for Google rich results, from Google Search Central's
 * structured-data documentation. This is a field check, not Google's full rich-results verdict.
 */
export const SCHEMA_RULES = {
  Article: { required: [], recommended: ['headline', 'image', 'datePublished', 'dateModified', 'author'] },
  NewsArticle: { required: [], recommended: ['headline', 'image', 'datePublished', 'dateModified', 'author'] },
  BlogPosting: { required: [], recommended: ['headline', 'image', 'datePublished', 'dateModified', 'author'] },
  Product: { required: ['name'], oneOf: [['offers', 'review', 'aggregateRating']], recommended: ['image', 'description', 'brand', 'sku'] },
  Offer: { required: ['price|priceSpecification'], recommended: ['priceCurrency', 'availability', 'url'] },
  FAQPage: { required: ['mainEntity'], recommended: [] },
  Question: { required: ['name', 'acceptedAnswer'], recommended: [] },
  Answer: { required: ['text'], recommended: [] },
  BreadcrumbList: { required: ['itemListElement'], recommended: [] },
  ListItem: { required: ['position'], recommended: ['name', 'item'] },
  LocalBusiness: { required: ['name', 'address'], recommended: ['telephone', 'url', 'openingHoursSpecification', 'geo', 'image', 'priceRange'] },
  Organization: { required: [], recommended: ['name', 'url', 'logo', 'sameAs', 'contactPoint'] },
  Event: { required: ['name', 'startDate', 'location'], recommended: ['endDate', 'eventStatus', 'image', 'description', 'offers', 'organizer'] },
  Recipe: { required: ['name', 'image'], recommended: ['author', 'datePublished', 'description', 'recipeIngredient', 'recipeInstructions', 'totalTime', 'nutrition'] },
  JobPosting: { required: ['title', 'description', 'datePosted', 'hiringOrganization', 'jobLocation|applicantLocationRequirements'], recommended: ['validThrough', 'employmentType', 'baseSalary'] },
  VideoObject: { required: ['name', 'thumbnailUrl', 'uploadDate'], recommended: ['description', 'contentUrl|embedUrl', 'duration'] },
  Review: { required: ['author', 'itemReviewed|@parent', 'reviewRating'], recommended: ['datePublished'] },
  AggregateRating: { required: ['ratingValue', 'ratingCount|reviewCount'], recommended: ['bestRating'] },
  WebSite: { required: [], recommended: ['name', 'url'] },
  Person: { required: ['name'], recommended: ['url', 'sameAs', 'image'] },
  SoftwareApplication: { required: ['name', 'offers|aggregateRating|review'], recommended: ['applicationCategory', 'operatingSystem'] },
  WebApplication: { required: ['name', 'offers|aggregateRating|review'], recommended: ['applicationCategory', 'operatingSystem'] }
};
const LB_SUBTYPES = /(Store|Restaurant|Dentist|Hotel|Physician|Attorney|Bakery|Cafe|Agency|Shop|Salon|Clinic|Gym|AutoRepair|Plumber|Electrician|RealEstateAgent|TravelAgency|LegalService|FinancialService|FoodEstablishment|HealthAndBeautyBusiness|HomeAndConstructionBusiness|LodgingBusiness|ProfessionalService|SportsActivityLocation|EntertainmentBusiness|AutomotiveBusiness|MedicalBusiness)$/;
function ruleFor(type) { if (SCHEMA_RULES[type]) return [type, SCHEMA_RULES[type]]; if (LB_SUBTYPES.test(type)) return ['LocalBusiness', SCHEMA_RULES.LocalBusiness]; return [null, null]; }
/** Walks one parsed JSON-LD value (object, array or @graph) and reports missing fields per typed node. */
export function validateJsonLd(data) {
  const nodes = [];
  const walk = (o, path, parent) => {
    if (Array.isArray(o)) { o.forEach((x, i) => walk(x, path + '[' + i + ']', parent)); return; }
    if (!o || typeof o !== 'object') return;
    if (o['@graph']) walk(o['@graph'], path + '.@graph', parent);
    const types = T(o);
    if (types.length) {
      for (const t of types) {
        const [ruleName, rule] = ruleFor(t);
        const node = { type: t, path, errors: [], warnings: [], known: !!rule };
        if (rule) {
          for (const req of rule.required) {
            const alts = req.split('|');
            if (alts.includes('@parent') && parent) continue;
            if (!alts.some((k) => k !== '@parent' && has(o, k))) node.errors.push('Missing required property "' + alts.filter((k) => k !== '@parent').join('" or "') + '".');
          }
          for (const grp of rule.oneOf || []) if (!grp.some((k) => has(o, k))) node.errors.push('Needs at least one of: ' + grp.join(', ') + '.');
          for (const rec of rule.recommended) { const alts = rec.split('|'); if (!alts.some((k) => has(o, k))) node.warnings.push('Recommended property "' + alts.join('" or "') + '" is missing.'); }
          if (ruleName === 'BreadcrumbList' && Array.isArray(o.itemListElement)) {
            o.itemListElement.forEach((li, i) => { if (li && !has(li, 'item') && i < o.itemListElement.length - 1) node.errors.push('Breadcrumb item ' + (i + 1) + ' has no "item" URL (only the last crumb may omit it).'); if (li && li.position != null && +li.position !== i + 1) node.warnings.push('Breadcrumb item ' + (i + 1) + ' has position ' + li.position + '.'); });
          }
          if (ruleName === 'Offer' && has(o, 'price') && !/^\d+(\.\d+)?$/.test(String(o.price))) node.errors.push('"price" must be a number like 19.99, without currency symbols or commas.');
          if (/Date|date/.test(JSON.stringify(rule))) for (const k of ['datePublished', 'dateModified', 'startDate', 'endDate', 'uploadDate', 'datePosted', 'validThrough']) if (has(o, k) && isNaN(Date.parse(o[k]))) node.errors.push('"' + k + '" is not a valid ISO 8601 date.');
        }
        nodes.push(node);
      }
    }
    for (const [k, v] of Object.entries(o)) if (k !== '@graph' && v && typeof v === 'object') walk(v, path + '.' + k, types.length ? o : parent);
  };
  walk(data, '$', null);
  if (data && typeof data === 'object' && !Array.isArray(data) && !data['@context'] && !(data['@graph'])) nodes.unshift({ type: '(document)', path: '$', errors: ['Missing "@context": "https://schema.org".'], warnings: [], known: true });
  return nodes;
}

/* ------------------------------------------------------------ misc */
/** Splits pasted text into unique absolute http(s) URLs (one per line, or any whitespace/commas). */
export function parseUrlList(text, max = 500) {
  const seen = new Set(), out = [], bad = [];
  for (const orig of String(text || '').split(/[\s,]+/)) {
    let raw = orig.trim(); if (!raw) continue;
    if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw.replace(/^\/+/, '');
    try { const u = new URL(raw); if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) throw 0; if (!seen.has(u.href)) { seen.add(u.href); out.push(u.href); } } catch (e) { bad.push(orig.trim()); }
  }
  return { urls: out.slice(0, max), extra: Math.max(0, out.length - max), invalid: bad };
}
export function statusClass(s) { return !s ? 'error' : s < 300 ? 'good' : s < 400 ? 'redirect' : s < 500 ? 'error' : 'error'; }

/* ------------------------------------------------------------ robots.txt (Google's rules, RFC 9309) */
export function parseRobotsFull(text) {
  const groups = [], sitemaps = [], lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  let cur = null, lastAgent = false;
  lines.forEach((raw, i) => {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) return;
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) return;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === 'sitemap') { sitemaps.push({ url: val, line: i + 1 }); return; }
    if (key === 'user-agent') { if (!cur || !lastAgent) { cur = { agents: [], rules: [], line: i + 1 }; groups.push(cur); } cur.agents.push(val.toLowerCase()); lastAgent = true; return; }
    lastAgent = false;
    if (cur && (key === 'allow' || key === 'disallow')) cur.rules.push({ allow: key === 'allow', path: val, line: i + 1, text: raw.trim() });
    else if (cur && key === 'crawl-delay') cur.crawlDelay = val;
  });
  return { groups, sitemaps };
}
function robotsPattern(path, rule) {
  let re = '^';
  for (const ch of rule) re += ch === '*' ? '.*' : ch === '$' ? '$' : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try { return new RegExp(re).test(path); } catch (e) { return path.startsWith(rule); }
}
/** Which group applies to a crawler, and the rule that decides a URL. Longest matching rule wins; Allow wins ties. */
export function robotsVerdict(text, url, agent = 'Googlebot') {
  const r = parseRobotsFull(text);
  let u; try { u = new URL(url); } catch (e) { return { error: 'Enter a full URL or a path starting with /.' }; }
  const path = (u.pathname || '/') + u.search;
  if (u.pathname === '/robots.txt') return { allowed: true, rule: null, agentGroup: null, note: 'robots.txt itself is always allowed.' };
  const token = String(agent || '*').toLowerCase().split(/[\/\s]/)[0];
  let best = '';
  for (const g of r.groups) for (const a of g.agents) if (a !== '*' && (token === a || token.startsWith(a)) && a.length > best.length) best = a;
  const chosen = r.groups.filter((g) => best ? g.agents.includes(best) : g.agents.includes('*'));
  const rules = chosen.flatMap((g) => g.rules);
  let win = null;
  for (const x of rules) {
    if (x.path === '') continue;
    if (robotsPattern(path, x.path) && (!win || x.path.length > win.path.length || (x.path.length === win.path.length && x.allow && !win.allow))) win = x;
  }
  return { allowed: !win || win.allow, rule: win, agentGroup: chosen.length ? (best || '*') : null, path, groups: r.groups.length, sitemaps: r.sitemaps };
}
export function lintRobots(text, { bytes = 0 } = {}) {
  const out = [], add = (sev, msg, line) => out.push({ sev, msg, line });
  const known = /^(user-agent|allow|disallow|sitemap|crawl-delay|host|clean-param|request-rate|visit-time)$/;
  let sawAgent = false;
  String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/#.*$/, '').trim(), n = i + 1;
    if (!line) return;
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) { add('error', 'Line is not "field: value" and will be ignored: ' + line.slice(0, 80), n); return; }
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (!known.test(key)) { add(key === 'noindex' ? 'warning' : 'notice', key === 'noindex' ? 'Google stopped supporting "noindex" in robots.txt in 2019. Use a meta robots tag or X-Robots-Tag header.' : 'Unknown field "' + m[1] + '"; Google ignores it.', n); return; }
    if (key === 'user-agent') { sawAgent = true; if (!val) add('error', 'Empty User-agent.', n); return; }
    if ((key === 'allow' || key === 'disallow') && !sawAgent) add('error', m[1] + ' appears before any User-agent line, so it belongs to no group and is ignored.', n);
    if ((key === 'allow' || key === 'disallow') && val && !/^[\/*]/.test(val)) add('warning', 'Paths should start with "/" or "*": "' + val + '".', n);
    if (key === 'crawl-delay') add('notice', 'Googlebot ignores Crawl-delay (Bing and Yandex use it).', n);
    if (key === 'host' || key === 'clean-param') add('notice', m[1] + ' is a Yandex-only directive.', n);
    if (key === 'sitemap' && !/^https?:\/\//i.test(val)) add('error', 'Sitemap must be a full URL (https://…): "' + val + '".', n);
  });
  if (bytes > 512000) add('warning', 'The file is over 500 KiB; Google ignores everything after the first 500 KiB.');
  const r = parseRobotsFull(text);
  if (r.groups.some((g) => g.agents.includes('*') && g.rules.some((x) => !x.allow && x.path === '/') && !g.rules.some((x) => x.allow))) add('warning', 'User-agent: * has "Disallow: /", which blocks the whole site for every crawler.');
  if (!r.sitemaps.length) add('notice', 'No Sitemap line. Adding one helps crawlers find your XML sitemap.');
  return out;
}
