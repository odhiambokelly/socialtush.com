/* SocialTush File Converter: developer formats, contacts and fonts. Loaded only when needed.
 *  - YAML (js-yaml), JSON <-> XML (structure kept), format/minify JSON, XML, HTML, CSS (CSSO), JavaScript (Terser), SQL
 *  - vCard (VCF) and iCalendar (ICS) to CSV/JSON, CSV to vCard
 *  - fonts: TTF/OTF <-> WOFF (written here), WOFF2 (Google woff2 in WebAssembly), EOT (written here) */
(function (root) {
  'use strict';
  var FC = root.FC, _ = FC._;

  function outSpecial(name, target, text, note) {
    var s = FC.SPECIAL[target];
    return { name: FC.baseName(name) + s[2] + '.' + s[1], blob: new Blob([text], { type: s[3] }), note: note || '' };
  }

  // ================================================================ JSON <-> XML (tree)
  function xmlName(n) {
    var s = String(n).replace(/[^A-Za-z0-9_.\-]/g, '_');
    if (!/^[A-Za-z_]/.test(s) || /^xml/i.test(s)) s = '_' + s;
    return s;
  }
  function valueToXml(v, tag, ind) {
    var pad = new Array(ind + 1).join('  ');
    if (Array.isArray(v)) return v.map(function (x) { return valueToXml(x, tag, ind); }).join('');
    if (v && typeof v === 'object') {
      var attrs = '', kids = '', text = null;
      Object.keys(v).forEach(function (k) {
        if (k[0] === '@' && (v[k] === null || typeof v[k] !== 'object')) attrs += ' ' + xmlName(k.slice(1)) + '="' + _.xmlText(v[k] == null ? '' : v[k]) + '"';
        else if (k === '#text') text = v[k];
        else kids += valueToXml(v[k], xmlName(k), ind + 1);
      });
      if (!kids) return pad + '<' + tag + attrs + (text == null ? '/>' : '>' + _.xmlText(text) + '</' + tag + '>') + '\n';
      return pad + '<' + tag + attrs + '>\n' + (text != null ? pad + '  ' + _.xmlText(text) + '\n' : '') + kids + pad + '</' + tag + '>\n';
    }
    if (v === null || v === undefined) return pad + '<' + tag + '/>\n';
    return pad + '<' + tag + '>' + _.xmlText(v) + '</' + tag + '>\n';
  }
  function toXml(v, rootName) {
    var body;
    if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 && !/^[@#]/.test(Object.keys(v)[0]) && !Array.isArray(v[Object.keys(v)[0]])) body = valueToXml(v[Object.keys(v)[0]], xmlName(Object.keys(v)[0]), 0);
    else if (Array.isArray(v)) body = '<' + (rootName || 'root') + '>\n' + valueToXml(v, 'item', 1) + '</' + (rootName || 'root') + '>\n';
    else body = valueToXml(v, rootName || 'root', 0);
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + body;
  }
  function scalar(s) {
    if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(s)) return +s;
    if (s === 'true') return true; if (s === 'false') return false;
    return s;
  }
  function xmlToValue(el) {
    var o = {}, hasKids = false, text = '';
    for (var i = 0; i < el.attributes.length; i++) o['@' + el.attributes[i].name] = el.attributes[i].value;
    Array.prototype.forEach.call(el.childNodes, function (c) {
      if (c.nodeType === 1) {
        hasKids = true;
        var v = xmlToValue(c), k = c.nodeName;
        if (k in o) { if (!Array.isArray(o[k]) || !o[k]._multi) { o[k] = [o[k]]; Object.defineProperty(o[k], '_multi', { value: true }); } o[k].push(v); }
        else o[k] = v;
      } else if (c.nodeType === 3 || c.nodeType === 4) text += c.nodeValue;
    });
    text = text.trim();
    if (!hasKids && !el.attributes.length) return text === '' ? null : scalar(text);
    if (text) o['#text'] = scalar(text);
    return o;
  }
  function parseXmlValue(t) { var d = _.parseXml(t), r = d.documentElement, o = {}; o[r.nodeName] = xmlToValue(r); return o; }

  // ================================================================ XML pretty / minify
  function xmlPretty(t, minify) {
    var d = _.parseXml(t), out = '';
    var decl = /^\s*<\?xml[^>]*\?>/.exec(t);
    out = decl ? decl[0].trim() + (minify ? '' : '\n') : '';
    function attrs(el) { var s = ''; for (var i = 0; i < el.attributes.length; i++) s += ' ' + el.attributes[i].name + '="' + _.esc(el.attributes[i].value) + '"'; return s; }
    function walk(n, ind) {
      var pad = minify ? '' : new Array(ind + 1).join('  '), nl = minify ? '' : '\n';
      if (n.nodeType === 7) return pad + '<?' + n.target + ' ' + n.data + '?>' + nl;
      if (n.nodeType === 8) return minify ? '' : pad + '<!--' + n.data + '-->' + nl;
      if (n.nodeType === 4) return pad + '<![CDATA[' + n.data + ']]>' + nl;
      if (n.nodeType === 3) { var v = n.nodeValue; return v.trim() ? pad + _.esc(v.trim()).replace(/&quot;/g, '"') + nl : ''; }
      if (n.nodeType !== 1) return '';
      var kids = Array.prototype.slice.call(n.childNodes).filter(function (c) { return !(c.nodeType === 3 && !c.nodeValue.trim()) && !(minify && c.nodeType === 8); });
      var open = '<' + n.nodeName + attrs(n);
      if (!kids.length) return pad + open + '/>' + nl;
      if (kids.length === 1 && kids[0].nodeType === 3) return pad + open + '>' + _.esc(kids[0].nodeValue.trim()).replace(/&quot;/g, '"') + '</' + n.nodeName + '>' + nl;
      return pad + open + '>' + nl + kids.map(function (c) { return walk(c, ind + 1); }).join('') + pad + '</' + n.nodeName + '>' + nl;
    }
    Array.prototype.forEach.call(d.childNodes, function (c) { out += walk(c, 0); });
    return out;
  }
  // Conservative HTML minifier: removes comments and whitespace between tags, keeps <pre>, <textarea>, <script>, <style> content.
  function htmlMin(h) {
    var keep = [];
    h = h.replace(/<(pre|textarea|script|style)\b[\s\S]*?<\/\1>/gi, function (m) { keep.push(m); return '\u0000' + (keep.length - 1) + '\u0000'; });
    h = h.replace(/<!--(?!\[if)[\s\S]*?-->/g, '').replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
    return h.replace(/\u0000(\d+)\u0000/g, function (m, i) { return keep[+i]; });
  }

  // ================================================================ vCard / iCalendar
  function unfold(t) { return t.replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, ''); }
  function qpDecode(s) {
    var bytes = [], i = 0;
    s = s.replace(/=\n/g, '');
    while (i < s.length) { if (s[i] === '=' && /^[0-9A-F]{2}$/i.test(s.substr(i + 1, 2))) { bytes.push(parseInt(s.substr(i + 1, 2), 16)); i += 3; } else { bytes.push(s.charCodeAt(i) & 255); i++; } }
    return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
  }
  function contentLines(t) {
    // vCard 2.1 quoted-printable values may continue with a trailing "="
    t = t.replace(/\r\n|\r/g, '\n').replace(/=\n/g, '=\u0001');
    return unfold(t).split('\n').map(function (l) { return l.replace(/=\u0001/g, '=\n'); }).filter(function (l) { return l.trim(); }).map(function (l) {
      var m = /^([^:;]+)((?:;[^:]*)?):(.*)$/.exec(l);
      if (!m) return null;
      var params = {};
      (m[2] || '').split(';').slice(1).forEach(function (p) { var kv = p.split('='); var k = kv[0].toUpperCase(), v = kv.length > 1 ? kv.slice(1).join('=') : kv[0]; params[kv.length > 1 ? k : 'TYPE'] = (params[kv.length > 1 ? k : 'TYPE'] ? params[kv.length > 1 ? k : 'TYPE'] + ',' : '') + v.replace(/^"|"$/g, ''); });
      var val = m[3];
      if (/QUOTED-PRINTABLE/i.test(params.ENCODING || '')) val = qpDecode(val);
      return { name: m[1].replace(/^item\d+\./i, '').toUpperCase(), params: params, value: val };
    }).filter(Boolean);
  }
  function unesc(v) { return String(v).replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1'); }
  function splitUnesc(v, sep) { var out = [], cur = ''; for (var i = 0; i < v.length; i++) { if (v[i] === '\\' && i + 1 < v.length) { cur += v[i] + v[i + 1]; i++; } else if (v[i] === sep) { out.push(unesc(cur)); cur = ''; } else cur += v[i]; } out.push(unesc(cur)); return out; }
  function parseVcf(t) {
    var cards = [], cur = null;
    contentLines(t).forEach(function (l) {
      if (l.name === 'BEGIN' && /VCARD/i.test(l.value)) { cur = { phones: [], emails: [], addresses: [], urls: [] }; return; }
      if (l.name === 'END' && /VCARD/i.test(l.value)) { if (cur) cards.push(cur); cur = null; return; }
      if (!cur) return;
      var type = (l.params.TYPE || '').toLowerCase().replace(/pref,?|,?pref|voice,?|internet,?/g, '').replace(/^,|,$/g, '');
      switch (l.name) {
        case 'FN': cur.fullName = unesc(l.value); break;
        case 'N': var n = splitUnesc(l.value, ';'); cur.lastName = n[0] || ''; cur.firstName = n[1] || ''; cur.middleName = n[2] || ''; cur.prefix = n[3] || ''; cur.suffix = n[4] || ''; break;
        case 'TEL': cur.phones.push({ type: type, value: unesc(l.value).replace(/^tel:/i, '') }); break;
        case 'EMAIL': cur.emails.push({ type: type, value: unesc(l.value) }); break;
        case 'ORG': cur.organization = splitUnesc(l.value, ';').filter(Boolean).join(', '); break;
        case 'TITLE': cur.title = unesc(l.value); break;
        case 'ADR': var a = splitUnesc(l.value, ';'); cur.addresses.push({ type: type, value: [a[2], a[1], a[3], a[4], a[5], a[6]].filter(function (x) { return x && x.trim(); }).join(', ') }); break;
        case 'BDAY': cur.birthday = l.value; break;
        case 'URL': cur.urls.push(unesc(l.value)); break;
        case 'NOTE': cur.note = unesc(l.value); break;
        case 'NICKNAME': cur.nickname = unesc(l.value); break;
      }
    });
    if (!cards.length) throw new Error('No contacts (BEGIN:VCARD) were found in this file.');
    cards.forEach(function (c) { if (!c.fullName) c.fullName = [c.prefix, c.firstName, c.middleName, c.lastName, c.suffix].filter(Boolean).join(' '); });
    return cards;
  }
  function vcfTable(cards) {
    var np = Math.max(1, Math.max.apply(null, cards.map(function (c) { return c.phones.length; }))), ne = Math.max(1, Math.max.apply(null, cards.map(function (c) { return c.emails.length; })));
    var cols = ['Full name', 'First name', 'Last name', 'Organization', 'Title'];
    for (var i = 1; i <= np; i++) cols.push('Phone ' + i, 'Phone ' + i + ' type');
    for (var j = 1; j <= ne; j++) cols.push('Email ' + j, 'Email ' + j + ' type');
    cols.push('Address', 'Birthday', 'Website', 'Note');
    var rows = cards.map(function (c) {
      var r = [c.fullName || '', c.firstName || '', c.lastName || '', c.organization || '', c.title || ''];
      for (var i = 0; i < np; i++) r.push(c.phones[i] ? c.phones[i].value : '', c.phones[i] ? c.phones[i].type : '');
      for (var j = 0; j < ne; j++) r.push(c.emails[j] ? c.emails[j].value : '', c.emails[j] ? c.emails[j].type : '');
      r.push(c.addresses.map(function (a) { return a.value; }).join(' | '), c.birthday || '', c.urls.join(' '), c.note || '');
      return r;
    });
    return { cols: cols, rows: rows };
  }
  function icsDate(v, params) {
    var m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(v || '');
    if (!m) return { text: v || '', allDay: false };
    if (!m[4]) return { text: m[1] + '-' + m[2] + '-' + m[3], allDay: true };
    return { text: m[1] + '-' + m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5] + ':' + m[6] + (m[7] ? ' UTC' : params && params.TZID ? ' (' + params.TZID + ')' : ''), allDay: false };
  }
  function parseIcs(t) {
    var evs = [], cur = null, depth = 0;
    contentLines(t).forEach(function (l) {
      if (l.name === 'BEGIN') { if (/VEVENT|VTODO/i.test(l.value)) { cur = { kind: l.value.toUpperCase() === 'VTODO' ? 'Task' : 'Event' }; depth = 0; } else if (cur) depth++; return; }
      if (l.name === 'END') { if (/VEVENT|VTODO/i.test(l.value) && cur) { evs.push(cur); cur = null; } else if (cur) depth--; return; }
      if (!cur || depth > 0) return;
      switch (l.name) {
        case 'SUMMARY': cur.summary = unesc(l.value); break;
        case 'DTSTART': var s = icsDate(l.value, l.params); cur.start = s.text; cur.allDay = s.allDay; break;
        case 'DTEND': case 'DUE': cur.end = icsDate(l.value, l.params).text; break;
        case 'LOCATION': cur.location = unesc(l.value); break;
        case 'DESCRIPTION': cur.description = unesc(l.value); break;
        case 'ORGANIZER': cur.organizer = l.value.replace(/^mailto:/i, ''); break;
        case 'STATUS': cur.status = l.value; break;
        case 'RRULE': cur.repeats = l.value; break;
        case 'UID': cur.uid = l.value; break;
        case 'URL': cur.url = l.value; break;
        case 'ATTENDEE': (cur.attendees = cur.attendees || []).push((l.params.CN ? l.params.CN + ' ' : '') + '<' + l.value.replace(/^mailto:/i, '') + '>'); break;
      }
    });
    if (!evs.length) throw new Error('No events (BEGIN:VEVENT) were found in this calendar.');
    return evs;
  }
  function icsTable(evs) {
    return { cols: ['Type', 'Title', 'Start', 'End', 'All day', 'Location', 'Description', 'Organizer', 'Attendees', 'Repeats', 'Status', 'URL', 'UID'], rows: evs.map(function (e) {
      return [e.kind, e.summary || '', e.start || '', e.end || '', e.allDay ? 'Yes' : 'No', e.location || '', e.description || '', e.organizer || '', (e.attendees || []).join('; '), e.repeats || '', e.status || '', e.url || '', e.uid || ''];
    }) };
  }
  function vEsc(s) { return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1'); }
  function fold(line) { var o = '', b = 0, cur = ''; for (var ch of line) { var n = new TextEncoder().encode(ch).length; if (b + n > 75) { o += cur + '\r\n '; cur = ''; b = 1; } cur += ch; b += n; } return o + cur; }
  /** CSV/table to vCard 3.0. Columns are matched by name (Name, First name, Phone, Email, Company...). */
  function tableToVcf(t) {
    var idx = function (re) { for (var i = 0; i < t.cols.length; i++) if (re.test(t.cols[i])) return i; return -1; };
    var all = function (re) { var r = []; t.cols.forEach(function (c, i) { if (re.test(c) && !/type/i.test(c)) r.push(i); }); return r; };
    var cFull = idx(/^(full ?name|name|display ?name|contact)$/i), cFirst = idx(/^(first|given)[ _]?name$|^first$/i), cLast = idx(/^(last|family|sur)[ _]?name$|^last$|^surname$/i);
    var cPhones = all(/phone|mobile|tel|cell/i), cEmails = all(/e-?mail/i), cOrg = idx(/^(organi[sz]ation|company|org|employer)$/i), cTitle = idx(/^(job ?)?title$|^position$/i);
    var cAddr = idx(/address/i), cNote = idx(/^notes?$/i), cBday = idx(/birth/i), cUrl = idx(/^(web ?site|url|homepage)$/i);
    if (cFull < 0 && cFirst < 0 && cLast < 0 && !cPhones.length && !cEmails.length) throw new Error('No contact columns were found. Name your columns, for example "Name", "Phone" and "Email".');
    var n = 0;
    var text = t.rows.map(function (r) {
      var g = function (i) { return i >= 0 && r[i] != null ? String(r[i]).trim() : ''; };
      var first = g(cFirst), last = g(cLast), full = g(cFull) || [first, last].filter(Boolean).join(' ');
      if (!full && !cPhones.some(function (i) { return g(i); }) && !cEmails.some(function (i) { return g(i); })) return '';
      if (!first && !last && full) { var parts = full.split(/\s+/); last = parts.length > 1 ? parts.pop() : ''; first = parts.join(' '); }
      n++;
      var l = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + vEsc(full || g(cPhones[0]) || g(cEmails[0])), 'N:' + vEsc(last) + ';' + vEsc(first) + ';;;'];
      cPhones.forEach(function (i) { if (g(i)) l.push('TEL;TYPE=' + (/home/i.test(t.cols[i]) ? 'HOME' : /work|office/i.test(t.cols[i]) ? 'WORK' : 'CELL') + ':' + vEsc(g(i))); });
      cEmails.forEach(function (i) { if (g(i)) l.push('EMAIL;TYPE=INTERNET:' + vEsc(g(i))); });
      if (g(cOrg)) l.push('ORG:' + vEsc(g(cOrg)));
      if (g(cTitle)) l.push('TITLE:' + vEsc(g(cTitle)));
      if (g(cAddr)) l.push('ADR:;;' + vEsc(g(cAddr)) + ';;;;');
      if (g(cBday)) l.push('BDAY:' + vEsc(g(cBday)));
      if (g(cUrl)) l.push('URL:' + vEsc(g(cUrl)));
      if (g(cNote)) l.push('NOTE:' + vEsc(g(cNote)));
      l.push('END:VCARD');
      return l.map(fold).join('\r\n') + '\r\n';
    }).join('');
    if (!n) throw new Error('No contacts were found in the rows.');
    return { text: text, count: n };
  }

  // ================================================================ fonts
  function u32(v, o) { return v.getUint32(o); }
  function readSfntTables(b) {
    var v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = v.getUint16(4), t = [];
    if (12 + n * 16 > b.length) throw new Error('This font file is damaged.');
    for (var i = 0; i < n; i++) {
      var o = 12 + i * 16, tag = String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]), off = u32(v, o + 8), len = u32(v, o + 12);
      if (off + len > b.length) throw new Error('This font file is damaged (table ' + tag + ' is cut off).');
      t.push({ tag: tag, checksum: u32(v, o + 4), data: b.subarray(off, off + len) });
    }
    return { flavor: u32(v, 0), tables: t };
  }
  function checksum(d) {
    var sum = 0, n = Math.ceil(d.length / 4) * 4;
    for (var i = 0; i < n; i += 4) sum = (sum + (((d[i] || 0) << 24) | ((d[i + 1] || 0) << 16) | ((d[i + 2] || 0) << 8) | (d[i + 3] || 0)) >>> 0) >>> 0;
    return sum;
  }
  function buildSfnt(flavor, tables) {
    tables = tables.slice().sort(function (a, b) { return a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0; });
    var n = tables.length, size = 12 + 16 * n;
    tables.forEach(function (t) { size += Math.ceil(t.data.length / 4) * 4; });
    var b = new Uint8Array(size), v = new DataView(b.buffer), es = Math.floor(Math.log2(n)), sr = Math.pow(2, es) * 16;
    v.setUint32(0, flavor); v.setUint16(4, n); v.setUint16(6, sr); v.setUint16(8, es); v.setUint16(10, n * 16 - sr);
    var off = 12 + 16 * n, headOff = -1;
    tables.forEach(function (t, i) {
      var d = t.data;
      if (t.tag === 'head') { d = d.slice(); d[8] = d[9] = d[10] = d[11] = 0; headOff = off; }
      var o = 12 + 16 * i;
      for (var k = 0; k < 4; k++) b[o + k] = t.tag.charCodeAt(k);
      v.setUint32(o + 4, checksum(d)); v.setUint32(o + 8, off); v.setUint32(o + 12, t.data.length);
      b.set(d, off); off += Math.ceil(d.length / 4) * 4;
    });
    if (headOff >= 0) v.setUint32(headOff + 8, (0xB1B0AFBA - checksum(b)) >>> 0);
    return b;
  }
  function sfntToWoff(b) {
    var f = readSfntTables(b), n = f.tables.length;
    var entries = f.tables.map(function (t) {
      var z = root.fflate.zlibSync(t.data, { level: 9 });
      return { tag: t.tag, checksum: checksum(t.tag === 'head' ? (function () { var d = t.data.slice(); d[8] = d[9] = d[10] = d[11] = 0; return d; })() : t.data), orig: t.data, comp: z.length < t.data.length ? z : t.data };
    }).sort(function (a, b) { return a.tag < b.tag ? -1 : 1; });
    var size = 44 + 20 * n;
    entries.forEach(function (e) { size += Math.ceil(e.comp.length / 4) * 4; });
    var out = new Uint8Array(size), v = new DataView(out.buffer), off = 44 + 20 * n;
    var sfntSize = 12 + 16 * n + entries.reduce(function (a, e) { return a + Math.ceil(e.orig.length / 4) * 4; }, 0);
    v.setUint32(0, 0x774F4646); v.setUint32(4, f.flavor); v.setUint32(8, size); v.setUint16(12, n); v.setUint32(16, sfntSize);
    var head = entries.filter(function (e) { return e.tag === 'head'; })[0];
    if (head) { v.setUint16(20, new DataView(head.orig.buffer, head.orig.byteOffset).getUint16(4)); v.setUint16(22, new DataView(head.orig.buffer, head.orig.byteOffset).getUint16(6)); }
    entries.forEach(function (e, i) {
      var o = 44 + 20 * i;
      for (var k = 0; k < 4; k++) out[o + k] = e.tag.charCodeAt(k);
      v.setUint32(o + 4, off); v.setUint32(o + 8, e.comp.length); v.setUint32(o + 12, e.orig.length); v.setUint32(o + 16, e.checksum);
      out.set(e.comp, off); off += Math.ceil(e.comp.length / 4) * 4;
    });
    return out;
  }
  function woffToSfnt(b) {
    var v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (v.getUint32(0) !== 0x774F4646) throw new Error('This is not a WOFF font.');
    var flavor = v.getUint32(4), n = v.getUint16(12), tables = [];
    for (var i = 0; i < n; i++) {
      var o = 44 + 20 * i, tag = String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]), off = v.getUint32(o + 4), cl = v.getUint32(o + 8), ol = v.getUint32(o + 12);
      if (off + cl > b.length) throw new Error('This WOFF font is damaged.');
      var d = b.subarray(off, off + cl);
      if (cl < ol) { try { d = root.fflate.unzlibSync(d); } catch (e) { throw new Error('This WOFF font is damaged.'); } }
      if (d.length !== ol) throw new Error('This WOFF font is damaged.');
      tables.push({ tag: tag, data: d });
    }
    return buildSfnt(flavor, tables);
  }
  function nameStrings(f) {
    var t = f.tables.filter(function (x) { return x.tag === 'name'; })[0], r = {};
    if (!t) return r;
    var d = t.data, v = new DataView(d.buffer, d.byteOffset, d.byteLength), count = v.getUint16(2), so = v.getUint16(4);
    for (var i = 0; i < count; i++) {
      var o = 6 + i * 12, pid = v.getUint16(o), eid = v.getUint16(o + 2), id = v.getUint16(o + 6), len = v.getUint16(o + 8), off = v.getUint16(o + 10), s = '';
      var raw = d.subarray(so + off, so + off + len);
      if (pid === 3 || pid === 0) { for (var k = 0; k + 1 < raw.length; k += 2) s += String.fromCharCode(raw[k] << 8 | raw[k + 1]); if (!r[id] || pid === 3 && eid === 1) r[id] = s; }
      else if (pid === 1 && !r[id]) { for (var j = 0; j < raw.length; j++) s += String.fromCharCode(raw[j]); r[id] = s; }
    }
    return r;
  }
  function sfntToEot(b) {
    var f = readSfntTables(b), get = function (tag) { var t = f.tables.filter(function (x) { return x.tag === tag; })[0]; return t && new DataView(t.data.buffer, t.data.byteOffset, t.data.byteLength); };
    var os2 = get('OS/2'), head = get('head');
    if (!os2 || !head) throw new Error('This font is missing the OS/2 or head table, so it cannot be converted to EOT.');
    var names = nameStrings(f);
    function str16le(s) { var o = new Uint8Array(s.length * 2); for (var i = 0; i < s.length; i++) { o[i * 2] = s.charCodeAt(i) & 255; o[i * 2 + 1] = s.charCodeAt(i) >> 8; } return o; }
    var parts = [names[1] || '', names[2] || '', names[5] || '', names[4] || ''].map(str16le);
    var size = 82 + parts.reduce(function (a, p) { return a + 4 + p.length; }, 0) + 4 + b.length;
    var o = new Uint8Array(size), v = new DataView(o.buffer);
    v.setUint32(0, size, true); v.setUint32(4, b.length, true); v.setUint32(8, 0x00020001, true); v.setUint32(12, 0, true);
    for (var i = 0; i < 10; i++) o[16 + i] = os2.getUint8(32 + i);                 // PANOSE
    o[26] = 1;                                                                      // charset DEFAULT
    o[27] = os2.getUint16(62) & 1;                                                  // italic (fsSelection bit 0)
    v.setUint32(28, os2.getUint16(4), true);                                        // weight
    v.setUint16(32, os2.getUint16(8), true);                                        // fsType
    v.setUint16(34, 0x504C, true);                                                  // magic
    for (var u = 0; u < 4; u++) v.setUint32(36 + u * 4, os2.getUint32(42 + u * 4), true);
    if (os2.byteLength >= 86) { v.setUint32(52, os2.getUint32(78), true); v.setUint32(56, os2.getUint32(82), true); }
    v.setUint32(60, head.getUint32(8), true);                                       // checkSumAdjustment
    var p = 82;
    parts.forEach(function (s, idx) { v.setUint16(p, 0, true); p += 2; v.setUint16(p, s.length, true); p += 2; o.set(s, p); p += s.length; });
    v.setUint16(p, 0, true); v.setUint16(p + 2, 0, true); p += 4;                   // padding + root string size (empty)
    o.set(b, p);
    return o.subarray(0, p + b.length);
  }
  function eotToSfnt(b) {
    var v = new DataView(b.buffer, b.byteOffset, b.byteLength), dataSize = v.getUint32(4, true), flags = v.getUint32(12, true);
    if (v.getUint16(34, true) !== 0x504C) throw new Error('This is not a valid EOT font.');
    if (flags & 4) throw new Error('This EOT font uses MicroType compression, which is not supported.');
    var data = b.subarray(b.length - dataSize).slice();
    if (flags & 0x10000000) for (var i = 0; i < data.length; i++) data[i] ^= 0x50;
    var fl = new DataView(data.buffer).getUint32(0);
    if (fl !== 0x00010000 && fl !== 0x4F54544F && fl !== 0x74727565) throw new Error('The font inside this EOT file could not be read.');
    return data;
  }
  var woff2P = null;
  function woff2() {
    if (!woff2P) {
      var load = function (file) {
        return fetch(FC.BASE + 'assets/vendor/woff2/' + file + '?v=1').then(function (r) { if (!r.ok) throw new Error('download failed'); return r.text(); }).then(function (src) {
          return new Promise(function (resolve, reject) {
            var M = { onRuntimeInitialized: function () { resolve(M); }, onAbort: reject, print: function () {}, printErr: function () {} };
            // The binding defines a "Module" variable; give each its own scope.
            (new Function('Module', 'var window=self;' + src + '\n;return Module;'))(M);
          });
        });
      };
      woff2P = Promise.all([load('compress_binding.js'), load('decompress_binding.js')]).then(function (m) { return { compress: m[0].compress, decompress: m[1].decompress }; }, function (e) { woff2P = null; throw new Error('The WOFF2 engine could not be loaded. Check your connection and try again.'); });
    }
    return woff2P;
  }
  function fontToSfnt(bytes, ext) {
    if (ext === 'ttf' || ext === 'otf') return Promise.resolve(bytes);
    if (ext === 'woff') return Promise.resolve(woffToSfnt(bytes));
    if (ext === 'eot') return Promise.resolve(eotToSfnt(bytes));
    if (ext === 'woff2') return woff2().then(function (w) { var r = w.decompress(bytes); if (!r || !r.length) throw new Error('This WOFF2 font is damaged.'); return new Uint8Array(r); });
    return Promise.reject(new Error('Unknown font type.'));
  }
  function convertFont(file, info, target) {
    return _.readBytes(file).then(function (b) { return fontToSfnt(b, info.ext); }).then(function (sfnt) {
      readSfntTables(sfnt); // validates
      var flavor = new DataView(sfnt.buffer, sfnt.byteOffset).getUint32(0) === 0x4F54544F ? 'otf' : 'ttf';
      var mk = function (data, ext, note) { return [{ name: FC.baseName(file.name) + '.' + ext, blob: new Blob([data], { type: FC.FORMATS[ext].mime }), note: note || '' }]; };
      if (target === 'ttf' || target === 'otf') {
        if (target !== flavor) throw new Error('This font has ' + (flavor === 'otf' ? 'PostScript (CFF)' : 'TrueType') + ' outlines, so it can only be saved as ' + flavor.toUpperCase() + '.');
        return mk(sfnt, target);
      }
      if (target === 'woff') return mk(sfntToWoff(sfnt), 'woff');
      if (target === 'eot') { if (flavor !== 'ttf') throw new Error('EOT fonts must have TrueType outlines.'); return mk(sfntToEot(sfnt), 'eot', 'For Internet Explorer 6-11. Modern browsers use WOFF2.'); }
      if (target === 'woff2') return woff2().then(function (w) { var r = w.compress(sfnt); if (!r || !r.length) throw new Error('This font could not be compressed to WOFF2.'); return mk(new Uint8Array(r), 'woff2'); });
      throw new Error('Cannot convert to ' + target + '.');
    });
  }

  // ================================================================ dispatch
  function fromValue(v, target, name) {
    if (target === 'json') return [_.out(name, 'json', _.utf8(JSON.stringify(v, null, 2) + '\n'))];
    if (target === 'yaml') return FC.lib('yaml').then(function (Y) { return [_.out(name, 'yaml', _.utf8(Y.dump(v, { lineWidth: 120, noRefs: true })))]; });
    if (target === 'xml') return [_.out(name, 'xml', _.utf8(toXml(v, 'root')))];
    var table = _.jsonToTable(JSON.stringify(v));
    return _.writeTables([{ name: FC.baseName(name), table: table }], target, name);
  }
  function writeTables(sheets, target, name) {
    if (target === 'vcf') { var r = tableToVcf(sheets[0].table); return [_.out(name, 'vcf', _.utf8(r.text), r.count + ' contact' + (r.count > 1 ? 's' : ''))]; }
    if (target === 'yaml') return FC.lib('yaml').then(function (Y) {
      var rows = sheets[0].table.rows.map(function (r) { var o = {}; sheets[0].table.cols.forEach(function (c, i) { o[c] = r[i]; }); return o; });
      return [_.out(name, 'yaml', _.utf8(Y.dump(rows, { lineWidth: 120 })))];
    });
    throw new Error('Cannot write ' + target + '.');
  }
  function convert(file, info, target, opts) {
    var e = info.ext, name = file.name;
    if (info.cat === 'font') return convertFont(file, info, target);
    return _.readText(file).then(function (t) {
      if (e === 'vcf' || e === 'ics') {
        if (e === 'vcf') { var cards = parseVcf(t); if (target === 'json') return [_.out(name, 'json', _.utf8(JSON.stringify(cards, null, 2) + '\n'), cards.length + ' contact' + (cards.length > 1 ? 's' : ''))]; return _.writeTables([{ name: 'Contacts', table: vcfTable(cards) }], target, name).map(function (o) { o.note = cards.length + ' contact' + (cards.length > 1 ? 's' : ''); return o; }); }
        var evs = parseIcs(t);
        if (target === 'json') return [_.out(name, 'json', _.utf8(JSON.stringify(evs, null, 2) + '\n'), evs.length + ' event' + (evs.length > 1 ? 's' : ''))];
        return _.writeTables([{ name: 'Events', table: icsTable(evs) }], target, name).map(function (o) { o.note = evs.length + ' event' + (evs.length > 1 ? 's' : ''); return o; });
      }
      if (target === 'vcf') return _.readTables(file, e).then(function (s) { return writeTables(s, 'vcf', name); });
      if (/-(pretty|min)$/.test(target)) {
        var min = /-min$/.test(target);
        if (e === 'json') { var jv; try { jv = JSON.parse(t); } catch (err) { throw new Error('This is not valid JSON: ' + err.message); } return [outSpecial(name, target, min ? JSON.stringify(jv) : JSON.stringify(jv, null, 2) + '\n')]; }
        if (e === 'xml') return [outSpecial(name, target, xmlPretty(t, min))];
        if (e === 'html') {
          if (min) return [outSpecial(name, target, htmlMin(t), 'Comments and extra spaces removed. Scripts and styles are left as they are.')];
          return FC.lib('beautify').then(function (B) { return [outSpecial(name, target, B.html(t, { indent_size: 2, wrap_line_length: 0, extra_liners: [] }))]; });
        }
        if (e === 'css') {
          if (min) return FC.lib('csso').then(function (C) { return [outSpecial(name, target, C.minify(t, { restructure: false }).css)]; });
          return FC.lib('beautify').then(function (B) { return [outSpecial(name, target, B.css(t, { indent_size: 2 }))]; });
        }
        if (e === 'js') {
          if (min) return FC.lib('terser').then(function (T) { return T.minify(t, { compress: true, mangle: true }); }).then(function (r) { if (!r || r.code == null) throw new Error('The JavaScript could not be minified.'); return [outSpecial(name, target, r.code)]; }, function (err) { throw new Error('This JavaScript has a syntax error' + (err && err.line ? ' on line ' + err.line : '') + ': ' + (err && err.message || '')); });
          return FC.lib('beautify').then(function (B) { return [outSpecial(name, target, B.js(t, { indent_size: 2 }))]; });
        }
        if (e === 'sql') return FC.lib('sql').then(function (S) { return [outSpecial(name, target, S.format(t, { language: 'sql', keywordCase: 'upper' }) + '\n')]; });
      }
      // structured data: JSON, YAML, XML
      var val;
      if (e === 'json') { try { val = JSON.parse(t); } catch (err) { throw new Error('This is not valid JSON: ' + err.message); } return fromValue(val, target, name); }
      if (e === 'xml') return fromValue(parseXmlValue(t), target, name);
      if (e === 'yaml') return FC.lib('yaml').then(function (Y) {
        try { val = Y.load(t, { json: true }); } catch (err) { throw new Error('This is not valid YAML: ' + (err.reason || err.message)); }
        if (val === undefined || val === null) throw new Error('This YAML file is empty.');
        return fromValue(JSON.parse(JSON.stringify(val, function (k, v) { return v instanceof Date ? v.toISOString() : v; })), target, name);
      });
      throw new Error('Cannot convert ' + FC.label(e) + ' to ' + FC.label(target) + '.');
    });
  }

  FC.engines.extra = { convert: convert, writeTables: writeTables, parseVcf: parseVcf, parseIcs: parseIcs, tableToVcf: tableToVcf, toXml: toXml, parseXmlValue: parseXmlValue, sfntToWoff: sfntToWoff, woffToSfnt: woffToSfnt, sfntToEot: sfntToEot, eotToSfnt: eotToSfnt, woff2: woff2, xmlPretty: xmlPretty, htmlMin: htmlMin };
})(typeof self !== 'undefined' ? self : this);
