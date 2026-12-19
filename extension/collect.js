/* Runs inside the checked tab (injected with chrome.scripting on click). Must be self-contained:
   it only reads the page and returns plain data. Nothing is sent anywhere. */
export function collectPage() {
  const d = document;
  const q = (s) => d.querySelector(s);
  const all = (s) => Array.from(d.querySelectorAll(s));
  const meta = (n) => { const e = q('meta[name="' + n + '" i]') || q('meta[property="' + n + '" i]'); return e ? (e.getAttribute('content') || '').trim() : null; };
  const abs = (h) => { try { return new URL(h, location.href).href; } catch (e) { return h; } };
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const host = location.hostname.replace(/^www\./, '');

  const links = all('a[href]').map((a) => {
    const href = a.getAttribute('href') || '';
    let kind = 'other';
    try {
      const u = new URL(href, location.href);
      if (/^https?:$/.test(u.protocol)) { const h = u.hostname.replace(/^www\./, ''); kind = h === host || h.endsWith('.' + host) ? 'internal' : 'external'; }
      else if (u.protocol === 'javascript:') kind = 'javascript';
    } catch (e) { /* keep other */ }
    const text = clean(a.textContent) || clean(a.getAttribute('aria-label')) || clean(a.getAttribute('title')) || (a.querySelector('img[alt]') ? clean(a.querySelector('img[alt]').getAttribute('alt')) : '');
    return { kind, text: text.slice(0, 120), rel: (a.getAttribute('rel') || '').toLowerCase() };
  });
  const imgs = all('img').map((i) => ({ alt: i.hasAttribute('alt') ? i.getAttribute('alt') : null, w: i.getAttribute('width'), h: i.getAttribute('height'), nw: i.naturalWidth, src: (i.currentSrc || i.src || '').slice(0, 300) }));

  const body = d.body ? d.body.cloneNode(true) : d.createElement('body');
  body.querySelectorAll('script,style,noscript,svg,template,nav,header,footer,aside,form').forEach((e) => e.remove());
  const main = body.querySelector('main, article, [role="main"]');
  const textRoot = main && clean(main.textContent).split(' ').length > 150 ? main : body;
  textRoot.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,td,th,div,br').forEach((e) => e.append(d.createTextNode('. ')));
  const text = clean(textRoot.textContent).replace(/(\s*\.\s*){2,}/g, '. ').slice(0, 200000);

  const schema = [];
  all('script[type="application/ld+json" i]').forEach((s) => {
    try {
      const walk = (o) => { if (Array.isArray(o)) return o.forEach(walk); if (!o || typeof o !== 'object') return; if (o['@type']) [].concat(o['@type']).forEach((t) => schema.push(String(t))); if (o['@graph']) walk(o['@graph']); };
      walk(JSON.parse(s.textContent));
    } catch (e) { schema.push('(invalid JSON-LD)'); }
  });

  return {
    url: location.href,
    lang: d.documentElement.getAttribute('lang') || '',
    titles: all('title').map((t) => clean(t.textContent)),
    descriptions: all('meta[name="description" i]').map((m) => clean(m.getAttribute('content'))),
    robots: all('meta[name="robots" i], meta[name="googlebot" i]').map((m) => (m.getAttribute('content') || '').toLowerCase()).join(', '),
    viewport: meta('viewport'),
    canonicals: all('link[rel~="canonical" i]').map((l) => abs(l.getAttribute('href') || '')),
    hreflang: all('link[rel~="alternate" i][hreflang]').map((l) => ({ lang: l.getAttribute('hreflang'), href: abs(l.getAttribute('href') || '') })),
    headings: all('h1,h2,h3,h4,h5,h6').map((e) => ({ level: +e.tagName[1], text: clean(e.textContent).slice(0, 160) })).slice(0, 300),
    og: { title: meta('og:title'), description: meta('og:description'), image: meta('og:image') ? abs(meta('og:image')) : null, url: meta('og:url'), type: meta('og:type') },
    twitter: { card: meta('twitter:card'), image: meta('twitter:image') },
    favicon: !!q('link[rel~="icon" i]'),
    links, imgs, text, schema,
    microdata: all('[itemscope][itemtype]').length
  };
}
