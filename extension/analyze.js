/* Turns the data collected from a page into checks. Pure functions: no DOM, no chrome APIs. */
import { titleAdvice, descriptionAdvice, snippetFit, keywordDensity, readability, checkHreflangCode } from './seo-tools-core.js';

export function analyze(p) {
  const out = { issues: [], score: 100 };
  const add = (sev, area, msg) => out.issues.push({ sev, area, msg });
  const title = p.titles[0] || '';
  const desc = p.descriptions[0] || '';

  // indexing
  const robotTokens = p.robots.split(/[,\s]+/).map((t) => t.trim()).filter(Boolean);
  const noindex = robotTokens.includes('noindex') || robotTokens.includes('none');
  if (noindex) add('error', 'Indexing', 'This page is set to noindex, so it will not appear in Google.');
  if (p.canonicals.length > 1 && new Set(p.canonicals).size > 1) add('error', 'Indexing', 'Several different canonical tags. Google ignores conflicting canonicals.');
  const canon = p.canonicals[0] || null;
  const norm = (u) => { try { const x = new URL(u); x.hash = ''; return x.href.replace(/\/$/, ''); } catch (e) { return u; } };
  if (!canon) add('notice', 'Indexing', 'No canonical tag.');
  else if (norm(canon) !== norm(p.url)) add('notice', 'Indexing', 'The canonical points to another URL: ' + canon);
  if (/^http:/.test(p.url)) add('error', 'Security', 'The page is not served over HTTPS.');

  // title / description
  if (p.titles.length > 1) add('warning', 'Title', p.titles.length + ' <title> tags; keep one.');
  titleAdvice(title).forEach((a) => a.sev !== 'good' && add(a.sev, 'Title', a.msg));
  if (p.descriptions.length > 1) add('warning', 'Description', p.descriptions.length + ' meta descriptions; keep one.');
  descriptionAdvice(desc).forEach((a) => a.sev !== 'good' && add(a.sev, 'Description', a.msg));

  // headings
  const h1 = p.headings.filter((h) => h.level === 1);
  if (!h1.length) add('error', 'Headings', 'No H1 heading.');
  else if (h1.length > 1) add('warning', 'Headings', h1.length + ' H1 headings; one is clearest.');
  let prev = 0, skips = 0;
  p.headings.forEach((h) => { if (prev && h.level > prev + 1) skips++; prev = h.level; });
  if (skips) add('notice', 'Headings', skips + ' skipped heading level(s), e.g. H2 straight to H4.');

  // mobile
  if (!p.viewport) add('error', 'Mobile', 'No viewport meta tag; phones will show a zoomed-out page.');
  else if (/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/i.test(p.viewport)) add('warning', 'Mobile', 'The viewport blocks zooming.');
  if (!p.lang) add('notice', 'Accessibility', 'No lang attribute on <html>.');

  // images
  const noAlt = p.imgs.filter((i) => i.alt === null).length;
  if (noAlt) add('warning', 'Images', noAlt + ' image(s) have no alt attribute.');
  const noDims = p.imgs.filter((i) => !i.w || !i.h).length;
  if (noDims) add('notice', 'Images', noDims + ' image(s) have no width/height (layout shift).');

  // links
  const empty = p.links.filter((l) => l.kind !== 'other' && !l.text).length;
  if (empty) add('warning', 'Links', empty + ' link(s) have no text.');
  const internal = p.links.filter((l) => l.kind === 'internal').length;
  if (internal < 3) add('notice', 'Links', 'Only ' + internal + ' internal link(s).');

  // social / schema
  if (!p.og.title || !p.og.image) add('notice', 'Social', 'Missing ' + [!p.og.title && 'og:title', !p.og.image && 'og:image'].filter(Boolean).join(' and ') + ' (link previews).');
  if (p.schema.includes('(invalid JSON-LD)')) add('error', 'Schema', 'A JSON-LD block has a syntax error and is ignored.');
  if (!p.schema.length && !p.microdata) add('notice', 'Schema', 'No structured data.');
  p.hreflang.forEach((h) => { const bad = checkHreflangCode(h.lang); if (bad) add('error', 'Hreflang', bad); });

  // content
  const rd = readability(p.text);
  const kd = keywordDensity(p.text, { minCount: 2, limit: 8 });
  if (kd.total < 300 && !noindex) add('notice', 'Content', 'Thin content: about ' + kd.total + ' words of main text.');

  const W = { error: 12, warning: 5, notice: 1.5 };
  out.score = Math.max(0, Math.round(100 - out.issues.reduce((a, i) => a + W[i.sev], 0)));
  out.summary = { title, desc, canon, noindex, fit: snippetFit(title, desc), words: kd.total, readability: rd, top: kd.phrases, h1: h1.map((h) => h.text),
    counts: { internal, external: p.links.filter((l) => l.kind === 'external').length, nofollow: p.links.filter((l) => /nofollow|sponsored|ugc/.test(l.rel)).length, images: p.imgs.length, noAlt } };
  const order = { error: 0, warning: 1, notice: 2 };
  out.issues.sort((a, b) => order[a.sev] - order[b.sev]);
  return out;
}
