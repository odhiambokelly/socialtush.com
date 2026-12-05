/* SocialTush File Converter: spreadsheet engine (XLSX, XLSM, XLS, ODS, and tables to PDF). Loaded only when needed.
 * Uses SheetJS Community Edition (Apache-2.0). Formulas are kept when converting between spreadsheet formats. */
(function (root) {
  'use strict';
  var FC = root.FC, _ = FC._;

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) {
    var date = d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
    var t = d.getUTCHours() || d.getUTCMinutes() || d.getUTCSeconds() ? ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()) : '';
    return date + t;
  }
  /** Workbook -> [{name, table}] with typed values (numbers, booleans, ISO dates). */
  function wbToTables(X, wb) {
    return wb.SheetNames.map(function (sn) {
      var ws = wb.Sheets[sn];
      var rows = X.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: false });
      rows = rows.map(function (r) { return r.map(function (v) { return v instanceof Date ? iso(v) : v === undefined ? null : v; }); });
      while (rows.length && rows[rows.length - 1].every(function (v) { return v == null || v === ''; })) rows.pop();
      var width = rows.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
      if (!rows.length || !width) return { name: sn, table: { cols: [], rows: [] } };
      var head = rows[0].slice(); while (head.length < width) head.push(null);
      var cols = _.uniqueCols(head.map(function (h, i) { return h == null || h === '' ? 'Column ' + (i + 1) : String(h); }));
      return { name: sn, table: { cols: cols, rows: rows.slice(1).map(function (r) { r = r.slice(); while (r.length < width) r.push(null); return r; }) } };
    });
  }
  function tablesToWb(X, sheets) {
    var wb = X.utils.book_new(), used = {};
    sheets.forEach(function (s, i) {
      var aoa = [s.table.cols].concat(s.table.rows.map(function (r) { return r.map(function (v) { return typeof v === 'string' ? _.typed(v) : v; }); }));
      var ws = X.utils.aoa_to_sheet(aoa);
      ws['!cols'] = s.table.cols.map(function (c, ci) {
        var w = String(c).length;
        s.table.rows.slice(0, 200).forEach(function (r) { var v = r[ci]; if (v != null) w = Math.max(w, String(v).length); });
        return { wch: Math.min(60, Math.max(8, w + 2)) };
      });
      var nm = String(s.name || 'Sheet' + (i + 1)).replace(/[\\\/?*\[\]:]/g, '_').slice(0, 31) || 'Sheet' + (i + 1);
      while (used[nm.toLowerCase()]) nm = nm.slice(0, 28) + '_' + i;
      used[nm.toLowerCase()] = 1;
      X.utils.book_append_sheet(wb, ws, nm);
    });
    return wb;
  }
  function write(X, wb, target) {
    var bookType = target === 'xls' ? 'biff8' : target;
    var data = new Uint8Array(X.write(wb, { bookType: bookType, type: 'array', compression: true }));
    if (target === 'ods') {
      // OpenDocument requires "mimetype" to be the first entry, stored without compression.
      var z = root.fflate.unzipSync(data), o = { mimetype: [_.utf8('application/vnd.oasis.opendocument.spreadsheet'), { level: 0 }] };
      Object.keys(z).forEach(function (k) { if (k !== 'mimetype') o[k] = z[k]; });
      data = root.fflate.zipSync(o, { level: 6 });
    }
    return data;
  }

  // ---------------------------------------------------------------- tables to PDF (A4, grid, repeating header)
  function tablesToPdf(sheets) {
    var doc = new _.PdfDoc(), bad = { n: 0 }, M = 36, FS = 8.5, PADX = 4, LH = FS * 1.55;
    var font = function (b) { return (b ? 'bold ' : '') + FS + 'px Helvetica, Arial, sans-serif'; };
    var truncated = 0;
    sheets.forEach(function (s) {
      var t = s.table, cols = t.cols.length;
      var widths = t.cols.map(function (c, ci) {
        var w = _.measure(String(c), font(true));
        t.rows.slice(0, 300).forEach(function (r) { var v = _.cellStr(r[ci]); if (v) w = Math.max(w, _.measure(v.length > 80 ? v.slice(0, 80) : v, font(false))); });
        return Math.min(220, Math.max(28, w + 2 * PADX));
      });
      var total = widths.reduce(function (a, b) { return a + b; }, 0);
      var land = total > _.PAGE.a4[0] - 2 * M;
      var W = land ? _.PAGE.a4[1] : _.PAGE.a4[0], H = land ? _.PAGE.a4[0] : _.PAGE.a4[1], avail = W - 2 * M;
      if (total > avail) { var k = avail / total; widths = widths.map(function (w) { return w * k; }); }
      var page, y;
      function cellText(v, w, bold) {
        var s = _.cellStr(v).replace(/\s+/g, ' ');
        if (_.measure(s, font(bold)) <= w - 2 * PADX) return s;
        while (s.length > 1 && _.measure(s + '…', font(bold)) > w - 2 * PADX) s = s.slice(0, -1);
        truncated++;
        return s + '…';
      }
      function row(vals, bold, shade) {
        if (y - LH < M) newPage();
        var x = M;
        if (shade) page.content += '0.93 0.95 0.97 rg ' + _.num(M) + ' ' + _.num(y - LH) + ' ' + _.num(widths.reduce(function (a, b) { return a + b; }, 0)) + ' ' + _.num(LH) + ' re f 0 g\n';
        vals.forEach(function (v, i) {
          var num = typeof v === 'number', txt = cellText(v, widths[i], bold), tw = _.measure(txt, font(bold));
          var tx = num && !bold ? x + widths[i] - PADX - tw : x + PADX;
          page.content += 'BT /' + (bold ? 'F2' : 'F1') + ' ' + FS + ' Tf 1 0 0 1 ' + _.num(tx) + ' ' + _.num(y - LH + FS * 0.5) + ' Tm (' + _.winAnsi(txt, bad) + ') Tj ET\n';
          page.content += '0.8 G 0.5 w ' + _.num(x) + ' ' + _.num(y - LH) + ' ' + _.num(widths[i]) + ' ' + _.num(LH) + ' re S 0 G\n';
          x += widths[i];
        });
        y -= LH;
      }
      function newPage() {
        page = { w: W, h: H, content: '' }; doc.pages.push(page); y = H - M;
        if (sheets.length > 1) { page.content += 'BT /F2 12 Tf 1 0 0 1 ' + M + ' ' + _.num(y - 12) + ' Tm (' + _.winAnsi(String(s.name), bad) + ') Tj ET\n'; y -= 22; }
        row(t.cols, true, true);
      }
      newPage();
      t.rows.forEach(function (r) { row(r, false, false); });
    });
    var fonts = ['Helvetica', 'Helvetica-Bold'].map(function (f) { return doc.add(['<</Type/Font/Subtype/Type1/BaseFont/' + f + '/Encoding/WinAnsiEncoding>>']); });
    var bytes = doc.build('<</Font<</F1 ' + fonts[0] + ' 0 R/F2 ' + fonts[1] + ' 0 R>>>>');
    var notes = [];
    if (truncated) notes.push(truncated + ' long cell' + (truncated > 1 ? 's were' : ' was') + ' shortened (…) to fit the page width.');
    if (bad.n) notes.push(bad.n + ' character' + (bad.n > 1 ? 's' : '') + ' outside the standard PDF font appear as "?".');
    return { bytes: bytes, note: notes.join(' ') };
  }

  function writeTables(sheets, target, name) {
    if (target === 'pdf') { var p = tablesToPdf(sheets); return [_.out(name, 'pdf', p.bytes, p.note)]; }
    return FC.lib('xlsx').then(function (X) { return [_.out(name, target, write(X, tablesToWb(X, sheets), target), sheets.length + ' sheet' + (sheets.length === 1 ? '' : 's'))]; });
  }

  function convert(file, info, target, opts) {
    var name = file.name, e = info.ext;
    if (['xlsx', 'xlsm', 'xls', 'ods'].indexOf(e) < 0) {
      // Text tables (CSV, TSV, JSON, XML) to XLS, ODS or PDF.
      return _.readTables(file, e).then(function (s) { return writeTables(s, target, name); });
    }
    return Promise.all([FC.lib('xlsx'), _.readBytes(file)]).then(function (r) {
      var X = r[0], wb;
      try { wb = X.read(r[1], { type: 'array', cellFormula: true, cellDates: true, cellNF: true, cellStyles: false, bookVBA: false, password: opts.password || undefined, dense: false }); }
      catch (err) {
        if (/password|encrypt/i.test(err && err.message)) { var pe = new Error('This spreadsheet is protected with a password. Remove the protection in Excel first (File > Info > Protect Workbook).'); throw pe; }
        throw new Error('This spreadsheet could not be read. It may be damaged.');
      }
      if (!wb.SheetNames.length) throw new Error('This spreadsheet has no sheets.');
      var notes = [];
      if (e === 'xlsm') notes.push('Macros (VBA) are removed: only the data and formulas are kept.');
      if (target === 'xlsx' || target === 'xls' || target === 'ods') {
        var formulas = 0;
        wb.SheetNames.forEach(function (sn) { var ws = wb.Sheets[sn]; Object.keys(ws).forEach(function (k) { if (k[0] !== '!' && ws[k].f) formulas++; }); });
        if (formulas) notes.push(formulas + ' formula' + (formulas > 1 ? 's' : '') + ' kept.');
        notes.push(wb.SheetNames.length + ' sheet' + (wb.SheetNames.length > 1 ? 's' : '') + '.');
        if (target === 'xls' && wb.SheetNames.some(function (sn) { var rf = wb.Sheets[sn]['!ref']; return rf && X.utils.decode_range(rf).e.r >= 65536; })) notes.push('Excel 97-2003 holds at most 65,536 rows per sheet: extra rows are cut off.');
        return [_.out(name, target, write(X, wb, target), notes.join(' '))];
      }
      var sheets = wbToTables(X, wb).filter(function (s) { return s.table.cols.length; });
      if (!sheets.length) throw new Error('The spreadsheet is empty.');
      if (/^(csv|tsv|json|xml|html)$/.test(target)) notes.push('Formulas are saved as their calculated values.');
      return Promise.resolve(target === 'pdf' ? writeTables(sheets, 'pdf', name) : _.writeTables(sheets, target, name)).then(function (o) {
        if (o[0]) o[0].note = (notes.join(' ') + ' ' + (o[0].note || '')).trim();
        return o;
      });
    });
  }

  FC.engines.sheets = { convert: convert, writeTables: writeTables, tablesToPdf: tablesToPdf };
})(typeof self !== 'undefined' ? self : this);
