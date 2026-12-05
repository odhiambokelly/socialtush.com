/* SocialTush File Converter: document engine (ODT, RTF, EPUB, PDF, PPTX, ODP). Loaded only when needed.
 * Reads and writes these formats with the shared "blocks" document model of fc-core.js.
 * PDF reading uses PDF.js (Mozilla, Apache-2.0). Everything runs in the browser. */
(function (root) {
  'use strict';
  var FC = root.FC, _ = FC._;
  var esc = _.esc, xmlText = _.xmlText, utf8 = _.utf8, out = _.out, baseName = FC.baseName;
  var fflate = root.fflate;

  function zip(files, stored) {
    var o = {};
    Object.keys(files).forEach(function (k) {
      var v = typeof files[k] === 'string' ? utf8(files[k]) : files[k];
      o[k] = stored && stored.indexOf(k) >= 0 ? [v, { level: 0 }] : v;
    });
    return fflate.zipSync(o, { level: 6 });
  }
  function unzip(bytes) { try { return fflate.unzipSync(bytes); } catch (e) { throw new Error('The file is damaged (it is not a valid ZIP-based document).'); } }
  function text(u8) { return new TextDecoder('utf-8').decode(u8); }
  function kids(el) { return Array.prototype.slice.call(el ? el.childNodes : []); }
  function local(n) { return n.localName || n.nodeName.replace(/^.*:/, ''); }
  function attr(el, name) {
    // Namespaced attributes: match by local name so prefixes do not matter.
    if (!el || !el.attributes) return null;
    for (var i = 0; i < el.attributes.length; i++) { var a = el.attributes[i]; if ((a.localName || a.name.replace(/^.*:/, '')) === name) return a.value; }
    return null;
  }
  function byLocal(el, name) {
    var r = [];
    (function walk(n) { kids(n).forEach(function (c) { if (c.nodeType === 1) { if (local(c) === name) r.push(c); walk(c); } }); })(el);
    return r;
  }
  function merge(runs) {
    var o = [];
    runs.forEach(function (r) {
      if (!r.text) return;
      var l = o[o.length - 1];
      if (l && !!l.b === !!r.b && !!l.i === !!r.i && !!l.code === !!r.code && (l.href || '') === (r.href || '')) l.text += r.text; else o.push(r);
    });
    return o;
  }
  function blk(type, runs, extra) { var b = { type: type, runs: merge(runs) }; if (extra) Object.keys(extra).forEach(function (k) { b[k] = extra[k]; }); return b; }
  function hasText(b) { return _.runsText(b.runs).trim() !== ''; }

  // ================================================================ ODT
  function odtStyles(doc) {
    var map = {};
    byLocal(doc, 'style').forEach(function (s) {
      var name = attr(s, 'name'), tp = byLocal(s, 'text-properties')[0], pp = attr(s, 'parent-style-name');
      map[name] = { b: tp && /bold|[6-9]00/.test(attr(tp, 'font-weight') || ''), i: tp && attr(tp, 'font-style') === 'italic', mono: tp && /mono|courier|consolas/i.test(attr(tp, 'font-name') || ''), parent: pp, family: attr(s, 'family') };
    });
    var lists = {};
    byLocal(doc, 'list-style').forEach(function (ls) {
      var lvl = kids(ls).filter(function (c) { return c.nodeType === 1; })[0];
      lists[attr(ls, 'name')] = lvl && local(lvl) === 'list-level-style-number';
    });
    return { text: map, lists: lists };
  }
  function odtRuns(el, st, base) {
    var runs = [];
    kids(el).forEach(function (n) {
      if (n.nodeType === 3) { runs.push({ text: n.nodeValue, b: base.b, i: base.i, code: base.code, href: base.href }); return; }
      if (n.nodeType !== 1) return;
      var nm = local(n);
      if (nm === 's') runs.push({ text: new Array((+attr(n, 'c') || 1) + 1).join(' '), b: base.b, i: base.i, code: base.code, href: base.href });
      else if (nm === 'tab') runs.push({ text: '\t', b: base.b, i: base.i, href: base.href });
      else if (nm === 'line-break') runs.push({ text: '\n', b: base.b, i: base.i, href: base.href });
      else if (nm === 'span') {
        var s = st.text[attr(n, 'style-name')] || {};
        runs = runs.concat(odtRuns(n, st, { b: base.b || s.b, i: base.i || s.i, code: base.code || s.mono, href: base.href }));
      } else if (nm === 'a') runs = runs.concat(odtRuns(n, st, { b: base.b, i: base.i, code: base.code, href: attr(n, 'href') }));
      else if (nm === 'note' || nm === 'annotation' || nm === 'bookmark' || nm === 'bookmark-start' || nm === 'bookmark-end' || nm === 'soft-page-break' || nm === 'sequence-decls') { /* skip */ }
      else runs = runs.concat(odtRuns(n, st, base));
    });
    return runs;
  }
  function odtBlocks(container, st, out, listInfo) {
    kids(container).forEach(function (n) {
      if (n.nodeType !== 1) return;
      var nm = local(n);
      if (nm === 'h') {
        var lvl = Math.min(3, Math.max(1, +attr(n, 'outline-level') || 1));
        out.push(blk('h' + lvl, odtRuns(n, st, {})));
      } else if (nm === 'p') {
        var ps = st.text[attr(n, 'style-name')] || {}, pname = (attr(n, 'style-name') || '') + ' ' + (ps.parent || '');
        var runs = odtRuns(n, st, { b: ps.b, i: ps.i, code: ps.mono });
        if (listInfo) { listInfo.n++; out.push(blk('li', runs, { ordered: listInfo.ordered, num: listInfo.n })); }
        else if (/Preformatted|Code|Source/i.test(pname) || ps.mono) out.push(blk('pre', runs.map(function (r) { return { text: r.text }; })));
        else if (/Quot/i.test(pname)) out.push(blk('quote', runs));
        else if (/^\s*Title/i.test(pname)) out.push(blk('h1', runs));
        else out.push(blk('p', runs));
      } else if (nm === 'list') {
        var styleName = attr(n, 'style-name');
        var ordered = listInfo ? listInfo.ordered : !!st.lists[styleName];
        var li = { ordered: styleName && styleName in st.lists ? !!st.lists[styleName] : ordered, n: 0 };
        kids(n).forEach(function (item) {
          if (item.nodeType !== 1 || !/^list-(item|header)$/.test(local(item))) return;
          odtBlocks(item, st, out, li);
        });
      } else if (nm === 'table') {
        byLocal(n, 'table-row').forEach(function (row) {
          var cells = byLocal(row, 'table-cell').map(function (c) { return byLocal(c, 'p').map(function (p) { return _.runsText(odtRuns(p, st, {})); }).join(' '); });
          out.push(blk('p', [{ text: cells.join('\t') }]));
        });
      } else if (nm === 'section' || nm === 'list-item' || nm === 'frame' || nm === 'text-box') odtBlocks(n, st, out, listInfo);
    });
  }
  function readOdf(bytes, kind) {
    var z = unzip(bytes);
    if (!z['content.xml']) throw new Error('This file is damaged: it has no content.');
    var doc = _.parseXml(text(z['content.xml']));
    var st = odtStyles(doc);
    if (z['styles.xml']) { var s2 = odtStyles(_.parseXml(text(z['styles.xml']))); Object.keys(s2.text).forEach(function (k) { if (!st.text[k]) st.text[k] = s2.text[k]; }); Object.keys(s2.lists).forEach(function (k) { if (!(k in st.lists)) st.lists[k] = s2.lists[k]; }); }
    var blocks = [];
    var title = '';
    if (z['meta.xml']) { var t = byLocal(_.parseXml(text(z['meta.xml'])), 'title')[0]; if (t) title = t.textContent; }
    if (kind === 'odp') {
      byLocal(doc, 'page').forEach(function (pg, i) {
        blocks.push(blk('h2', [{ text: 'Slide ' + (i + 1) }]));
        byLocal(pg, 'frame').forEach(function (fr) {
          var cls = attr(fr, 'class') || '';
          if (cls === 'page' || /notes/.test(cls)) return;
          var tmp = [];
          byLocal(fr, 'text-box').forEach(function (tb) { odtBlocks(tb, st, tmp, null); });
          tmp.forEach(function (b) { if (cls === 'title' && b.type === 'p') b.type = 'h3'; if (hasText(b)) blocks.push(b); });
        });
      });
    } else {
      var body = byLocal(doc, 'text')[0];
      kids(byLocal(doc, 'body')[0]).forEach(function (c) { if (c.nodeType === 1 && local(c) === 'text') body = c; });
      odtBlocks(body, st, blocks, null);
    }
    return { blocks: blocks.filter(function (b) { return b.type === 'pre' || hasText(b); }), title: title };
  }

  function runsOdt(runs) {
    return runs.map(function (r) {
      var t = String(r.text).split(/(\n|\t| {2,})/).map(function (p) {
        if (p === '\n') return '<text:line-break/>';
        if (p === '\t') return '<text:tab/>';
        if (/^ {2,}$/.test(p)) return ' <text:s text:c="' + (p.length - 1) + '"/>';
        return xmlText(p);
      }).join('');
      var style = r.code ? 'T_code' : r.b && r.i ? 'T_bi' : r.b ? 'T_b' : r.i ? 'T_i' : '';
      if (style) t = '<text:span text:style-name="' + style + '">' + t + '</text:span>';
      if (r.href && !/^\s*javascript:/i.test(r.href)) t = '<text:a xlink:type="simple" xlink:href="' + esc(r.href) + '">' + t + '</text:a>';
      return t;
    }).join('');
  }
  var ODF_NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';
  function writeOdt(d) {
    var body = '', list = null;
    d.blocks.forEach(function (b) {
      var want = b.type === 'li' ? (b.ordered ? 'L_num' : 'L_bul') : null;
      if (list && list !== want) { body += '</text:list>'; list = null; }
      if (want && !list) { body += '<text:list text:style-name="' + want + '">'; list = want; }
      if (b.type === 'li') body += '<text:list-item><text:p text:style-name="P_list">' + runsOdt(b.runs) + '</text:p></text:list-item>';
      else if (/^h\d$/.test(b.type)) body += '<text:h text:style-name="Heading_20_' + b.type[1] + '" text:outline-level="' + b.type[1] + '">' + runsOdt(b.runs) + '</text:h>';
      else if (b.type === 'pre') _.runsText(b.runs).split('\n').forEach(function (ln) { body += '<text:p text:style-name="P_code">' + runsOdt([{ text: ln }]) + '</text:p>'; });
      else if (b.type === 'quote') body += '<text:p text:style-name="P_quote">' + runsOdt(b.runs) + '</text:p>';
      else body += '<text:p text:style-name="Standard">' + runsOdt(b.runs) + '</text:p>';
    });
    if (list) body += '</text:list>';
    var auto = '<office:automatic-styles>' +
      '<style:style style:name="T_b" style:family="text"><style:text-properties fo:font-weight="bold" style:font-weight-asian="bold" style:font-weight-complex="bold"/></style:style>' +
      '<style:style style:name="T_i" style:family="text"><style:text-properties fo:font-style="italic" style:font-style-asian="italic" style:font-style-complex="italic"/></style:style>' +
      '<style:style style:name="T_bi" style:family="text"><style:text-properties fo:font-weight="bold" fo:font-style="italic"/></style:style>' +
      '<style:style style:name="T_code" style:family="text"><style:text-properties style:font-name="Courier New" fo:font-family="\'Courier New\'" style:font-pitch="fixed"/></style:style>' +
      '<style:style style:name="P_code" style:family="paragraph" style:parent-style-name="Preformatted_20_Text"><style:paragraph-properties fo:background-color="#f2f2f2"/><style:text-properties style:font-name="Courier New" fo:font-family="\'Courier New\'" style:font-pitch="fixed" fo:font-size="9.5pt"/></style:style>' +
      '<style:style style:name="P_quote" style:family="paragraph" style:parent-style-name="Quotations"><style:paragraph-properties fo:margin-left="0.5in"/><style:text-properties fo:font-style="italic" fo:color="#404040"/></style:style>' +
      '<style:style style:name="P_list" style:family="paragraph" style:parent-style-name="Standard"/>' +
      '<text:list-style style:name="L_bul"><text:list-level-style-bullet text:level="1" text:bullet-char="•"><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="0.5in" fo:text-indent="-0.25in" fo:margin-left="0.5in"/></style:list-level-properties></text:list-level-style-bullet></text:list-style>' +
      '<text:list-style style:name="L_num"><text:list-level-style-number text:level="1" style:num-suffix="." style:num-format="1"><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="0.5in" fo:text-indent="-0.25in" fo:margin-left="0.5in"/></style:list-level-properties></text:list-level-style-number></text:list-style>' +
      '</office:automatic-styles>';
    function hs(n, size) { return '<style:style style:name="Heading_20_' + n + '" style:display-name="Heading ' + n + '" style:family="paragraph" style:parent-style-name="Heading" style:next-style-name="Standard" style:default-outline-level="' + n + '" style:class="text"><style:text-properties fo:font-size="' + size + 'pt" fo:font-weight="bold"/></style:style>'; }
    var styles = '<?xml version="1.0" encoding="UTF-8"?>\n<office:document-styles ' + ODF_NS + ' office:version="1.3"><office:font-face-decls><style:font-face style:name="Courier New" svg:font-family="\'Courier New\'" style:font-pitch="fixed"/></office:font-face-decls><office:styles>' +
      '<style:default-style style:family="paragraph"><style:paragraph-properties fo:margin-bottom="0.08in"/><style:text-properties fo:font-size="11pt" style:font-name="Liberation Sans" fo:font-family="Calibri, Arial, sans-serif" fo:language="en" fo:country="US"/></style:default-style>' +
      '<style:style style:name="Standard" style:family="paragraph" style:class="text"/>' +
      '<style:style style:name="Heading" style:family="paragraph" style:parent-style-name="Standard" style:next-style-name="Standard" style:class="text"><style:paragraph-properties fo:margin-top="0.17in" fo:margin-bottom="0.08in" fo:keep-with-next="always"/></style:style>' +
      hs(1, 18) + hs(2, 15) + hs(3, 13) +
      '<style:style style:name="Preformatted_20_Text" style:display-name="Preformatted Text" style:family="paragraph" style:parent-style-name="Standard" style:class="html"><style:paragraph-properties fo:margin-top="0in" fo:margin-bottom="0in"/></style:style>' +
      '<style:style style:name="Quotations" style:family="paragraph" style:parent-style-name="Standard" style:class="html"/>' +
      '</office:styles><office:automatic-styles><style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="8.2681in" fo:page-height="11.6929in" fo:margin-top="0.7874in" fo:margin-bottom="0.7874in" fo:margin-left="0.7874in" fo:margin-right="0.7874in"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"/></office:master-styles></office:document-styles>';
    var content = '<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content ' + ODF_NS + ' office:version="1.3"><office:font-face-decls><style:font-face style:name="Courier New" svg:font-family="\'Courier New\'" style:font-pitch="fixed"/></office:font-face-decls>' + auto + '<office:body><office:text>' + (body || '<text:p/>') + '</office:text></office:body></office:document-content>';
    var meta = '<?xml version="1.0" encoding="UTF-8"?>\n<office:document-meta ' + ODF_NS + ' office:version="1.3"><office:meta><meta:generator>SocialTush File Converter</meta:generator><dc:title>' + xmlText(d.title || '') + '</dc:title><meta:creation-date>' + new Date().toISOString().replace(/\.\d+Z$/, '') + '</meta:creation-date></office:meta></office:document-meta>';
    var manifest = '<?xml version="1.0" encoding="UTF-8"?>\n<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.text"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/></manifest:manifest>';
    return zip({ mimetype: 'application/vnd.oasis.opendocument.text', 'content.xml': content, 'styles.xml': styles, 'meta.xml': meta, 'META-INF/manifest.xml': manifest }, ['mimetype']);
  }

  // ================================================================ RTF
  var CP1252 = (function () { var m = {}; try { var dec = new TextDecoder('windows-1252'); for (var i = 128; i < 256; i++) m[i] = dec.decode(new Uint8Array([i])); } catch (e) { /* latin-1 fallback */ } return m; })();
  var SKIP_DEST = /^(fonttbl|colortbl|stylesheet|info|pict|object|header|headerl|headerr|headerf|footer|footerl|footerr|footerf|themedata|colorschememapping|datastore|latentstyles|listtable|listoverridetable|rsidtbl|generator|xmlnstbl|mmathPr|fldinst|filetbl|revtbl|pgdsctbl|bkmkstart|bkmkend|footnote|annotation|atnid|atnauthor|shp|shpinst|nonshppict|blipuid|wgrffmtfilter|panose|falt|fchars|lchars|docvar|xmlopen|listpicture|pnseclvl|template|userprops|passwordhash|ftnsep|ftnsepc|aftnsep|aftnsepc|keywords|operator|title|subject|author|comment|doccomm)$/;
  function readRtf(src) {
    if (!/^\{\\rtf/.test(src)) throw new Error('This file is not a valid RTF document.');
    var blocks = [], para = [], st = { b: false, i: false, skip: false, uc: 1, fs: 24, list: false, href: null, mono: false, f: 0 }, stack = [], i = 0, n = src.length;
    var paraFs = 0, listText = "", fonts = {}, fldHref = null;
    function emit(t) {
      if (st.skip || !t) return;
      if (st.list) { listText += t; return; }
      if (t.trim()) paraFs = Math.max(paraFs, st.fs);
      var mono = st.mono || /courier|consolas|mono/i.test(fonts[st.f] || '');
      para.push({ text: t, b: st.b, i: st.i, code: mono || undefined, href: st.href || undefined });
    }
    function endPara(force) {
      var runs = merge(para);
      var plain = _.runsText(runs);
      if (plain.trim() || force) {
        var lt = listText.trim(), type = 'p', extra = null;
        if (lt) { type = 'li'; extra = /^\d+[.)]?$/.test(lt) ? { ordered: true, num: parseInt(lt, 10) } : { ordered: false }; }
        else if (/^[•·▪\u2022]\s*\t/.test(plain)) { type = 'li'; extra = { ordered: false }; runs[0].text = runs[0].text.replace(/^[•·▪\u2022]\s*\t/, ''); }
        else if (paraFs >= 36 && runs.every(function (r) { return r.b || !r.text.trim(); })) type = 'h1';
        else if (paraFs >= 30 && runs.every(function (r) { return r.b || !r.text.trim(); })) type = 'h2';
        else if (paraFs >= 26 && runs.every(function (r) { return r.b || !r.text.trim(); })) type = 'h3';
        if (/^h/.test(type)) runs = runs.map(function (r) { return { text: r.text, i: r.i, href: r.href }; });
        else if (runs.length && runs.every(function (r) { return r.code; })) { type = 'pre'; runs = [{ text: plain }]; }
        if (plain.trim()) blocks.push(blk(type, runs, extra));
      }
      para = []; paraFs = 0; listText = '';
    }
    while (i < n) {
      var c = src[i];
      if (c === '{') {
        stack.push(Object.assign({}, st)); i++;
        // Destination groups: {\*\name ...} (optional, skipped unless known) and known ones like {\fonttbl ...}
        var dm = /^(\\\*)?\\([a-zA-Z]+)/.exec(src.slice(i, i + 40)), dn = dm ? dm[2] : '';
        if (dn === 'fonttbl' || dn === 'fldinst' || (dm && dm[1] && dn !== 'listtext' && dn !== 'pntext') || SKIP_DEST.test(dn)) {
          var end = findGroupEnd(src, i - 1), inner = src.slice(i, end);
          if (dn === 'fonttbl') parseFonts(inner, fonts);
          if (dn === 'fldinst') { var hm = /HYPERLINK\s+"([^"]+)"/.exec(inner.replace(/\\[a-z]+-?\d* ?|[{}]/g, '')); fldHref = hm ? hm[1] : null; }
          st = stack.pop(); i = end + 1; continue;
        }
        if (dn === 'listtext' || dn === 'pntext') st.list = true;
        else if (dn === 'fldrslt') st.href = fldHref;
        continue;
      }
      if (c === '}') { var was = st; st = stack.pop() || st; if (was.list && !st.list) { /* list label done */ } i++; continue; }
      if (c === '\\') {
        var nx = src[i + 1];
        if (nx === '\\' || nx === '{' || nx === '}') { emit(nx); i += 2; continue; }
        if (nx === '\'') { var hex = parseInt(src.substr(i + 2, 2), 16); emit(CP1252[hex] || String.fromCharCode(hex)); i += 4; continue; }
        if (nx === '~') { emit('\u00A0'); i += 2; continue; }
        if (nx === '-' || nx === '_') { if (nx === '_') emit('-'); i += 2; continue; }
        if (nx === '\n' || nx === '\r') { endPara(); i += 2; continue; }
        if (nx === '*') { i += 2; continue; }
        var cw = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(src.slice(i, i + 50));
        if (!cw) { i++; continue; }
        i += cw[0].length;
        var w = cw[1], p = cw[2] === undefined ? null : +cw[2];
        switch (w) {
          case 'par': case 'sect': endPara(); break;
          case 'page': endPara(); break;
          case 'line': emit('\n'); break;
          case 'tab': emit('\t'); break;
          case 'cell': emit('\t'); break;
          case 'row': endPara(); break;
          case 'b': st.b = p !== 0; break;
          case 'i': st.i = p !== 0; break;
          case 'plain': st.b = st.i = false; st.fs = 24; st.mono = false; st.f = 0; break;
          case 'fs': st.fs = p || 24; break;
          case 'f': st.f = p; break;
          case 'pard': break;
          case 'uc': st.uc = p == null ? 1 : p; break;
          case 'u':
            var code = p < 0 ? p + 65536 : p;
            emit(String.fromCharCode(code));
            // skip the fallback characters
            for (var k = 0; k < st.uc && i < n; k++) { if (src[i] === '\\' && src[i + 1] === '\'') i += 4; else if (src[i] === '{' || src[i] === '}') break; else i++; }
            break;
          case 'emdash': emit('\u2014'); break;
          case 'endash': emit('\u2013'); break;
          case 'lquote': emit('\u2018'); break;
          case 'rquote': emit('\u2019'); break;
          case 'ldblquote': emit('\u201C'); break;
          case 'rdblquote': emit('\u201D'); break;
          case 'bullet': emit('\u2022'); break;
          case 'emspace': case 'enspace': case 'qmspace': emit(' '); break;
          default: break;
        }
        continue;
      }
      if (c === '\r' || c === '\n') { i++; continue; }
      // plain text run
      var j = i;
      while (j < n && src[j] !== '\\' && src[j] !== '{' && src[j] !== '}' && src[j] !== '\r' && src[j] !== '\n') j++;
      emit(src.slice(i, j)); i = j;
    }
    endPara();
    return { blocks: blocks, title: '' };
  }
  function findGroupEnd(s, start) {
    var depth = 0;
    for (var i = start; i < s.length; i++) {
      var c = s[i];
      if (c === '\\') { i++; continue; }
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) return i; }
    }
    return s.length - 1;
  }
  function parseFonts(s, fonts) {
    var re = /\\f(\d+)[^;{}]*?(?:\\[a-z]+\d* ?)*\s*([^\\;{}]+);/g, m;
    while ((m = re.exec(s))) fonts[+m[1]] = m[2].trim();
  }
  function rtfText(s) {
    var o = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i), ch = s[i];
      if (ch === '\\' || ch === '{' || ch === '}') o += '\\' + ch;
      else if (ch === '\n') o += '\\line ';
      else if (ch === '\t') o += '\\tab ';
      else if (c < 0x80) o += ch;
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) { o += '\\u' + (c - 65536) + '?\\u' + (s.charCodeAt(i + 1) - 65536) + '?'; i++; }
      else o += '\\u' + (c > 32767 ? c - 65536 : c) + '?';
    }
    return o;
  }
  function rtfRuns(runs) {
    return runs.map(function (r) {
      var t = '{' + (r.b ? '\\b' : '') + (r.i ? '\\i' : '') + (r.code ? '\\f1' : '') + (r.b || r.i || r.code ? ' ' : '') + rtfText(r.text) + '}';
      if (r.href && !/^\s*javascript:/i.test(r.href)) t = '{\\field{\\*\\fldinst HYPERLINK "' + r.href.replace(/["\\{}]/g, '') + '"}{\\fldrslt {\\ul\\cf1 ' + rtfText(r.text) + '}}}';
      return t;
    }).join('');
  }
  function writeRtf(d) {
    var o = '{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1{\\fonttbl{\\f0\\fswiss\\fcharset0 Calibri;}{\\f1\\fmodern\\fcharset0 Courier New;}}{\\colortbl;\\red5\\green99\\blue193;}\n{\\*\\generator SocialTush File Converter;}\\paperw11906\\paperh16838\\margl1440\\margr1440\\margt1440\\margb1440\n';
    d.blocks.forEach(function (b) {
      if (/^h\d$/.test(b.type)) { var fs = { h1: 36, h2: 30, h3: 26 }[b.type]; o += '\\pard\\sb240\\sa120\\keepn\\outlinelevel' + (+b.type[1] - 1) + '\\b\\fs' + fs + ' ' + rtfRuns(b.runs.map(function (r) { return { text: r.text, i: r.i, href: r.href }; })) + '\\b0\\fs22\\par\n'; }
      else if (b.type === 'li') o += '\\pard\\fi-360\\li720\\sa60\\fs22{\\listtext ' + (b.ordered ? (b.num || 1) + '.' : '\\u8226?') + '\\tab}' + rtfRuns(b.runs) + '\\par\n';
      else if (b.type === 'pre') o += '\\pard\\sa0\\f1\\fs19 ' + rtfText(_.runsText(b.runs)).replace(/\\line /g, '\\par\n') + '\\f0\\fs22\\par\n';
      else if (b.type === 'quote') o += '\\pard\\li720\\sa120\\i\\fs22 ' + rtfRuns(b.runs) + '\\i0\\par\n';
      else o += '\\pard\\sa160\\fs22 ' + rtfRuns(b.runs) + '\\par\n';
    });
    return utf8(o + '}');
  }

  // ================================================================ EPUB
  function resolve(base, href) {
    var parts = (base.replace(/[^\/]*$/, '') + href.split('#')[0]).split('/'), o = [];
    parts.forEach(function (p) { if (p === '..') o.pop(); else if (p && p !== '.') o.push(p); });
    return o.join('/');
  }
  function readEpub(bytes) {
    var z = unzip(bytes), dec = function (p) { var f = z[p] || z[decodeURIComponent(p)]; return f ? text(f) : null; };
    var cont = dec('META-INF/container.xml');
    if (!cont) throw new Error('This EPUB is damaged: META-INF/container.xml is missing.');
    var opfPath = attr(byLocal(_.parseXml(cont), 'rootfile')[0], 'full-path');
    var opfText = opfPath && dec(opfPath);
    if (!opfText) throw new Error('This EPUB is damaged: its package file is missing.');
    if (z['META-INF/encryption.xml'] && /EncryptedData/.test(text(z['META-INF/encryption.xml'])) && /<enc:CipherReference|CipherReference/.test(text(z['META-INF/encryption.xml'])) && !/obfuscation|fonts?\//i.test(text(z['META-INF/encryption.xml']))) throw new Error('This e-book is protected with DRM, so it cannot be converted.');
    var opf = _.parseXml(opfText), items = {};
    byLocal(opf, 'item').forEach(function (it) { items[attr(it, 'id')] = { href: resolve(opfPath, attr(it, 'href')), type: attr(it, 'media-type') }; });
    var titleEl = byLocal(opf, 'title')[0], title = titleEl ? titleEl.textContent.trim() : '';
    var blocks = [];
    byLocal(opf, 'itemref').forEach(function (ir) {
      var it = items[attr(ir, 'idref')];
      if (!it || !/html|xml/.test(it.type || '')) return;
      var h = dec(it.href);
      if (h) blocks = blocks.concat(_.htmlToBlocks(h).blocks);
    });
    return { blocks: blocks, title: title };
  }
  function xhtmlBody(blocks) {
    var h = '', list = null;
    blocks.forEach(function (b) {
      var want = b.type === 'li' ? (b.ordered ? 'ol' : 'ul') : null;
      if (list !== want) { if (list) h += '</' + list + '>\n'; if (want) h += '<' + want + '>\n'; list = want; }
      var r = _.htmlRuns(b.runs).replace(/<br>/g, '<br/>');
      if (b.type === 'li') h += '<li>' + r + '</li>\n';
      else if (b.type === 'pre') h += '<pre><code>' + esc(_.runsText(b.runs)) + '</code></pre>\n';
      else if (b.type === 'quote') h += '<blockquote><p>' + r + '</p></blockquote>\n';
      else h += '<' + b.type + '>' + r + '</' + b.type + '>\n';
    });
    if (list) h += '</' + list + '>\n';
    return h.replace(/&emsp;/g, '&#8195;');
  }
  function uuid() {
    var b = crypto.getRandomValues(new Uint8Array(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128;
    var h = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  function writeEpub(d, name) {
    var title = d.title || baseName(name), id = 'urn:uuid:' + uuid();
    // Split into chapters at each top-level heading.
    var chapters = [], cur = null, top = d.blocks.some(function (b) { return b.type === 'h1'; }) ? 'h1' : 'h2';
    d.blocks.forEach(function (b) {
      if (!cur || (b.type === top && cur.blocks.length)) { cur = { title: '', blocks: [] }; chapters.push(cur); }
      if (b.type === top && !cur.title) cur.title = _.runsText(b.runs).trim();
      cur.blocks.push(b);
    });
    if (!chapters.length) chapters.push({ title: title, blocks: [] });
    chapters.forEach(function (c, i) { if (!c.title) c.title = chapters.length === 1 ? title : 'Part ' + (i + 1); });
    var files = { mimetype: 'application/epub+zip' };
    files['META-INF/container.xml'] = '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';
    var css = 'body{font-family:serif;line-height:1.5;margin:0 5%}h1,h2,h3{font-family:sans-serif;line-height:1.25}pre{white-space:pre-wrap;font-size:.85em;background:#f4f4f4;padding:.5em}blockquote{margin:1em 2em;font-style:italic}';
    files['OEBPS/style.css'] = css;
    var manifest = '', spine = '', nav = '', ncx = '';
    chapters.forEach(function (c, i) {
      var fn = 'chapter' + (i + 1) + '.xhtml';
      files['OEBPS/' + fn] = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">\n<head><meta charset="utf-8"/><title>' + xmlText(c.title) + '</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n<body>\n' + xhtmlBody(c.blocks) + '</body>\n</html>\n';
      manifest += '<item id="c' + (i + 1) + '" href="' + fn + '" media-type="application/xhtml+xml"/>';
      spine += '<itemref idref="c' + (i + 1) + '"/>';
      nav += '<li><a href="' + fn + '">' + xmlText(c.title) + '</a></li>';
      ncx += '<navPoint id="n' + (i + 1) + '" playOrder="' + (i + 1) + '"><navLabel><text>' + xmlText(c.title) + '</text></navLabel><content src="' + fn + '"/></navPoint>';
    });
    files['OEBPS/nav.xhtml'] = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en"><head><meta charset="utf-8"/><title>Contents</title></head><body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol>' + nav + '</ol></nav></body></html>';
    files['OEBPS/toc.ncx'] = '<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="' + id + '"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>' + xmlText(title) + '</text></docTitle><navMap>' + ncx + '</navMap></ncx>';
    files['OEBPS/content.opf'] = '<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="en"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">' + id + '</dc:identifier><dc:title>' + xmlText(title) + '</dc:title><dc:language>en</dc:language><dc:creator>SocialTush File Converter</dc:creator><meta property="dcterms:modified">' + new Date().toISOString().replace(/\.\d+Z$/, 'Z') + '</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/>' + manifest + '</manifest><spine toc="ncx">' + spine + '</spine></package>';
    return zip(files, ['mimetype']);
  }

  // ================================================================ PPTX / ODP text
  function readPptx(bytes) {
    var z = unzip(bytes), get = function (p) { return z[p] ? text(z[p]) : null; };
    var pres = get('ppt/presentation.xml'), rels = get('ppt/_rels/presentation.xml.rels');
    if (!pres || !rels) throw new Error('This PowerPoint file is damaged.');
    var relMap = {};
    byLocal(_.parseXml(rels), 'Relationship').forEach(function (r) { relMap[attr(r, 'Id')] = attr(r, 'Target'); });
    var blocks = [];
    byLocal(_.parseXml(pres), 'sldId').forEach(function (s, i) {
      var target = relMap[s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || s.getAttribute('r:id')];
      if (!target) return;
      var path = resolve('ppt/presentation.xml', target), x = get(path);
      if (!x) return;
      blocks.push(blk('h2', [{ text: 'Slide ' + (i + 1) }]));
      var doc = _.parseXml(x);
      byLocal(doc, 'sp').forEach(function (sp) {
        var ph = byLocal(sp, 'ph')[0], isTitle = ph && /title|ctrTitle/i.test(attr(ph, 'type') || '');
        byLocal(sp, 'p').forEach(function (p) {
          if (local(p.parentNode) !== 'txBody') return;
          var runs = [];
          kids(p).forEach(function (r) {
            if (r.nodeType !== 1) return;
            if (local(r) === 'r' || local(r) === 'fld') {
              var rp = byLocal(r, 'rPr')[0], t = byLocal(r, 't')[0];
              runs.push({ text: t ? t.textContent : '', b: rp && attr(rp, 'b') === '1', i: rp && attr(rp, 'i') === '1' });
            } else if (local(r) === 'br') runs.push({ text: '\n' });
          });
          var pPr = byLocal(p, 'pPr')[0], bullet = pPr && (byLocal(pPr, 'buChar')[0] || byLocal(pPr, 'buAutoNum')[0]);
          var b = isTitle ? blk('h3', runs.map(function (r) { return { text: r.text }; })) : bullet || (pPr && +attr(pPr, 'lvl') > 0) ? blk('li', runs, { ordered: !!(bullet && local(bullet) === 'buAutoNum') }) : blk(ph ? 'li' : 'p', runs, { ordered: false });
          if (hasText(b)) blocks.push(b);
        });
      });
      // tables
      byLocal(doc, 'tr').forEach(function (tr) {
        var cells = byLocal(tr, 'tc').map(function (tc) { return byLocal(tc, 't').map(function (t) { return t.textContent; }).join(' '); });
        if (cells.join('').trim()) blocks.push(blk('p', [{ text: cells.join('\t') }]));
      });
    });
    return { blocks: blocks, title: '' };
  }

  // ================================================================ PPTX writer (one picture per slide)
  var EMU = 914400;
  function pptxXml(slideCount, cx, cy, images) {
    var P = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
    var R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
    var hdr = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    var f = {};
    var ct = '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>' +
      '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>';
    var sldIds = '', presRels = '<Relationship Id="rId1" Type="' + R + 'slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="' + R + 'theme" Target="theme/theme1.xml"/>';
    for (var i = 1; i <= slideCount; i++) {
      ct += '<Override PartName="/ppt/slides/slide' + i + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>';
      sldIds += '<p:sldId id="' + (255 + i) + '" r:id="rId' + (i + 2) + '"/>';
      presRels += '<Relationship Id="rId' + (i + 2) + '" Type="' + R + 'slide" Target="slides/slide' + i + '.xml"/>';
      var im = images[i - 1], k = Math.min(cx / im.w, cy / im.h), w = Math.round(im.w * k), h = Math.round(im.h * k);
      f['ppt/slides/slide' + i + '.xml'] = hdr + '<p:sld ' + P + '><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
        '<p:pic><p:nvPicPr><p:cNvPr id="2" name="Picture ' + i + '" descr="' + xmlText(im.title || 'Page ' + i) + '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="' + Math.round((cx - w) / 2) + '" y="' + Math.round((cy - h) / 2) + '"/><a:ext cx="' + w + '" cy="' + h + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>' +
        '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';
      f['ppt/slides/_rels/slide' + i + '.xml.rels'] = hdr + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + R + 'slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="' + R + 'image" Target="../media/image' + i + '.' + im.ext + '"/></Relationships>';
    }
    f['[Content_Types].xml'] = hdr + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' + ct + '</Types>';
    f['_rels/.rels'] = hdr + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + R + 'officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="' + R + 'extended-properties" Target="docProps/app.xml"/></Relationships>';
    f['docProps/core.xml'] = hdr + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>SocialTush File Converter</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">' + new Date().toISOString().replace(/\.\d+Z$/, 'Z') + '</dcterms:created></cp:coreProperties>';
    f['docProps/app.xml'] = hdr + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>SocialTush File Converter</Application><Slides>' + slideCount + '</Slides></Properties>';
    f['ppt/presentation.xml'] = hdr + '<p:presentation ' + P + ' saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>' + sldIds + '</p:sldIdLst><p:sldSz cx="' + cx + '" cy="' + cy + '"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr></p:defaultTextStyle></p:presentation>';
    f['ppt/_rels/presentation.xml.rels'] = hdr + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + presRels + '</Relationships>';
    var emptyTree = '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree>';
    f['ppt/slideMasters/slideMaster1.xml'] = hdr + '<p:sldMaster ' + P + '><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>' + emptyTree + '</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="4400"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="2800"/></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>';
    f['ppt/slideMasters/_rels/slideMaster1.xml.rels'] = hdr + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + R + 'slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="' + R + 'theme" Target="../theme/theme1.xml"/></Relationships>';
    f['ppt/slideLayouts/slideLayout1.xml'] = hdr + '<p:sldLayout ' + P + ' type="blank" preserve="1"><p:cSld name="Blank">' + emptyTree + '</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';
    f['ppt/slideLayouts/_rels/slideLayout1.xml.rels'] = hdr + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + R + 'slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>';
    var fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>', ln = '<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>', eff = '<a:effectStyle><a:effectLst/></a:effectStyle>';
    function clr(n, v) { return '<a:' + n + '><a:srgbClr val="' + v + '"/></a:' + n + '>'; }
    f['ppt/theme/theme1.xml'] = hdr + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>' +
      clr('dk2', '44546A') + clr('lt2', 'E7E6E6') + clr('accent1', '4472C4') + clr('accent2', 'ED7D31') + clr('accent3', 'A5A5A5') + clr('accent4', 'FFC000') + clr('accent5', '5B9BD5') + clr('accent6', '70AD47') + clr('hlink', '0563C1') + clr('folHlink', '954F72') +
      '</a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
      '<a:fmtScheme name="Office"><a:fillStyleLst>' + fill + fill + fill + '</a:fillStyleLst><a:lnStyleLst>' + ln + ln + ln + '</a:lnStyleLst><a:effectStyleLst>' + eff + eff + eff + '</a:effectStyleLst><a:bgFillStyleLst>' + fill + fill + fill + '</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>';
    return f;
  }
  /** images: [{img, w, h}] (canvas or image). One slide per image, slide shaped like the first image. */
  function imagesToPptx(images, name, opts) {
    var first = images[0], cx = 12192000, cy = Math.round(cx * first.h / first.w);
    if (cy > 51206400) { cy = 51206400; cx = Math.round(cy * first.w / first.h); }
    if (cy < 914400) cy = 914400;
    var media = [];
    return images.reduce(function (p, im, i) {
      return p.then(function () {
        var c = _.canvasOf(im), useJpg = !im.png && im.w * im.h > 1500000;
        return _.toBlob(c, useJpg ? 'image/jpeg' : 'image/png', useJpg ? 0.9 : undefined).then(function (b) { return b.arrayBuffer(); }).then(function (a) {
          media.push({ data: new Uint8Array(a), ext: useJpg ? 'jpeg' : 'png', w: im.w, h: im.h, title: im.title });
        });
      });
    }, Promise.resolve()).then(function () {
      var f = pptxXml(media.length, cx, cy, media), o = {};
      Object.keys(f).forEach(function (k) { o[k] = utf8(f[k]); });
      media.forEach(function (m, i) { o['ppt/media/image' + (i + 1) + '.' + m.ext] = [m.data, { level: 0 }]; });
      return [out(name, 'pptx', fflate.zipSync(o, { level: 6 }), media.length + ' slide' + (media.length === 1 ? '' : 's') + '. Each slide holds a picture, so the text is not editable.')];
    });
  }

  // ================================================================ PDF (PDF.js)
  var pdfjsP = null;
  function pdfjs() {
    if (!pdfjsP) pdfjsP = import(FC.BASE + 'assets/vendor/pdfjs/pdf.min.mjs').then(function (m) {
      m.GlobalWorkerOptions.workerSrc = FC.BASE + 'assets/vendor/pdfjs/pdf.worker.min.mjs';
      return m;
    }, function (e) { pdfjsP = null; throw new Error('The PDF reader could not be downloaded. Check your connection and try again.'); });
    return pdfjsP;
  }
  function openPdf(file, opts) {
    return Promise.all([pdfjs(), _.readBytes(file)]).then(function (r) {
      var lib = r[0];
      return lib.getDocument({ data: r[1], password: opts.password || undefined, isEvalSupported: false, standardFontDataUrl: FC.BASE + 'assets/vendor/pdfjs/standard_fonts/', cMapUrl: FC.BASE + 'assets/vendor/pdfjs/cmaps/', cMapPacked: true, disableFontFace: false }).promise.catch(function (e) {
        if (e && e.name === 'PasswordException') { var err = new Error(opts.password ? 'The password is not correct.' : 'This PDF is protected with a password. Enter the password and convert again.'); err.needPassword = true; throw err; }
        throw new Error('This PDF could not be opened. It may be damaged.');
      });
    });
  }
  function pdfToBlocks(pdf) {
    var lines = [];
    var pages = [];
    for (var p = 1; p <= pdf.numPages; p++) pages.push(p);
    return pages.reduce(function (pr, pn) {
      return pr.then(function () { return pdf.getPage(pn); }).then(function (page) {
        return page.getTextContent().then(function (tc) {
          var cur = null;
          tc.items.forEach(function (it) {
            if (!('str' in it)) return;
            var size = Math.round(Math.hypot(it.transform[2], it.transform[3]) * 10) / 10 || it.height || 10;
            var y = it.transform[5], x = it.transform[4];
            var font = (tc.styles[it.fontName] || {}).fontFamily || '';
            var bold = /bold|black|heavy/i.test(it.fontName + ' ' + font);
            if (cur && Math.abs(cur.y - y) < size * 0.5 && it.str !== '') {
              var gap = x - cur.xEnd;
              if (gap > size * 0.15 && !/\s$/.test(cur.text) && !/^\s/.test(it.str)) cur.text += ' ';
              cur.text += it.str; cur.xEnd = x + it.width; cur.size = Math.max(cur.size, size); cur.boldChars += bold ? it.str.length : 0; cur.chars += it.str.length;
            } else if (it.str !== '' || !cur) {
              if (cur) lines.push(cur);
              cur = { text: it.str, y: y, x: x, xEnd: x + it.width, size: size, page: pn, boldChars: bold ? it.str.length : 0, chars: it.str.length };
            }
            if (it.hasEOL && cur) { lines.push(cur); cur = null; }
          });
          if (cur) lines.push(cur);
          page.cleanup();
        });
      });
    }, Promise.resolve()).then(function () {
      lines = lines.filter(function (l) { return l.text.trim(); });
      if (!lines.length) { var e = new Error('This PDF has no text layer (it is probably a scanned image), so there is no text to convert. Convert it to JPG or PNG instead.'); throw e; }
      var sizes = {};
      lines.forEach(function (l) { var k = Math.round(l.size); sizes[k] = (sizes[k] || 0) + l.text.length; });
      var body = +Object.keys(sizes).sort(function (a, b) { return sizes[b] - sizes[a]; })[0];
      var blocks = [], para = null;
      lines.forEach(function (l, i) {
        var t = l.text.replace(/\s+/g, ' ').trim(), prev = lines[i - 1];
        var r = l.size / body, bold = l.boldChars > l.chars * 0.6;
        var type = r >= 1.6 ? 'h1' : r >= 1.3 ? 'h2' : (r >= 1.12 || (bold && t.length < 90 && !/[.:,;]$/.test(t))) && t.length < 120 ? 'h3' : 'p';
        var bm = /^([•●▪◦‣\-–*·])\s+(.*)$/.exec(t), nm = /^(\d{1,3})[.)]\s+(.*)$/.exec(t);
        if (type === 'p' && (bm || nm)) {
          para = blk('li', [{ text: (bm || nm)[2] }], nm ? { ordered: true, num: +nm[1] } : { ordered: false });
          blocks.push(para); return;
        }
        if (type !== 'p') { para = null; blocks.push(blk(type, [{ text: t }])); return; }
        var sameFlow = para && prev && prev.page === l.page && Math.abs(prev.y - l.y) < l.size * 1.9 && Math.abs(prev.size - l.size) < 0.6;
        if (sameFlow) {
          var lr = para.runs[para.runs.length - 1];
          if (/-$/.test(lr.text) && /^[a-z]/.test(t)) lr.text = lr.text.slice(0, -1) + t; else lr.text += ' ' + t;
        } else { para = blk('p', [{ text: t, b: bold || undefined }]); blocks.push(para); }
      });
      return blocks;
    });
  }
  function pdfPagesToImages(pdf, fmt, opts, onPage) {
    var outs = [], max = Math.min(pdf.numPages, 300), scale = (+opts.dpi || 150) / 72;
    var list = []; for (var i = 1; i <= max; i++) list.push(i);
    return list.reduce(function (pr, pn) {
      return pr.then(function () { return pdf.getPage(pn); }).then(function (page) {
        var vp = page.getViewport({ scale: scale }), k = Math.min(1, 5000 / Math.max(vp.width, vp.height));
        if (k < 1) vp = page.getViewport({ scale: scale * k });
        var c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
        var ctx = c.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
        return page.render({ canvasContext: ctx, viewport: vp }).promise.then(function () { page.cleanup(); return onPage(c, pn); });
      });
    }, Promise.resolve()).then(function () { return { truncated: pdf.numPages > max }; });
  }

  // ================================================================ dispatch
  function readAny(file, info, opts) {
    var e = info.ext;
    if (e === 'odt' || e === 'odp') return _.readBytes(file).then(function (b) { return readOdf(b, e); });
    if (e === 'rtf') return _.readText(file).then(readRtf);
    if (e === 'epub') return _.readBytes(file).then(readEpub);
    if (e === 'pptx') return _.readBytes(file).then(readPptx);
    if (e === 'pdf') return openPdf(file, opts).then(function (pdf) { return pdfToBlocks(pdf).then(function (b) { var n = pdf.numPages; pdf.destroy(); return { blocks: b, title: '', note: n + ' page' + (n === 1 ? '' : 's') + ' read. Layout, images and columns are not kept: the text, headings and lists are.' }; }); });
    return _.readDoc(file, e);
  }
  function writeDoc(d, target, name) {
    if (!d.blocks.length) throw new Error('No text was found in this file.');
    if (target === 'odt') return [out(name, 'odt', writeOdt(d))];
    if (target === 'rtf') return [out(name, 'rtf', writeRtf(d))];
    if (target === 'epub') return [out(name, 'epub', writeEpub(d, name))];
    return _.writeDoc(d, target, name);
  }
  function convert(file, info, target, opts) {
    var name = file.name;
    if (info.cat === 'image' && target === 'pptx') {
      return _.decodeImage(file, info.ext).then(function (im) {
        var pages = (im.pages || [im]).map(function (p) { return _.prepareImage(p, opts); });
        return imagesToPptx(pages, name, opts).then(function (r) { if (im.url) URL.revokeObjectURL(im.url); return r; });
      });
    }
    if (info.ext === 'pdf' && (target === 'png' || target === 'jpg' || target === 'pptx')) {
      return openPdf(file, opts).then(function (pdf) {
        var outs = [], imgs = [], n = pdf.numPages, base = baseName(name);
        return pdfPagesToImages(pdf, target, opts, function (c, pn) {
          if (opts.onProgress) opts.onProgress(pn / Math.min(n, 300));
          if (target === 'pptx') { imgs.push({ img: c, w: c.width, h: c.height, title: 'Page ' + pn }); return; }
          return _.toBlob(c, target === 'png' ? 'image/png' : 'image/jpeg', target === 'jpg' ? (opts.quality || 90) / 100 : undefined).then(function (b) {
            outs.push({ name: base + (n > 1 ? '-page-' + pn : '') + '.' + target, blob: b, note: n > 1 ? 'Page ' + pn + ' of ' + n : '' });
          });
        }).then(function (r) {
          pdf.destroy();
          if (target === 'pptx') return imagesToPptx(imgs, name, opts);
          if (r.truncated) outs[0].note = 'Only the first 300 pages were converted.';
          return outs;
        });
      });
    }
    return readAny(file, info, opts).then(function (d) {
      if (!d.title) d.title = baseName(name);
      return Promise.resolve(writeDoc(d, target, name)).then(function (o) { if (d.note && o[0]) o[0].note = (d.note + ' ' + (o[0].note || '')).trim(); return o; });
    });
  }

  FC.engines.docs = { convert: convert, writeDoc: writeDoc, imagesToPptx: imagesToPptx, readOdf: readOdf, readRtf: readRtf, readEpub: readEpub, readPptx: readPptx, writeOdt: writeOdt, writeRtf: writeRtf, writeEpub: writeEpub, pdfjs: pdfjs, openPdf: openPdf, pdfToBlocks: pdfToBlocks };
})(typeof self !== 'undefined' ? self : this);
