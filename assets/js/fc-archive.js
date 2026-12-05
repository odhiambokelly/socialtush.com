/* SocialTush File Converter: archive engine (ZIP, 7Z, RAR, TAR, TAR.GZ, TAR.BZ2, TAR.XZ, GZ, BZ2, XZ, ISO). Loaded only when needed.
 * Reading and 7Z/TAR writing use libarchive compiled to WebAssembly (libarchive.js, MIT / BSD-2-Clause).
 * Safety: paths are cleaned (no "../", no absolute paths), and archives that would expand to an unsafe size
 * (zip bombs) or contain too many files are refused before anything is extracted. Nothing is ever run. */
(function (root) {
  'use strict';
  var FC = root.FC, _ = FC._, fflate = root.fflate;
  var LIMITS = { files: 20000, total: 2048 * 1048576, ratio: 1000, ratioMin: 200 * 1048576 };
  var libP = null;

  function lib() {
    if (!libP) libP = import(FC.BASE + 'assets/vendor/libarchive/libarchive.js').then(function (m) {
      m.Archive.init({ workerUrl: FC.BASE + 'assets/vendor/libarchive/worker-bundle.js' });
      return m;
    }, function () { libP = null; throw new Error('The archive engine could not be downloaded. Check your connection and try again.'); });
    return libP;
  }

  /** Make an archive path safe: forward slashes, no drive letters, no leading "/", no "." or ".." parts. */
  function safePath(p) {
    var parts = String(p || '').replace(/\\/g, '/').replace(/^[a-zA-Z]:/, '').split('/'), o = [], unsafe = false;
    parts.forEach(function (s) {
      if (s === '..') unsafe = true;
      else if (s && s !== '.') o.push(s.replace(/[\u0000-\u001F<>:"|?*]/g, '_'));
    });
    return { path: o.join('/'), unsafe: unsafe };
  }

  function gunzip(bytes) { try { return fflate.gunzipSync(bytes); } catch (e) { throw new Error('This GZ file is damaged.'); } }

  /** Read every file in an archive. Resolves to {files:[{path, data:Uint8Array}], notes:[]}. */
  function readArchive(file, info, opts) {
    var notes = [];
    if (info.ext === 'gz') {
      // A single gzip-compressed file (not a tar).
      return _.readBytes(file).then(function (b) {
        var head = b.subarray(0, 4100), inner = '';
        if (b[3] & 8) { var i = 10 + (b[3] & 4 ? 2 + (b[10] | b[11] << 8) : 0), j = i; while (j < b.length && b[j]) j++; inner = new TextDecoder('latin1').decode(b.subarray(i, j)); }
        var isize = new DataView(b.buffer, b.byteOffset + b.length - 4, 4).getUint32(0, true);
        if (isize > LIMITS.total) throw new Error('This file would expand to more than 2 GB, which is not safe to open in a browser.');
        var data = gunzip(b);
        if (data.length > 262 && new TextDecoder('latin1').decode(data.subarray(257, 262)) === 'ustar') {
          return readTar(data, notes);
        }
        var nm = safePath(inner || FC.baseName(file.name)).path || 'file';
        return { files: [{ path: nm, data: data }], notes: notes };
      });
    }
    return lib().then(function (m) {
      return m.Archive.open(file).then(function (arc) {
        var enc = null;
        return arc.hasEncryptedData().then(function (e) { enc = e; }, function () {}).then(function () {
          if (enc) {
            if (!opts.password) { var pe = new Error('This archive is protected with a password. Enter the password and convert again.'); pe.needPassword = true; throw pe; }
            return arc.usePassword(opts.password);
          }
        }).then(function () { return arc.getFilesArray(); }).then(function (list) {
          // Check sizes before extracting anything.
          var total = 0, count = 0;
          list.forEach(function (it) { count++; total += it.file && it.file.size || 0; });
          if (count > LIMITS.files) throw new Error('This archive has more than ' + LIMITS.files.toLocaleString() + ' files, which is not safe to open in a browser.');
          if (total > LIMITS.total) throw new Error('This archive would expand to ' + Math.round(total / 1048576) + ' MB. The safe limit in a browser is 2 GB.');
          if (total > LIMITS.ratioMin && total / Math.max(1, file.size) > LIMITS.ratio) throw new Error('This archive looks like a "zip bomb" (it would expand more than ' + LIMITS.ratio + ' times). It was not opened.');
          var files = [], skipped = 0, seen = {};
          return list.reduce(function (p, it) {
            return p.then(function () {
              var sp = safePath((it.path || '') + (it.file && it.file.name || ''));
              if (sp.unsafe || !sp.path) { skipped++; return; }
              var nm = sp.path, k = 2;
              while (seen[nm.toLowerCase()]) nm = sp.path.replace(/(\.[^.\/]*)?$/, ' (' + (k++) + ')$1');
              seen[nm.toLowerCase()] = 1;
              return it.file.extract().then(function (f) { return f.arrayBuffer(); }).then(function (a) {
                files.push({ path: nm, data: new Uint8Array(a) });
                if (opts.onProgress) opts.onProgress(files.length / Math.max(1, count));
              });
            });
          }, Promise.resolve()).then(function () {
            if (skipped) notes.push(skipped + (skipped > 1 ? ' items' : ' item') + ' with unsafe paths (such as "../") ' + (skipped > 1 ? 'were' : 'was') + ' skipped for your safety.');
            return { files: files, notes: notes };
          });
        });
      }, function (e) {
        if (e && e.needPassword) throw e;
        if (/encrypted, but currently not supported/i.test(e && e.message || '')) throw new Error('This archive is encrypted in a way the browser cannot open (for example a password-protected 7Z file). Use the free 7-Zip app to extract it.');
        throw new Error(/password|passphrase|decrypt/i.test(e && e.message || '') ? (opts.password ? 'The password is not correct.' : 'This archive is protected with a password. Enter the password and convert again.') : 'This archive could not be opened. It may be damaged or use an unsupported format.');
      });
    }).catch(function (e) {
      if (/encrypted, but currently not supported/i.test(e && e.message || '')) throw new Error('This archive is encrypted in a way the browser cannot open (for example a password-protected 7Z file). Use the free 7-Zip app to extract it.');
      if (/password|passphrase|decrypt/i.test(e && e.message || '') && !/Enter the password|not correct/.test(e.message)) throw new Error(opts.password ? 'The password is not correct.' : 'This archive is protected with a password. Enter the password and convert again.');
      throw e;
    });
  }
  function readTar(data, notes) {
    var files = [], o = 0, skipped = 0, longName = null;
    var dec = new TextDecoder('utf-8');
    while (o + 512 <= data.length) {
      var h = data.subarray(o, o + 512);
      if (h.every(function (x) { return x === 0; })) break;
      var name = dec.decode(h.subarray(0, 100)).replace(/\0.*$/, ''), prefix = dec.decode(h.subarray(345, 500)).replace(/\0.*$/, '');
      var size = parseInt(dec.decode(h.subarray(124, 136)).replace(/\0.*$/, '').trim() || '0', 8), type = String.fromCharCode(h[156] || 48);
      var body = data.subarray(o + 512, o + 512 + size);
      if (type === 'L') longName = dec.decode(body).replace(/\0.*$/, '');
      else if (type === '0' || type === '\0' || type === '7') {
        var sp = safePath(longName || (prefix ? prefix + '/' + name : name));
        if (sp.unsafe || !sp.path) skipped++; else files.push({ path: sp.path, data: body.slice() });
        longName = null;
      } else longName = null;
      o += 512 + Math.ceil(size / 512) * 512;
      if (files.length > LIMITS.files) throw new Error('This archive has too many files to open safely.');
    }
    if (skipped) notes.push(skipped + ' item(s) with unsafe paths were skipped.');
    return { files: files, notes: notes };
  }

  /** Build an archive from [{path, data}] in zip, 7z, tar or tgz. */
  function pack(files, target, name, opts) {
    opts = opts || {};
    if (!files.length) return Promise.reject(new Error('There are no files to put in the archive.'));
    var base = FC.baseName(name || 'files');
    if (target === 'zip') {
      var o = {};
      files.forEach(function (f) { o[f.path] = [f.data, { level: /\.(jpe?g|png|gif|webp|avif|mp[34]|m4a|webm|mkv|mov|zip|7z|rar|gz|bz2|xz|docx|xlsx|pptx|odt|ods|epub|woff2?)$/i.test(f.path) ? 0 : 6 }]; });
      return Promise.resolve({ name: base + '.zip', blob: new Blob([fflate.zipSync(o)], { type: 'application/zip' }) });
    }
    if (target === 'tgz' || target === 'tar') {
      var tar = writeTar(files);
      return Promise.resolve(target === 'tar' ? { name: base + '.tar', blob: new Blob([tar], { type: 'application/x-tar' }) } : { name: base + '.tar.gz', blob: new Blob([fflate.gzipSync(tar, { level: 6 })], { type: 'application/gzip' }) });
    }
    if (target === '7z') {
      return lib().then(function (m) {
        return m.Archive.write({ files: files.map(function (f) { return { file: new File([f.data], f.path.split('/').pop()), pathname: f.path }; }), outputFileName: base + '.7z', compression: m.ArchiveCompression.NONE, format: m.ArchiveFormat.SEVEN_ZIP, passphrase: opts.outPassword || null });
      }).then(function (f) { return { name: base + '.7z', blob: new Blob([f], { type: 'application/x-7z-compressed' }) }; });
    }
    return Promise.reject(new Error('Cannot create ' + FC.label(target) + ' archives.'));
  }
  function writeTar(files) {
    var enc = new TextEncoder(), chunks = [], now = Math.floor(Date.now() / 1000);
    function oct(n, len) { var s = n.toString(8); while (s.length < len - 1) s = '0' + s; return s + '\0'; }
    function header(name, size, type) {
      var h = new Uint8Array(512), nb = enc.encode(name), put = function (s, at) { h.set(typeof s === 'string' ? enc.encode(s) : s, at); };
      if (nb.length > 100) {
        // GNU long name entry first
        var body = enc.encode(name + '\0');
        chunks.push(header('././@LongLink', body.length, 'L'), padTo512(body));
        nb = nb.subarray(0, 100);
      }
      put(nb, 0); put(oct(type === '5' ? 493 : 420, 8), 100); put(oct(0, 8), 108); put(oct(0, 8), 116); put(oct(size, 12), 124); put(oct(now, 12), 136);
      put('        ', 148); h[156] = type.charCodeAt(0); put('ustar\0', 257); put('00', 263);
      var sum = 0; for (var i = 0; i < 512; i++) sum += h[i];
      put(oct(sum, 7) + ' ', 148);
      return h;
    }
    function padTo512(b) { var n = Math.ceil(b.length / 512) * 512, o = new Uint8Array(n); o.set(b); return o; }
    files.forEach(function (f) { chunks.push(header(f.path, f.data.length, '0'), padTo512(f.data)); });
    chunks.push(new Uint8Array(1024));
    return _.concat(chunks);
  }

  var MIME = { pdf: 'application/pdf', txt: 'text/plain', html: 'text/html', json: 'application/json', xml: 'application/xml', csv: 'text/csv', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', mp4: 'video/mp4' };
  function convert(file, info, target, opts) {
    return readArchive(file, info, opts).then(function (r) {
      if (!r.files.length) throw new Error('This archive is empty.');
      var total = r.files.reduce(function (a, f) { return a + f.data.length; }, 0);
      var summary = r.files.length + ' file' + (r.files.length > 1 ? 's' : '') + ', ' + (total < 1024 ? total + ' bytes' : total < 1048576 ? (total / 1024).toFixed(1) + ' KB' : (total / 1048576).toFixed(1) + ' MB') + ' in total';
      if (target === 'extract') {
        return r.files.map(function (f, i) {
          var ext = (/\.([a-z0-9]+)$/i.exec(f.path) || [])[1] || '';
          return { name: f.path, blob: new Blob([f.data], { type: MIME[ext.toLowerCase()] || 'application/octet-stream' }), note: i === 0 ? (summary + '. ' + r.notes.join(' ')).trim() : '', path: f.path };
        });
      }
      return pack(r.files, target, file.name, opts).then(function (o) { o.note = (summary + '. ' + r.notes.join(' ')).trim(); return [o]; });
    });
  }

  FC.engines.archive = { convert: convert, pack: pack, readArchive: readArchive, safePath: safePath, LIMITS: LIMITS, writeTar: writeTar };
})(typeof self !== 'undefined' ? self : this);
