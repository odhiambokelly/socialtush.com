/* SocialTush File Converter core. Everything runs in the browser; files are never uploaded.
 * Needs fflate (assets/vendor/fflate-0.8.2.js) for DOCX/XLSX/ZIP.
 *
 * Kinds and formats:
 *   image: jpg png webp gif bmp svg ico avif  ->  jpg png webp bmp ico pdf
 *   data:  csv tsv json xml xlsx             ->  csv tsv json xml xlsx html
 *   doc:   txt md html docx                  ->  txt md html docx pdf
 */
(function (root) {
  'use strict';

  var FORMATS = {
    jpg: { kind: 'image', label: 'JPG', mime: 'image/jpeg' },
    png: { kind: 'image', label: 'PNG', mime: 'image/png' },
    webp: { kind: 'image', label: 'WebP', mime: 'image/webp' },
    gif: { kind: 'image', label: 'GIF', mime: 'image/gif', inOnly: true },
    bmp: { kind: 'image', label: 'BMP', mime: 'image/bmp' },
    svg: { kind: 'image', label: 'SVG', mime: 'image/svg+xml', inOnly: true },
    ico: { kind: 'image', label: 'ICO (favicon)', mime: 'image/x-icon' },
    avif: { kind: 'image', label: 'AVIF', mime: 'image/avif', inOnly: true },
    csv: { kind: 'data', label: 'CSV', mime: 'text/csv' },
    tsv: { kind: 'data', label: 'TSV', mime: 'text/tab-separated-values' },
    json: { kind: 'data', label: 'JSON', mime: 'application/json' },
    xml: { kind: 'data', label: 'XML', mime: 'application/xml' },
    xlsx: { kind: 'data', label: 'Excel (XLSX)', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
    txt: { kind: 'doc', label: 'Text (TXT)', mime: 'text/plain' },
    md: { kind: 'doc', label: 'Markdown (MD)', mime: 'text/markdown' },
    html: { kind: 'doc', label: 'HTML', mime: 'text/html' },
    docx: { kind: 'doc', label: 'Word (DOCX)', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    pdf: { kind: 'out', label: 'PDF', mime: 'application/pdf' }
  };
  var ALIASES = { jpeg: 'jpg', jpe: 'jpg', jfif: 'jpg', markdown: 'md', htm: 'html', text: 'txt', tab: 'tsv' };
  var TARGETS = {
    image: ['jpg', 'png', 'webp', 'pdf', 'ico', 'bmp'],
    data: ['xlsx', 'csv', 'json', 'xml', 'tsv', 'html'],
    doc: ['pdf', 'docx', 'html', 'txt', 'md']
  };
  var UNSUPPORTED = {
    pdf: 'Converting from PDF is not supported yet. You can convert images and documents to PDF.',
    doc: 'Old .doc files are not supported. Open the file in Word and save it as .docx, then convert it here.',
    xls: 'Old .xls files are not supported. Open the file in Excel and save it as .xlsx, then convert it here.',
    heic: 'HEIC photos cannot be read by web browsers. On iPhone, set Camera > Formats to "Most Compatible" or share the photo as JPG.',
    heif: 'HEIF photos cannot be read by web browsers. Export the photo as JPG first.',
    tif: 'TIFF images cannot be read by most web browsers. Export the image as PNG or JPG first.',
    tiff: 'TIFF images cannot be read by most web browsers. Export the image as PNG or JPG first.',
    pptx: 'PowerPoint files are not supported yet.',
    odt: 'OpenDocument files are not supported yet. Save the file as .docx first.',
    rtf: 'RTF files are not supported yet. Save the file as .docx or .txt first.'
  };

  function extOf(name) {
    var m = /\.([a-z0-9]+)$/i.exec(name || '');
    var e = m ? m[1].toLowerCase() : '';
    return ALIASES[e] || e;
  }
  function baseName(name) { return (name || 'file').replace(/\.[a-z0-9]+$/i, '') || 'file'; }

  /** {ext, kind, targets} or {error} for a File. */
  function detect(file) {
    var ext = extOf(file.name);
    if (!FORMATS[ext] || FORMATS[ext].kind === 'out') {
      var t = (file.type || '').toLowerCase();
      var byMime = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/svg+xml': 'svg', 'image/avif': 'avif', 'text/csv': 'csv', 'application/json': 'json', 'text/plain': 'txt', 'text/markdown': 'md', 'text/html': 'html' }[t];
      if (byMime && !UNSUPPORTED[ext]) ext = byMime;
    }
    if (UNSUPPORTED[ext]) return { ext: ext, error: UNSUPPORTED[ext] };
    var f = FORMATS[ext];
    if (!f || f.kind === 'out') return { ext: ext, error: 'This file type' + (ext ? ' (.' + ext + ')' : '') + ' is not supported.' };
    return { ext: ext, kind: f.kind, targets: TARGETS[f.kind].filter(function (x) { return x !== ext; }) };
  }

  // ---------------------------------------------------------------- helpers
  var enc = new TextEncoder();
  function utf8(s) { return enc.encode(s); }
  function readText(file) {
    return file.arrayBuffer().then(function (b) {
      var s = new TextDecoder('utf-8').decode(b);
      if (s.indexOf('�') >= 0) {
        // Not valid UTF-8: most likely Windows-1252 (old Excel CSV exports).
        try { s = new TextDecoder('windows-1252').decode(b); } catch (e) { /* keep utf-8 */ }
      }
      return s.replace(/^﻿/, '');
    });
  }
  function readBytes(file) { return file.arrayBuffer().then(function (b) { return new Uint8Array(b); }); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function xmlText(s) { return esc(String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')); }
  function blob(data, ext) { return new Blob([data], { type: FORMATS[ext].mime }); }
  function out(name, ext, data, note) { return { name: baseName(name) + '.' + ext, blob: blob(data, ext), note: note || '' }; }
  function parseXml(text) {
    var d = new DOMParser().parseFromString(text, 'application/xml');
    if (d.getElementsByTagName('parsererror').length) throw new Error('The file is not valid XML.');
    return d;
  }
  function unzip(bytes) {
    try { return root.fflate.unzipSync(bytes); } catch (e) { throw new Error('The file is damaged or is not a real Office file.'); }
  }
  function zipText(files) {
    var o = {};
    Object.keys(files).forEach(function (k) { o[k] = utf8(files[k]); });
    return root.fflate.zipSync(o, { level: 6 });
  }

  // ---------------------------------------------------------------- images
  function loadImage(file, ext) {
    return new Promise(function (resolve, reject) {
      // Label the data with its real type: browsers only draw SVG when the type says so.
      var url = URL.createObjectURL(new Blob([file], { type: FORMATS[ext].mime })), img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight;
        if (ext === 'svg') {
          if (!w || !h) { w = 1024; h = 1024; }
          var k = Math.max(1, 1024 / Math.max(w, h)); // vectors: render at least 1024 px
          w = Math.round(w * k); h = Math.round(h * k);
        }
        if (!w || !h) { URL.revokeObjectURL(url); reject(new Error('The image could not be read.')); return; }
        resolve({ img: img, w: w, h: h, url: url });
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error(ext === 'avif' ? 'This browser cannot read AVIF images. Try Chrome, Edge or Firefox.' : 'The image could not be read. It may be damaged.')); };
      img.src = url;
    });
  }
  function canvasOf(im, w, h, bg) {
    var c = document.createElement('canvas');
    c.width = w || im.w; c.height = h || im.h;
    var x = c.getContext('2d');
    if (bg) { x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); }
    x.imageSmoothingQuality = 'high';
    x.drawImage(im.img, 0, 0, c.width, c.height);
    return c;
  }
  function toBlob(c, mime, q) {
    return new Promise(function (resolve, reject) {
      c.toBlob(function (b) {
        if (!b) reject(new Error('The browser could not create the image (it may be too large).'));
        else if (b.type !== mime) reject(new Error('This browser cannot save ' + mime.split('/')[1].toUpperCase() + ' images. Try Chrome, Edge or Firefox.'));
        else resolve(b);
      }, mime, q);
    });
  }
  function hasAlpha(c) {
    var d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    for (var i = 3; i < d.length; i += 4) if (d[i] < 255) return true;
    return false;
  }
  function encodeBMP(c) {
    var w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data;
    var row = (w * 3 + 3) & ~3, size = 54 + row * h, b = new Uint8Array(size), v = new DataView(b.buffer);
    b[0] = 66; b[1] = 77; v.setUint32(2, size, true); v.setUint32(10, 54, true);
    v.setUint32(14, 40, true); v.setInt32(18, w, true); v.setInt32(22, h, true);
    v.setUint16(26, 1, true); v.setUint16(28, 24, true); v.setUint32(34, row * h, true);
    v.setInt32(38, 2835, true); v.setInt32(42, 2835, true);
    for (var y = 0; y < h; y++) {
      var o = 54 + (h - 1 - y) * row;
      for (var x = 0; x < w; x++) {
        var i = (y * w + x) * 4;
        b[o++] = d[i + 2]; b[o++] = d[i + 1]; b[o++] = d[i];
      }
    }
    return b;
  }
  function encodeICO(im) {
    var sizes = [16, 32, 48, 64, 128, 256];
    return Promise.all(sizes.map(function (s) {
      var c = document.createElement('canvas');
      c.width = c.height = s;
      var x = c.getContext('2d'), k = s / Math.max(im.w, im.h), w = Math.max(1, Math.round(im.w * k)), h = Math.max(1, Math.round(im.h * k));
      x.imageSmoothingQuality = 'high';
      x.drawImage(im.img, (s - w) / 2, (s - h) / 2, w, h);
      return toBlob(c, 'image/png').then(function (b) { return b.arrayBuffer(); });
    })).then(function (pngs) {
      var total = 6 + 16 * pngs.length + pngs.reduce(function (a, p) { return a + p.byteLength; }, 0);
      var b = new Uint8Array(total), v = new DataView(b.buffer), off = 6 + 16 * pngs.length;
      v.setUint16(2, 1, true); v.setUint16(4, pngs.length, true);
      pngs.forEach(function (p, i) {
        var e = 6 + 16 * i, s = sizes[i] === 256 ? 0 : sizes[i];
        b[e] = s; b[e + 1] = s; v.setUint16(e + 4, 1, true); v.setUint16(e + 6, 32, true);
        v.setUint32(e + 8, p.byteLength, true); v.setUint32(e + 12, off, true);
        b.set(new Uint8Array(p), off); off += p.byteLength;
      });
      return b;
    });
  }

  // ---------------------------------------------------------------- PDF writer
  function PdfDoc() { this.objs = []; this.pages = []; }
  PdfDoc.prototype.add = function (parts) { this.objs.push(parts); return this.objs.length; };
  PdfDoc.prototype.stream = function (dict, data) {
    if (typeof data === 'string') data = latin1(data);
    return this.add(['<<' + dict + '/Length ' + data.length + '>>\nstream\n', data, '\nendstream']);
  };
  PdfDoc.prototype.build = function (resources) {
    var self = this, pagesId = this.objs.length + 1;
    this.objs.push(null);
    var kids = this.pages.map(function (p) {
      var cid = self.stream('', p.content);
      return self.add(['<</Type/Page/Parent ' + pagesId + ' 0 R/MediaBox[0 0 ' + num(p.w) + ' ' + num(p.h) + ']/Resources ' + (p.res || resources) + '/Contents ' + cid + ' 0 R>>']);
    });
    this.objs[pagesId - 1] = ['<</Type/Pages/Kids[' + kids.map(function (k) { return k + ' 0 R'; }).join(' ') + ']/Count ' + kids.length + '>>'];
    var catalog = this.add(['<</Type/Catalog/Pages ' + pagesId + ' 0 R>>']);
    var info = this.add(['<</Producer(SocialTush File Converter)/Creator(socialtush.com)>>']);
    var chunks = [latin1('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')], pos = chunks[0].length, offs = [];
    this.objs.forEach(function (parts, i) {
      offs.push(pos);
      var head = latin1((i + 1) + ' 0 obj\n');
      chunks.push(head); pos += head.length;
      parts.forEach(function (p) { var u = typeof p === 'string' ? latin1(p) : p; chunks.push(u); pos += u.length; });
      var tail = latin1('\nendobj\n'); chunks.push(tail); pos += tail.length;
    });
    var xref = 'xref\n0 ' + (this.objs.length + 1) + '\n0000000000 65535 f \n' +
      offs.map(function (o) { return ('000000000' + o).slice(-10) + ' 00000 n \n'; }).join('') +
      'trailer\n<</Size ' + (this.objs.length + 1) + '/Root ' + catalog + ' 0 R/Info ' + info + ' 0 R>>\nstartxref\n' + pos + '\n%%EOF\n';
    chunks.push(latin1(xref));
    return concat(chunks);
  };
  function num(n) { return (Math.round(n * 100) / 100).toString(); }
  function latin1(s) { var b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; }
  function concat(list) {
    var n = list.reduce(function (a, b) { return a + b.length; }, 0), o = new Uint8Array(n), p = 0;
    list.forEach(function (b) { o.set(b, p); p += b.length; });
    return o;
  }

  var PAGE = { a4: [595.28, 841.89], letter: [612, 792] };

  /** One PDF page per image. opts: {page:'a4'|'letter'|'fit', quality} */
  function imagesToPdf(images, opts) {
    var doc = new PdfDoc(), q = (opts.quality || 85) / 100;
    return images.reduce(function (p, im) {
      return p.then(function () {
        var c = canvasOf(im, 0, 0, '#ffffff');
        return toBlob(c, 'image/jpeg', q).then(function (b) { return b.arrayBuffer(); }).then(function (jpg) {
          var data = new Uint8Array(jpg);
          var id = doc.stream('/Type/XObject/Subtype/Image/Width ' + c.width + '/Height ' + c.height + '/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode', data);
          var pw, ph, dw, dh, x, y;
          if (opts.page === 'fit') {
            var k = Math.min(1, 1440 / Math.max(c.width, c.height)) * 0.75; // 96 dpi screen pixels -> points
            pw = dw = c.width * k; ph = dh = c.height * k; x = y = 0;
          } else {
            var sz = PAGE[opts.page] || PAGE.a4, land = c.width > c.height;
            pw = land ? sz[1] : sz[0]; ph = land ? sz[0] : sz[1];
            var m = 28, s = Math.min((pw - 2 * m) / c.width, (ph - 2 * m) / c.height, 1);
            dw = c.width * s; dh = c.height * s; x = (pw - dw) / 2; y = (ph - dh) / 2;
          }
          doc.pages.push({ w: pw, h: ph, content: 'q ' + num(dw) + ' 0 0 ' + num(dh) + ' ' + num(x) + ' ' + num(y) + ' cm /Im0 Do Q', res: '<</XObject<</Im0 ' + id + ' 0 R>>>>' });
        });
      });
    }, Promise.resolve()).then(function () { return doc.build(''); });
  }

  // WinAnsi encoding for the standard PDF fonts.
  var WIN = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };
  function winAnsi(s, bad) {
    var o = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0x20 && c < 0x7F) o += c === 0x28 || c === 0x29 || c === 0x5C ? '\\' + s[i] : s[i];
      else if (c >= 0xA0 && c <= 0xFF) o += String.fromCharCode(c);
      else if (WIN[c]) o += String.fromCharCode(WIN[c]);
      else if (c >= 0xD800 && c <= 0xDBFF) { o += '?'; i++; bad.n++; }
      else { o += '?'; bad.n++; }
    }
    return o;
  }

  var measureCtx;
  function measure(text, font) {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    measureCtx.font = font;
    return measureCtx.measureText(text).width;
  }

  /** Text PDF from document blocks (A4, Helvetica, selectable text). */
  function docToPdf(blocks) {
    var doc = new PdfDoc(), W = PAGE.a4[0], H = PAGE.a4[1], M = 56, bad = { n: 0 };
    var page = null, y = 0;
    function newPage() { page = { w: W, h: H, content: '' }; doc.pages.push(page); y = H - M; }
    newPage();
    var SIZE = { h1: 22, h2: 17, h3: 14, p: 11, li: 11, pre: 9.5, quote: 11 };
    blocks.forEach(function (b, bi) {
      var size = SIZE[b.type] || 11, lh = size * 1.38, mono = b.type === 'pre';
      var indent = b.type === 'li' ? 18 : b.type === 'quote' ? 16 : 0;
      var before = /^h/.test(b.type) ? size * 0.9 : b.type === 'li' && bi && blocks[bi - 1].type === 'li' ? 2 : 7;
      if (bi) y -= before;
      var maxW = W - 2 * M - indent;
      // Split runs into words keeping style; '\n' forces a new line.
      var words = [];
      (b.runs || []).forEach(function (r) {
        var bold = r.b || /^h/.test(b.type), ital = r.i || b.type === 'quote';
        String(r.text).replace(/\t/g, '    ').split(/(\n)/).forEach(function (part) {
          if (part === '\n') { words.push({ br: true }); return; }
          (mono ? part.split(/( )/) : part.split(/(\s+)/)).forEach(function (w) { if (w) words.push({ t: mono ? w : w.replace(/\s+/g, ' '), b: bold, i: ital }); });
        });
      });
      function fontKey(w) { return mono ? 'F5' : w.b && w.i ? 'F4' : w.b ? 'F2' : w.i ? 'F3' : 'F1'; }
      function cssFont(w) { return mono ? size + 'px "Courier New", Courier, monospace' : (w.i ? 'italic ' : '') + (w.b ? 'bold ' : '') + size + 'px Helvetica, Arial, sans-serif'; }
      function width(w) { return mono ? w.t.length * size * 0.6 : measure(w.t, cssFont(w)); }
      var lines = [[]], lw = 0;
      words.forEach(function (w) {
        if (w.br) { lines.push([]); lw = 0; return; }
        var ww = width(w);
        if (lw + ww > maxW && lines[lines.length - 1].length && w.t !== ' ') { lines.push([]); lw = 0; }
        if (!lines[lines.length - 1].length && w.t === ' ' && !mono) return;
        while (ww > maxW && w.t.length > 1) { // a very long word: break it
          var cut = Math.max(1, Math.floor(w.t.length * maxW / ww) - 1);
          var head = { t: w.t.slice(0, cut), b: w.b, i: w.i };
          lines[lines.length - 1].push(head); lines.push([]); lw = 0;
          w = { t: w.t.slice(cut), b: w.b, i: w.i }; ww = width(w);
        }
        lines[lines.length - 1].push(w); lw += ww;
      });
      lines.forEach(function (ln, li) {
        if (y - lh < M) newPage();
        y -= lh;
        var x = M + indent;
        if (li === 0 && b.type === 'li') {
          var bullet = b.ordered ? (b.num || 1) + '.' : '•';
          page.content += 'BT /F1 ' + size + ' Tf 1 0 0 1 ' + num(M + 2) + ' ' + num(y + lh - size * 1.1) + ' Tm (' + winAnsi(bullet, bad) + ') Tj ET\n';
        }
        // Merge words of the same style into one text run.
        var segs = [];
        ln.forEach(function (w) {
          var last = segs[segs.length - 1];
          if (last && last.k === fontKey(w)) last.t += w.t; else segs.push({ k: fontKey(w), t: w.t, w: w });
        });
        if (segs.length && !mono) segs[segs.length - 1].t = segs[segs.length - 1].t.replace(/ +$/, '');
        segs.forEach(function (s) {
          page.content += 'BT /' + s.k + ' ' + size + ' Tf 1 0 0 1 ' + num(x) + ' ' + num(y + lh - size * 1.1) + ' Tm (' + winAnsi(s.t, bad) + ') Tj ET\n';
          x += mono ? s.t.length * size * 0.6 : measure(s.t, cssFont(s.w));
        });
      });
    });
    var fonts = ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique', 'Courier'].map(function (f) {
      return doc.add(['<</Type/Font/Subtype/Type1/BaseFont/' + f + '/Encoding/WinAnsiEncoding>>']);
    });
    var res = '<</Font<<' + fonts.map(function (id, i) { return '/F' + (i + 1) + ' ' + id + ' 0 R'; }).join('') + '>>>>';
    var bytes = doc.build(res);
    return { bytes: bytes, note: bad.n ? bad.n + ' character' + (bad.n > 1 ? 's' : '') + ' (such as emoji or non-Latin letters) cannot be shown with the standard PDF font and appear as "?". Convert to DOCX or HTML to keep them.' : '' };
  }

  // ---------------------------------------------------------------- documents
  // A document is a list of blocks: {type:'h1'|'h2'|'h3'|'p'|'li'|'pre'|'quote', ordered, num, runs:[{text,b,i,code,href}]}
  function runsText(runs) { return runs.map(function (r) { return r.text; }).join(''); }

  function textToBlocks(text) {
    return text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/).filter(function (p) { return p.trim(); })
      .map(function (p) { return { type: 'p', runs: [{ text: p.replace(/^\n+|\n+$/g, '') }] }; });
  }

  function mdInline(s) {
    var runs = [], re = /(`+)([\s\S]+?)\1|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|\*([^*\s][^*]*?)\*|\b_([^_\s][^_]*?)_\b|!?\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, last = 0, m;
    function push(text, st) { if (text) runs.push(Object.assign({ text: text.replace(/\\([\\`*_{}\[\]()#+\-.!>])/g, '$1') }, st || {})); }
    while ((m = re.exec(s))) {
      push(s.slice(last, m.index));
      if (m[1]) runs.push({ text: m[2], code: true });
      else if (m[3] || m[4]) mdInline(m[3] || m[4]).forEach(function (r) { r.b = true; runs.push(r); });
      else if (m[5] || m[6]) mdInline(m[5] || m[6]).forEach(function (r) { r.i = true; runs.push(r); });
      else if (m[0][0] !== '!') push(m[7] || m[8], { href: m[8] });
      else if (m[7]) push(m[7]);
      last = re.lastIndex;
    }
    push(s.slice(last));
    return runs;
  }

  function mdToBlocks(text) {
    var lines = text.replace(/\r\n?/g, '\n').split('\n'), blocks = [], para = null, i = 0, m;
    function flush() { if (para) { blocks.push({ type: para.type, ordered: para.ordered, num: para.num, runs: mdInline(para.text.join('\n').replace(/ {2,}\n/g, '\n').replace(/([^\n])\n(?!\n)/g, '$1 ')) }); para = null; } }
    while (i < lines.length) {
      var l = lines[i];
      if ((m = /^\s*(```+|~~~+)/.exec(l))) {
        flush();
        var fence = m[1], code = [];
        i++;
        while (i < lines.length && lines[i].trim().indexOf(fence) !== 0) code.push(lines[i++]);
        blocks.push({ type: 'pre', runs: [{ text: code.join('\n') }] });
        i++; continue;
      }
      if (!l.trim()) { flush(); i++; continue; }
      if ((m = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l))) { flush(); blocks.push({ type: 'h' + Math.min(3, m[1].length), runs: mdInline(m[2]) }); i++; continue; }
      if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); i++; continue; }
      if ((m = /^\s*[-*+]\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(l))) { flush(); para = { type: 'li', text: [m[1]] }; i++; continue; }
      if ((m = /^\s*(\d+)[.)]\s+(.*)$/.exec(l))) { flush(); para = { type: 'li', ordered: true, num: +m[1], text: [m[2]] }; i++; continue; }
      if ((m = /^\s*>\s?(.*)$/.exec(l))) {
        if (!para || para.type !== 'quote') { flush(); para = { type: 'quote', text: [] }; }
        para.text.push(m[1]); i++; continue;
      }
      if (/^\s*\|.*\|\s*$/.test(l)) { // table row
        flush();
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(l)) blocks.push({ type: 'p', runs: mdInline(l.trim().replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); }).join('\t')) });
        i++; continue;
      }
      if (!para || para.type === 'quote') { flush(); para = { type: 'p', text: [] }; }
      para.text.push(l.replace(/^\s+/, ''));
      i++;
    }
    flush();
    return blocks;
  }

  function htmlToBlocks(html) {
    var d = new DOMParser().parseFromString(html, 'text/html'), blocks = [], cur = null;
    var BLOCK = /^(P|DIV|SECTION|ARTICLE|MAIN|HEADER|FOOTER|ASIDE|NAV|H[1-6]|LI|PRE|BLOCKQUOTE|TR|TABLE|UL|OL|DL|DT|DD|FIGURE|FIGCAPTION|ADDRESS|HR|FORM|FIELDSET)$/;
    function start(type, extra) { end(); cur = Object.assign({ type: type, runs: [] }, extra || {}); }
    function end() {
      if (cur) {
        var t = runsText(cur.runs);
        if (t.replace(/\s/g, '')) {
          if (cur.type !== 'pre') { // tidy whitespace like a browser does
            cur.runs.forEach(function (r) { if (!r.keep) r.text = r.text.replace(/[ \t\r\n]+/g, ' '); });
            cur.runs[0].text = cur.runs[0].text.replace(/^ +/, '');
            var lr = cur.runs[cur.runs.length - 1]; lr.text = lr.text.replace(/ +$/, '');
            cur.runs = cur.runs.filter(function (r) { return r.text; });
          }
          blocks.push(cur);
        }
      }
      cur = null;
    }
    function walk(n, st, ctx) {
      if (n.nodeType === 3) {
        if (!cur) { if (!n.nodeValue.trim()) return; start('p'); }
        cur.runs.push(Object.assign({ text: n.nodeValue }, st));
        return;
      }
      if (n.nodeType !== 1) return;
      var tag = n.tagName;
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD|SVG|IFRAME|BUTTON|SELECT)$/.test(tag)) return;
      if (tag === 'BR') { if (cur) cur.runs.push({ text: '\n', keep: true }); return; }
      if (tag === 'IMG') { if (n.alt) walk(document.createTextNode(n.alt), st, ctx); return; }
      var s2 = Object.assign({}, st);
      if (/^(B|STRONG)$/.test(tag)) s2.b = true;
      if (/^(I|EM|CITE)$/.test(tag)) s2.i = true;
      if (/^(CODE|KBD|SAMP)$/.test(tag)) s2.code = true;
      if (tag === 'A' && n.getAttribute('href') && !/^javascript:/i.test(n.getAttribute('href'))) s2.href = n.getAttribute('href');
      var block = BLOCK.test(tag), c2 = ctx;
      if (/^H[1-6]$/.test(tag)) start('h' + Math.min(3, +tag[1]));
      else if (tag === 'LI') { var ol = n.parentNode && n.parentNode.tagName === 'OL'; start('li', ol ? { ordered: true, num: Array.prototype.indexOf.call(n.parentNode.children, n) + (+(n.parentNode.getAttribute('start') || 1)) } : {}); }
      else if (tag === 'PRE') start('pre');
      else if (tag === 'BLOCKQUOTE') { end(); c2 = Object.assign({}, ctx, { quote: true }); }
      else if (tag === 'TR') start('p');
      else if (block) { if (!(cur && cur.type === 'li' && /^(P|DIV)$/.test(tag) && !cur.runs.length)) start(ctx.quote ? 'quote' : 'p'); }
      Array.prototype.forEach.call(n.childNodes, function (ch, k) {
        if (tag === 'TR' && k && ch.nodeType === 1 && cur) cur.runs.push({ text: '\t', keep: true });
        if (tag === 'PRE' && ch.nodeType === 3) { if (!cur) start('pre'); cur.runs.push({ text: ch.nodeValue, keep: true }); return; }
        walk(ch, s2, c2);
      });
      if (block || /^H[1-6]$/.test(tag)) end();
    }
    walk(d.body, {}, {});
    end();
    if (!blocks.length && d.body.textContent.trim()) blocks.push({ type: 'p', runs: [{ text: d.body.textContent.trim() }] });
    var title = d.querySelector('title');
    return { blocks: blocks, title: title ? title.textContent.trim() : '' };
  }

  var W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  function docxToBlocks(bytes) {
    var z = unzip(bytes);
    if (!z['word/document.xml']) throw new Error('This is not a Word (.docx) document.');
    var d = parseXml(new TextDecoder().decode(z['word/document.xml']));
    var styleNames = {}, numFmt = {}, counters = {};
    if (z['word/numbering.xml']) { // which lists are numbered (decimal, letters, roman) and which are bullets
      var nd = parseXml(new TextDecoder().decode(z['word/numbering.xml'])), abs = {};
      Array.prototype.forEach.call(nd.getElementsByTagNameNS(W_NS, 'abstractNum'), function (a) {
        var lv = {};
        Array.prototype.forEach.call(a.getElementsByTagNameNS(W_NS, 'lvl'), function (l) {
          var f = l.getElementsByTagNameNS(W_NS, 'numFmt')[0];
          lv[l.getAttributeNS(W_NS, 'ilvl') || l.getAttribute('w:ilvl')] = f ? (f.getAttributeNS(W_NS, 'val') || f.getAttribute('w:val')) : 'bullet';
        });
        abs[a.getAttributeNS(W_NS, 'abstractNumId') || a.getAttribute('w:abstractNumId')] = lv;
      });
      Array.prototype.forEach.call(nd.getElementsByTagNameNS(W_NS, 'num'), function (n) {
        var an = n.getElementsByTagNameNS(W_NS, 'abstractNumId')[0];
        if (an) numFmt[n.getAttributeNS(W_NS, 'numId') || n.getAttribute('w:numId')] = abs[an.getAttributeNS(W_NS, 'val') || an.getAttribute('w:val')] || {};
      });
    }
    if (z['word/styles.xml']) {
      var sd = parseXml(new TextDecoder().decode(z['word/styles.xml']));
      Array.prototype.forEach.call(sd.getElementsByTagNameNS(W_NS, 'style'), function (s) {
        var nm = s.getElementsByTagNameNS(W_NS, 'name')[0];
        styleNames[s.getAttributeNS(W_NS, 'styleId') || s.getAttribute('w:styleId')] = nm ? (nm.getAttributeNS(W_NS, 'val') || nm.getAttribute('w:val')) : '';
      });
    }
    function val(el) { return el.getAttributeNS(W_NS, 'val') || el.getAttribute('w:val'); }
    function on(el) { if (!el) return false; var v = val(el); return v == null || !/^(0|false|none)$/i.test(v); }
    function first(el, name) { var c = el.getElementsByTagNameNS(W_NS, name); return c.length ? c[0] : null; }
    function paraBlock(p) {
      var ppr = first(p, 'pPr'), type = 'p', sid = '', extra = {};
      if (ppr && first(ppr, 'pStyle')) sid = val(first(ppr, 'pStyle'));
      var sname = (styleNames[sid] || sid || '').toLowerCase().replace(/\s+/g, '');
      var hm = /^(heading|berschrift|titre|título|titolo)(\d)$/.exec(sname);
      if (sname === 'title') type = 'h1';
      else if (hm) type = 'h' + Math.min(3, +hm[2]);
      else if (sname === 'subtitle') type = 'h2';
      else if (/quote/.test(sname)) type = 'quote';
      else if (ppr && first(ppr, 'numPr') || /list/.test(sname)) {
        type = 'li';
        var np = ppr && first(ppr, 'numPr'), nid = np && first(np, 'numId') ? val(first(np, 'numId')) : 's:' + sname;
        var lvl = np && first(np, 'ilvl') ? val(first(np, 'ilvl')) : '0';
        var fmt = numFmt[nid] ? numFmt[nid][lvl] : /number/.test(sname) ? 'decimal' : 'bullet';
        if (fmt && fmt !== 'bullet' && fmt !== 'none') { var key = nid + '/' + lvl; counters[key] = (counters[key] || 0) + 1; extra = { ordered: true, num: counters[key] }; }
      }
      var runs = [];
      Array.prototype.forEach.call(p.getElementsByTagNameNS(W_NS, 'r'), function (r) {
        var rpr = first(r, 'rPr'), st = { b: rpr ? on(first(rpr, 'b')) : false, i: rpr ? on(first(rpr, 'i')) : false };
        Array.prototype.forEach.call(r.childNodes, function (ch) {
          if (ch.namespaceURI !== W_NS) return;
          var ln = ch.localName, t = null;
          if (ln === 't') t = ch.textContent;
          else if (ln === 'tab') t = '\t';
          else if (ln === 'br' || ln === 'cr') t = '\n';
          else if (ln === 'noBreakHyphen') t = '-';
          if (t != null) runs.push({ text: t, b: st.b, i: st.i });
        });
      });
      return Object.assign({ type: type, runs: runs }, extra);
    }
    var blocks = [], body = first(d.documentElement, 'body');
    if (!body) return [];
    Array.prototype.forEach.call(body.childNodes, function (n) {
      if (n.namespaceURI !== W_NS) return;
      if (n.localName === 'p') { var b = paraBlock(n); if (runsText(b.runs).trim()) blocks.push(b); }
      else if (n.localName === 'tbl') {
        Array.prototype.forEach.call(n.getElementsByTagNameNS(W_NS, 'tr'), function (tr) {
          var cells = Array.prototype.filter.call(tr.childNodes, function (c) { return c.localName === 'tc'; }).map(function (tc) {
            return Array.prototype.map.call(tc.getElementsByTagNameNS(W_NS, 'p'), function (p) { return runsText(paraBlock(p).runs); }).join(' ').trim();
          });
          if (cells.join('').trim()) blocks.push({ type: 'p', runs: [{ text: cells.join('\t') }] });
        });
      } else if (n.localName === 'sdt') {
        Array.prototype.forEach.call(n.getElementsByTagNameNS(W_NS, 'p'), function (p) { var b = paraBlock(p); if (runsText(b.runs).trim()) blocks.push(b); });
      }
    });
    return blocks;
  }

  function blocksToText(blocks) {
    return blocks.map(function (b, i) {
      var t = runsText(b.runs), pre = b.type === 'li' ? (b.ordered ? (b.num || 1) + '. ' : '• ') : '';
      if (b.type === 'quote') t = t.split('\n').map(function (l) { return '> ' + l; }).join('\n');
      var sep = i === 0 ? '' : b.type === 'li' && blocks[i - 1].type === 'li' ? '\n' : '\n\n';
      return sep + pre + t;
    }).join('') + '\n';
  }

  function mdRuns(runs) {
    return runs.map(function (r) {
      var t = r.text;
      if (r.code) return '`' + t + '`';
      t = t.replace(/([\\`*_\[\]])/g, '\\$1').replace(/\n/g, '  \n');
      var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(t);
      if (!m[2]) return t;
      var core = m[2];
      if (r.href) core = '[' + core + '](' + r.href + ')';
      if (r.b && r.i) core = '***' + core + '***'; else if (r.b) core = '**' + core + '**'; else if (r.i) core = '*' + core + '*';
      return m[1] + core + m[3];
    }).join('');
  }
  function blocksToMd(blocks) {
    return blocks.map(function (b, i) {
      var t;
      if (/^h\d$/.test(b.type)) t = new Array(+b.type[1] + 1).join('#') + ' ' + mdRuns(b.runs).replace(/  \n/g, ' ');
      else if (b.type === 'pre') t = '```\n' + runsText(b.runs) + '\n```';
      else if (b.type === 'li') t = (b.ordered ? (b.num || 1) + '. ' : '- ') + mdRuns(b.runs);
      else if (b.type === 'quote') t = mdRuns(b.runs).split('\n').map(function (l) { return '> ' + l; }).join('\n');
      else t = mdRuns(b.runs).replace(/^(\s*)([#>+-]|\d+\.)(\s)/, '$1\\$2$3');
      var sep = i === 0 ? '' : b.type === 'li' && blocks[i - 1].type === 'li' ? '\n' : '\n\n';
      return sep + t;
    }).join('') + '\n';
  }

  function htmlRuns(runs) {
    return runs.map(function (r) {
      var t = esc(r.text).replace(/\n/g, '<br>\n').replace(/\t/g, '&emsp;');
      if (r.code) t = '<code>' + t + '</code>';
      if (r.i) t = '<em>' + t + '</em>';
      if (r.b) t = '<strong>' + t + '</strong>';
      if (r.href && !/^\s*javascript:/i.test(r.href)) t = '<a href="' + esc(r.href) + '">' + t + '</a>';
      return t;
    }).join('');
  }
  function htmlPage(title, body, css) {
    return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + esc(title) + '</title>\n<style>\nbody{font-family:system-ui,-apple-system,"Segoe UI",Arial,sans-serif;line-height:1.6;color:#1f2933;max-width:820px;margin:2rem auto;padding:0 1rem}\n' + (css || '') + '</style>\n</head>\n<body>\n' + body + '</body>\n</html>\n';
  }
  function blocksToHtml(blocks, title) {
    var h = '', list = null;
    blocks.forEach(function (b) {
      var want = b.type === 'li' ? (b.ordered ? 'ol' : 'ul') : null;
      if (list !== want) {
        if (list) h += '</' + list + '>\n';
        if (want) h += want === 'ol' && b.num > 1 ? '<ol start="' + b.num + '">\n' : '<' + want + '>\n';
        list = want;
      }
      if (b.type === 'li') h += '<li>' + htmlRuns(b.runs) + '</li>\n';
      else if (b.type === 'pre') h += '<pre><code>' + esc(runsText(b.runs)) + '</code></pre>\n';
      else if (b.type === 'quote') h += '<blockquote><p>' + htmlRuns(b.runs) + '</p></blockquote>\n';
      else h += '<' + b.type + '>' + htmlRuns(b.runs) + '</' + b.type + '>\n';
    });
    if (list) h += '</' + list + '>\n';
    return htmlPage(title, h, 'pre{background:#f4f6f8;padding:1rem;overflow:auto;border-radius:6px}\nblockquote{border-left:4px solid #cbd5e1;margin:1rem 0;padding:.2rem 1rem;color:#475569}\n');
  }

  function blocksToDocx(blocks) {
    function runXml(r, extra) {
      var pr = (r.b ? '<w:b/>' : '') + (r.i ? '<w:i/>' : '') + (r.code || extra ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : '') + (r.href ? '<w:color w:val="0563C1"/><w:u w:val="single"/>' : '');
      var parts = String(r.text).split(/(\n|\t)/), x = '';
      parts.forEach(function (p) {
        if (p === '\n') x += '<w:br/>'; else if (p === '\t') x += '<w:tab/>'; else if (p) x += '<w:t xml:space="preserve">' + xmlText(p) + '</w:t>';
      });
      return '<w:r>' + (pr ? '<w:rPr>' + pr + '</w:rPr>' : '') + x + '</w:r>';
    }
    var body = blocks.map(function (b) {
      var ppr = '', runs = b.runs.slice();
      if (/^h\d$/.test(b.type)) ppr = '<w:pStyle w:val="Heading' + b.type[1] + '"/>';
      else if (b.type === 'pre') ppr = '<w:pStyle w:val="Code"/>';
      else if (b.type === 'quote') ppr = '<w:pStyle w:val="Quote"/>';
      else if (b.type === 'li') { ppr = '<w:pStyle w:val="ListParagraph"/><w:ind w:left="720" w:hanging="360"/>'; runs.unshift({ text: (b.ordered ? (b.num || 1) + '.' : '•') + '\t' }); }
      return '<w:p>' + (ppr ? '<w:pPr>' + ppr + '</w:pPr>' : '') + runs.map(function (r) { return runXml(r, b.type === 'pre'); }).join('') + '</w:p>';
    }).join('');
    var W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    function hstyle(n, size, color) {
      return '<w:style w:type="paragraph" w:styleId="Heading' + n + '"><w:name w:val="heading ' + n + '"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="' + (n === 1 ? 360 : 240) + '" w:after="120"/><w:outlineLvl w:val="' + (n - 1) + '"/></w:pPr><w:rPr><w:b/><w:color w:val="' + color + '"/><w:sz w:val="' + size + '"/></w:rPr></w:style>';
    }
    var files = {
      '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>',
      '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>',
      'docProps/core.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>SocialTush File Converter</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">' + new Date().toISOString().replace(/\.\d+Z$/, 'Z') + '</dcterms:created></cp:coreProperties>',
      'word/_rels/document.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
      'word/styles.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles ' + W + '><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
        '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
        hstyle(1, 36, '1F3864') + hstyle(2, 30, '2F5496') + hstyle(3, 26, '2F5496') +
        '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/></w:pPr></w:style>' +
        '<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/><w:color w:val="404040"/></w:rPr></w:style>' +
        '<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/></w:rPr></w:style></w:styles>',
      'word/document.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ' + W + '><w:body>' + (body || '<w:p/>') + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>'
    };
    return zipText(files);
  }

  // ---------------------------------------------------------------- data tables
  // A table is {cols:[names], rows:[[values]]}; values are strings, numbers, booleans or null.
  function sniffDelimiter(text) {
    var line = text.split(/\r\n|\n|\r/).slice(0, 5).join('\n'), best = ',', bestN = 0;
    [',', ';', '\t', '|'].forEach(function (d) {
      var n = 0, q = false;
      for (var i = 0; i < line.length; i++) { var c = line[i]; if (c === '"') q = !q; else if (!q && c === d) n++; }
      if (n > bestN) { bestN = n; best = d; }
    });
    return best;
  }
  function parseDelimited(text, delim) {
    var rows = [], row = [], f = '', q = false, i = 0, c;
    for (; i < text.length; i++) {
      c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += c;
      } else if (c === '"' && f === '') q = true;
      else if (c === delim) { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows.filter(function (r) { return r.length > 1 || r[0] !== ''; });
  }
  function uniqueCols(names) {
    var seen = {};
    return names.map(function (n, i) {
      n = String(n == null ? '' : n).trim() || 'column ' + (i + 1);
      var b = n, k = 2;
      while (seen[n]) n = b + ' (' + k++ + ')';
      seen[n] = 1;
      return n;
    });
  }
  function rowsToTable(rows) {
    if (!rows.length) throw new Error('The file has no rows.');
    var width = rows.reduce(function (a, r) { return Math.max(a, r.length); }, 0);
    var head = rows[0].slice(); while (head.length < width) head.push('');
    return { cols: uniqueCols(head), rows: rows.slice(1).map(function (r) { r = r.slice(); while (r.length < width) r.push(''); return r; }) };
  }
  function flatten(o, pre, outObj) {
    Object.keys(o).forEach(function (k) {
      var v = o[k], key = pre ? pre + '.' + k : k;
      if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length) flatten(v, key, outObj);
      else if (Array.isArray(v)) outObj[key] = v.every(function (x) { return x == null || typeof x !== 'object'; }) ? v.join(', ') : JSON.stringify(v);
      else if (v && typeof v === 'object') outObj[key] = '';
      else outObj[key] = v;
    });
    return outObj;
  }
  function jsonToTable(text) {
    var v;
    try { v = JSON.parse(text); } catch (e) {
      // JSON Lines: one object per line.
      try { v = text.split(/\r?\n/).filter(function (l) { return l.trim(); }).map(function (l) { return JSON.parse(l); }); }
      catch (e2) { throw new Error('The file is not valid JSON: ' + e.message); }
    }
    if (v && !Array.isArray(v) && typeof v === 'object') {
      var arrKey = Object.keys(v).filter(function (k) { return Array.isArray(v[k]) && v[k].length && typeof v[k][0] === 'object'; })[0];
      v = arrKey ? v[arrKey] : [v];
    }
    if (!Array.isArray(v)) v = [{ value: v }];
    if (v.length && Array.isArray(v[0])) return rowsToTable(v.map(function (r) { return r.map(function (x) { return x != null && typeof x === 'object' ? JSON.stringify(x) : x; }); }));
    var cols = [], seen = {}, objs = v.map(function (x) { return x && typeof x === 'object' ? flatten(x, '', {}) : { value: x }; });
    objs.forEach(function (o) { Object.keys(o).forEach(function (k) { if (!seen[k]) { seen[k] = 1; cols.push(k); } }); });
    return { cols: cols, rows: objs.map(function (o) { return cols.map(function (c) { return o[c] === undefined ? null : o[c]; }); }) };
  }
  function xmlToTable(text) {
    var d = parseXml(text), el = d.documentElement;
    function kids(e) { return Array.prototype.filter.call(e.childNodes, function (n) { return n.nodeType === 1; }); }
    while (kids(el).length === 1 && kids(kids(el)[0]).length) el = kids(el)[0];
    var recs = kids(el);
    if (!recs.length) throw new Error('No repeated records were found in the XML.');
    var cols = [], seen = {}, objs = recs.map(function (r) {
      var o = {};
      Array.prototype.forEach.call(r.attributes, function (a) { o['@' + a.name] = a.value; });
      var ch = kids(r);
      if (!ch.length) o[r.tagName] = r.textContent.trim();
      ch.forEach(function (c) {
        var k = c.tagName, v = c.textContent.trim();
        if (o[k] !== undefined) o[k] += ', ' + v; else o[k] = v;
      });
      return o;
    });
    objs.forEach(function (o) { Object.keys(o).forEach(function (k) { if (!seen[k]) { seen[k] = 1; cols.push(k); } }); });
    return { cols: cols, rows: objs.map(function (o) { return cols.map(function (c) { return o[c] === undefined ? '' : o[c]; }); }) };
  }

  var S_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  function colIndex(ref) { var m = /^([A-Z]+)/.exec(ref || ''), n = 0; if (!m) return -1; for (var i = 0; i < m[1].length; i++) n = n * 26 + m[1].charCodeAt(i) - 64; return n - 1; }
  function colName(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function excelDate(serial, withTime) {
    var ms = Math.round((serial - 25569) * 86400000), d = new Date(ms), iso = d.toISOString();
    return withTime && (serial % 1) ? iso.slice(0, 19).replace('T', ' ') : iso.slice(0, 10);
  }
  /** Returns [{name, table}] for every sheet. */
  function xlsxToTables(bytes) {
    var z = unzip(bytes), dec = new TextDecoder();
    if (!z['xl/workbook.xml']) throw new Error('This is not an Excel (.xlsx) workbook.');
    function xml(p) { return z[p] ? parseXml(dec.decode(z[p])) : null; }
    function byTag(d, t) { return d ? Array.prototype.slice.call(d.getElementsByTagNameNS(S_NS, t)) : []; }
    var shared = byTag(xml('xl/sharedStrings.xml'), 'si').map(function (si) { return byTag(si, 't').filter(function (t) { return t.parentNode.localName !== 'rPh'; }).map(function (t) { return t.textContent; }).join(''); });
    var styles = xml('xl/styles.xml'), dateStyle = [], fmts = {};
    byTag(styles, 'numFmt').forEach(function (f) { fmts[f.getAttribute('numFmtId')] = f.getAttribute('formatCode') || ''; });
    var xfs = byTag(styles, 'cellXfs')[0];
    if (xfs) Array.prototype.forEach.call(xfs.childNodes, function (xf) {
      if (xf.localName !== 'xf') return;
      var id = +xf.getAttribute('numFmtId'), code = (fmts[id] || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
      dateStyle.push((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || (!!fmts[id] && /[dy]|m{3,}/i.test(code)) ? (/[hs]/i.test(code) || id === 22 ? 2 : 1) : 0);
    });
    var rels = {};
    byTag(xml('xl/_rels/workbook.xml.rels'), 'Relationship').forEach(function (r) { rels[r.getAttribute('Id')] = r.getAttribute('Target'); });
    if (!Object.keys(rels).length) {
      var rd = xml('xl/_rels/workbook.xml.rels');
      if (rd) Array.prototype.forEach.call(rd.getElementsByTagName('Relationship'), function (r) { rels[r.getAttribute('Id')] = r.getAttribute('Target'); });
    }
    var R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    return byTag(xml('xl/workbook.xml'), 'sheet').map(function (s, si) {
      var rid = s.getAttributeNS(R_NS, 'id') || s.getAttribute('r:id'), target = rels[rid] || 'worksheets/sheet' + (si + 1) + '.xml';
      var path = target.charAt(0) === '/' ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
      var sd = xml(path), grid = [];
      byTag(sd, 'row').forEach(function (row, ri) {
        var r = (+row.getAttribute('r') || ri + 1) - 1, line = grid[r] = grid[r] || [], ci = 0;
        Array.prototype.forEach.call(row.childNodes, function (c) {
          if (c.localName !== 'c') return;
          var ref = c.getAttribute('r'), idx = ref ? colIndex(ref) : ci, t = c.getAttribute('t'), vEl = byTag(c, 'v')[0], v = vEl ? vEl.textContent : null, val;
          ci = idx + 1;
          if (t === 's') val = shared[+v] != null ? shared[+v] : '';
          else if (t === 'inlineStr') val = byTag(c, 't').map(function (x) { return x.textContent; }).join('');
          else if (t === 'b') val = v === '1';
          else if (t === 'str' || t === 'e') val = v == null ? '' : v;
          else if (v == null || v === '') val = null;
          else { val = +v; var ds = dateStyle[+(c.getAttribute('s') || 0)]; if (ds && isFinite(val)) val = excelDate(val, ds === 2); }
          line[idx] = val;
        });
      });
      for (var i = 0; i < grid.length; i++) grid[i] = grid[i] || [];
      var width = grid.reduce(function (a, r) { return Math.max(a, r.length); }, 0);
      grid = grid.map(function (r) { var o = []; for (var j = 0; j < width; j++) o.push(r[j] === undefined ? null : r[j]); return o; });
      while (grid.length && grid[grid.length - 1].every(function (x) { return x == null || x === ''; })) grid.pop();
      return { name: s.getAttribute('name') || 'Sheet' + (si + 1), table: grid.length ? rowsToTable(grid) : { cols: [], rows: [] } };
    });
  }

  function typed(v) {
    if (typeof v !== 'string') return v;
    var t = v.trim();
    if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(t) && t.length <= 17) return +t;
    return v;
  }
  function cellStr(v) { return v == null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v); }

  function tableToDelimited(t, d) {
    function f(v) { var s = cellStr(v); return d === '\t' ? s.replace(/[\t\r\n]+/g, ' ') : /[",\r\n;]/.test(s) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
    return [t.cols].concat(t.rows).map(function (r) { return r.map(f).join(d); }).join('\r\n') + '\r\n';
  }
  function tableToJson(t) {
    return JSON.stringify(t.rows.map(function (r) {
      var o = {};
      t.cols.forEach(function (c, i) { o[c] = typed(r[i] === undefined ? null : r[i]); });
      return o;
    }), null, 2) + '\n';
  }
  function xmlName(n) {
    var s = String(n).replace(/^@/, '').replace(/[^A-Za-z0-9_.\-]/g, '_');
    if (!/^[A-Za-z_]/.test(s) || /^xml/i.test(s)) s = '_' + s;
    return s;
  }
  function tableToXml(t) {
    var names = uniqueCols(t.cols.map(xmlName));
    return '<?xml version="1.0" encoding="UTF-8"?>\n<rows>\n' + t.rows.map(function (r) {
      return '  <row>\n' + names.map(function (n, i) { return '    <' + n + '>' + xmlText(cellStr(r[i])) + '</' + n + '>'; }).join('\n') + '\n  </row>';
    }).join('\n') + '\n</rows>\n';
  }
  function tableToHtml(t, title) {
    var h = '<table>\n<thead><tr>' + t.cols.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead>\n<tbody>\n' +
      t.rows.map(function (r) { return '<tr>' + t.cols.map(function (c, i) { return '<td>' + esc(cellStr(r[i])) + '</td>'; }).join('') + '</tr>'; }).join('\n') + '\n</tbody>\n</table>\n';
    return htmlPage(title, '<h1>' + esc(title) + '</h1>\n' + h, 'body{max-width:none}\ntable{border-collapse:collapse;font-size:.95rem}\nth,td{border:1px solid #cbd5e1;padding:.4rem .6rem;text-align:left;vertical-align:top}\nth{background:#eef2f6}\ntr:nth-child(even) td{background:#f8fafc}\n');
  }
  function tablesToXlsx(sheets) {
    var sheetFiles = {}, names = {};
    sheets.forEach(function (s, si) {
      var t = s.table, rows = [t.cols].concat(t.rows);
      var widths = t.cols.map(function (c, i) { return Math.min(60, Math.max(8, rows.slice(0, 200).reduce(function (a, r) { return Math.max(a, cellStr(r[i]).length); }, 0) + 2)); });
      var x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="' + S_NS + '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>' +
        (widths.length ? '<cols>' + widths.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('') + '</cols>' : '') + '<sheetData>';
      rows.forEach(function (r, ri) {
        x += '<row r="' + (ri + 1) + '">';
        r.forEach(function (v, ci) {
          var ref = colName(ci) + (ri + 1), s = ri === 0 ? ' s="1"' : '';
          if (v == null || v === '') return;
          var tv = ri === 0 ? v : typed(v);
          if (typeof tv === 'number' && isFinite(tv)) x += '<c r="' + ref + '"' + s + '><v>' + tv + '</v></c>';
          else if (typeof tv === 'boolean') x += '<c r="' + ref + '"' + s + ' t="b"><v>' + (tv ? 1 : 0) + '</v></c>';
          else x += '<c r="' + ref + '"' + s + ' t="inlineStr"><is><t xml:space="preserve">' + xmlText(String(tv).slice(0, 32767)) + '</t></is></c>';
        });
        x += '</row>';
      });
      sheetFiles['xl/worksheets/sheet' + (si + 1) + '.xml'] = x + '</sheetData></worksheet>';
      var nm = String(s.name || 'Sheet' + (si + 1)).replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31).trim() || 'Sheet' + (si + 1), b = nm, k = 2;
      while (names[nm.toLowerCase()]) nm = b.slice(0, 27) + ' (' + k++ + ')';
      names[nm.toLowerCase()] = 1; s._name = nm;
    });
    var files = {
      '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') + '</Types>',
      '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      'xl/workbook.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="' + S_NS + '" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
        sheets.map(function (s, i) { return '<sheet name="' + xmlText(s._name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') +
        '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
      'xl/styles.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="' + S_NS + '"><fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8F1EF"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
    };
    Object.keys(sheetFiles).forEach(function (k) { files[k] = sheetFiles[k]; });
    return zipText(files);
  }

  // ---------------------------------------------------------------- convert
  function readDoc(file, ext) {
    if (ext === 'docx') return readBytes(file).then(function (b) { return { blocks: docxToBlocks(b), title: baseName(file.name) }; });
    return readText(file).then(function (t) {
      if (ext === 'md') return { blocks: mdToBlocks(t), title: baseName(file.name) };
      if (ext === 'html') { var r = htmlToBlocks(t); return { blocks: r.blocks, title: r.title || baseName(file.name) }; }
      return { blocks: textToBlocks(t), title: baseName(file.name) };
    });
  }
  function readTables(file, ext) {
    if (ext === 'xlsx') return readBytes(file).then(xlsxToTables);
    return readText(file).then(function (t) {
      var table;
      if (ext === 'json') table = jsonToTable(t);
      else if (ext === 'xml') table = xmlToTable(t);
      else table = rowsToTable(parseDelimited(t, ext === 'tsv' ? '\t' : sniffDelimiter(t)));
      return [{ name: baseName(file.name), table: table }];
    });
  }

  /** Converts one file. Resolves to a list of outputs [{name, blob, note}]. */
  function convert(file, target, opts) {
    opts = opts || {};
    var info = detect(file);
    if (info.error) return Promise.reject(new Error(info.error));
    if (info.targets.indexOf(target) < 0) return Promise.reject(new Error('Cannot convert ' + FORMATS[info.ext].label + ' to ' + FORMATS[target].label + '.'));
    var name = file.name, q = (opts.quality || 90) / 100;

    if (info.kind === 'image') {
      return loadImage(file, info.ext).then(function (im) {
        var done = function (r) { URL.revokeObjectURL(im.url); return r; };
        var p;
        if (target === 'pdf') p = imagesToPdf([im], opts).then(function (b) { return [out(name, 'pdf', b)]; });
        else if (target === 'ico') p = encodeICO(im).then(function (b) { return [out(name, 'ico', b, 'Contains 16, 32, 48, 64, 128 and 256 px sizes.' + (im.w !== im.h ? ' Your image is not square, so it is centred on a transparent background.' : ''))]; });
        else if (target === 'bmp') { var c0 = canvasOf(im, 0, 0, '#ffffff'); p = Promise.resolve([out(name, 'bmp', encodeBMP(c0), hasAlpha(canvasOf(im)) ? 'BMP has no transparency: transparent areas are now white.' : '')]); }
        else {
          var mime = FORMATS[target].mime, flat = target === 'jpg', c = canvasOf(im, 0, 0, flat ? '#ffffff' : null);
          var note = flat && hasAlpha(canvasOf(im)) ? 'JPG has no transparency: transparent areas are now white.' : '';
          if (info.ext === 'gif') note = (note ? note + ' ' : '') + 'Only the first frame of an animated GIF is converted.';
          p = toBlob(c, mime, target === 'png' ? undefined : q).then(function (b) { return [{ name: baseName(name) + '.' + target, blob: b, note: note }]; });
        }
        return p.then(done, function (e) { done(); throw e; });
      });
    }
    if (info.kind === 'doc') {
      return readDoc(file, info.ext).then(function (d) {
        if (!d.blocks.length) throw new Error('No text was found in this file.');
        if (target === 'txt') return [out(name, 'txt', utf8(blocksToText(d.blocks)))];
        if (target === 'md') return [out(name, 'md', utf8(blocksToMd(d.blocks)))];
        if (target === 'html') return [out(name, 'html', utf8(blocksToHtml(d.blocks, d.title)))];
        if (target === 'docx') return [out(name, 'docx', blocksToDocx(d.blocks))];
        var pdf = docToPdf(d.blocks);
        return [out(name, 'pdf', pdf.bytes, pdf.note)];
      });
    }
    return readTables(file, info.ext).then(function (sheets) {
      var used = sheets.filter(function (s) { return s.table.cols.length; });
      if (!used.length) throw new Error('No data was found in this file.');
      if (target === 'xlsx') return [out(name, 'xlsx', tablesToXlsx(used))];
      var many = used.length > 1;
      return used.map(function (s) {
        var nm = many ? baseName(name) + ' - ' + s.name.replace(/[\\\/:*?"<>|]/g, '_') : baseName(name), t = s.table, data;
        if (target === 'csv') data = '﻿' + tableToDelimited(t, ',');
        else if (target === 'tsv') data = tableToDelimited(t, '\t');
        else if (target === 'json') data = tableToJson(t);
        else if (target === 'xml') data = tableToXml(t);
        else data = tableToHtml(t, many ? s.name : baseName(name));
        return out(nm + '.x', target, utf8(data), t.rows.length + ' row' + (t.rows.length === 1 ? '' : 's') + ', ' + t.cols.length + ' column' + (t.cols.length === 1 ? '' : 's') + (many ? ' (sheet "' + s.name + '")' : ''));
      });
    });
  }

  /** Several images in one PDF, one page each, in the given order. */
  function combinePdf(files, opts) {
    var ims = [];
    return files.reduce(function (p, f) {
      return p.then(function () { return loadImage(f, detect(f).ext).then(function (im) { ims.push(im); }); });
    }, Promise.resolve()).then(function () {
      return imagesToPdf(ims, opts || {});
    }).then(function (b) {
      ims.forEach(function (im) { URL.revokeObjectURL(im.url); });
      return { name: 'images.pdf', blob: blob(b, 'pdf'), note: ims.length + ' pages' };
    });
  }

  root.FC = {
    FORMATS: FORMATS, detect: detect, convert: convert, combinePdf: combinePdf, extOf: extOf,
    // exposed for tests
    _: { parseDelimited: parseDelimited, mdToBlocks: mdToBlocks, htmlToBlocks: htmlToBlocks, docxToBlocks: docxToBlocks, xlsxToTables: xlsxToTables, jsonToTable: jsonToTable, xmlToTable: xmlToTable, blocksToMd: blocksToMd, blocksToText: blocksToText, colName: colName, colIndex: colIndex }
  };
})(typeof self !== 'undefined' ? self : this);
