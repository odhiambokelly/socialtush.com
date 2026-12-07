/* SocialTush Base64 Encoder & Decoder. Text and files are processed in the browser only. */
(function () {
  'use strict';
  var $ = TL.$;
  var inp = $('b64-in'), out = $('b64-out'), st = $('b64-status'), urlSafe = $('b64-urlsafe'), live = $('b64-live');
  var fst = $('b64-fstatus'), fout = $('b64-fout');
  var mode = 'encode', lastFile = null;

  function bytesToB64(bytes) {
    var bin = '', CH = 0x8000;
    for (var i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(bin);
  }
  function b64ToBytes(b64) {
    var clean = b64.replace(/^data:[^,]*,/, '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) throw new Error('This is not valid Base64: it contains characters other than A–Z, a–z, 0–9, +, / and =.');
    while (clean.length % 4) clean += '=';
    var bin = atob(clean), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  function encodeText(t, safe) {
    var s = bytesToB64(new TextEncoder().encode(t));
    return safe ? s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : s;
  }
  function decodeText(s) {
    var bytes = b64ToBytes(s);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch (e) { throw new Error('Decoded fine, but the result is binary data, not text. Use the File tab to save it as a file.'); }
  }
  function run() {
    var t = inp.value;
    if (!t) { out.value = ''; TL.say(st, ''); return; }
    try {
      out.value = mode === 'encode' ? encodeText(t, urlSafe.checked) : decodeText(t);
      TL.say(st, (mode === 'encode' ? 'Encoded ' : 'Decoded ') + TL.bytes(TL.utf8Len(t)) + ' → ' + TL.bytes(TL.utf8Len(out.value)) + '.', 'ok');
    } catch (e) { out.value = ''; TL.say(st, e.message, 'bad'); }
  }
  function setMode(m) {
    mode = m;
    document.querySelectorAll('#b64-mode [role=tab]').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.tab === m)); });
    $('b64-in-label').textContent = m === 'encode' ? 'Text to encode' : 'Base64 to decode';
    $('b64-out-label').textContent = m === 'encode' ? 'Base64 result' : 'Decoded text';
    $('b64-run').textContent = m === 'encode' ? 'Encode' : 'Decode';
    run();
  }
  TL.tabs($('b64-mode'), setMode);
  $('b64-run').addEventListener('click', run);
  inp.addEventListener('input', function () { if (live.checked) run(); });
  urlSafe.addEventListener('change', run);
  $('b64-swap').addEventListener('click', function () { inp.value = out.value; setMode(mode === 'encode' ? 'decode' : 'encode'); });
  $('b64-copy').addEventListener('click', function () { TL.copy(out.value, st); });
  $('b64-clear').addEventListener('click', function () { inp.value = ''; out.value = ''; TL.say(st, ''); inp.focus(); });

  // ---- Files
  TL.dropzone($('b64-drop'), $('b64-file'), function (files) {
    var f = files[0]; lastFile = f;
    if (f.size > 50 * 1048576) return TL.say(fst, 'Please choose a file under 50 MB.', 'bad');
    f.arrayBuffer().then(function (buf) {
      var b = bytesToB64(new Uint8Array(buf));
      fout.value = $('b64-datauri').checked ? 'data:' + (f.type || 'application/octet-stream') + ';base64,' + b : b;
      TL.say(fst, f.name + ' (' + TL.bytes(f.size) + ') encoded to ' + TL.bytes(fout.value.length) + ' of Base64.', 'ok');
    });
  });
  $('b64-datauri').addEventListener('change', function () {
    if (!fout.value) return;
    var raw = fout.value.replace(/^data:[^,]*,/, '');
    fout.value = this.checked ? 'data:' + ((lastFile && lastFile.type) || 'application/octet-stream') + ';base64,' + raw : raw;
  });
  $('b64-fcopy').addEventListener('click', function () { TL.copy(fout.value, fst); });
  $('b64-fsave').addEventListener('click', function () {
    var t = fout.value.trim();
    if (!t) return TL.say(fst, 'Paste Base64 (or a data: URI) in the box first.', 'bad');
    try {
      var m = t.match(/^data:([^;,]+)/), mime = m ? m[1] : 'application/octet-stream';
      var bytes = b64ToBytes(t), name = $('b64-fname').value.trim() || ('decoded' + guessExt(mime, bytes));
      TL.download(new Blob([bytes], { type: mime }), name);
      TL.say(fst, 'Saved ' + name + ' (' + TL.bytes(bytes.length) + ').', 'ok');
    } catch (e) { TL.say(fst, e.message, 'bad'); }
  });
  function guessExt(mime, b) {
    var map = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'application/pdf': '.pdf', 'image/svg+xml': '.svg', 'text/plain': '.txt', 'application/zip': '.zip' };
    if (map[mime]) return map[mime];
    if (b[0] === 0x89 && b[1] === 0x50) return '.png';
    if (b[0] === 0xFF && b[1] === 0xD8) return '.jpg';
    if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return '.pdf';
    if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return '.gif';
    if (b[0] === 0x50 && b[1] === 0x4B) return '.zip';
    return '.bin';
  }
  $('b64-fclear').addEventListener('click', function () { fout.value = ''; lastFile = null; TL.say(fst, ''); });
  window.B64 = { encodeText: encodeText, decodeText: decodeText };
})();
