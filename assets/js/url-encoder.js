/* SocialTush URL Encoder & Decoder. Runs in the browser only. */
(function () {
  'use strict';
  var $ = TL.$;
  var inp = $('ue-in'), out = $('ue-out'), st = $('ue-status'), scope = $('ue-scope'), plus = $('ue-plus'), live = $('ue-live');
  var mode = 'encode';

  function encode(t, how, spacePlus) {
    var r;
    if (how === 'full') r = encodeURI(t);
    else if (how === 'form') { r = encodeURIComponent(t).replace(/[!'()*]/g, function (c) { return '%' + c.charCodeAt(0).toString(16).toUpperCase(); }); }
    else r = encodeURIComponent(t);
    if (spacePlus) r = r.replace(/%20/g, '+');
    return r;
  }
  function decode(t, how, spacePlus) {
    if (spacePlus) t = t.replace(/\+/g, ' ');
    try { return how === 'full' ? decodeURI(t) : decodeURIComponent(t); }
    catch (e) { throw new Error('This text contains a broken % sequence (a % must be followed by two hex digits that form valid UTF-8). Check for a stray % sign.'); }
  }
  function run() {
    var t = inp.value;
    if (!t) { out.value = ''; TL.say(st, ''); return; }
    try {
      out.value = mode === 'encode' ? encode(t, scope.value, plus.checked) : decode(t, scope.value, plus.checked);
      TL.say(st, mode === 'encode' ? 'Encoded.' : 'Decoded.', 'ok');
      parseUrl(mode === 'encode' ? t : out.value);
    } catch (e) { out.value = ''; TL.say(st, e.message, 'bad'); }
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function parseUrl(t) {
    var box = $('ue-parts'), u;
    try { u = new URL(t.trim()); } catch (e) { box.innerHTML = '<p class="f-hint" style="margin:0">Enter a full web address (starting with http:// or https://) to see its parts here.</p>'; return; }
    var rows = [['Protocol', u.protocol], ['Host', u.host], ['Path', decodeSafe(u.pathname)], ['Hash', decodeSafe(u.hash)]];
    var html = '<table class="ue-table"><tbody>' + rows.filter(function (r) { return r[1]; }).map(function (r) { return '<tr><th>' + r[0] + '</th><td class="tl-mono">' + esc(r[1]) + '</td></tr>'; }).join('');
    var qp = [];
    u.searchParams.forEach(function (v, k) { qp.push('<tr><th class="tl-mono">' + esc(k) + '</th><td class="tl-mono">' + esc(v) + '</td></tr>'); });
    html += '</tbody></table>';
    if (qp.length) html += '<h3 style="font-size:1rem;margin:1rem 0 .4rem">Query parameters (' + qp.length + ')</h3><table class="ue-table"><tbody>' + qp.join('') + '</tbody></table>';
    box.innerHTML = html;
  }
  function decodeSafe(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
  function setMode(m) {
    mode = m;
    document.querySelectorAll('#ue-mode [role=tab]').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.tab === m)); });
    $('ue-in-label').textContent = m === 'encode' ? 'Text or URL to encode' : 'Encoded text or URL to decode';
    $('ue-run').textContent = m === 'encode' ? 'Encode' : 'Decode';
    run();
  }
  TL.tabs($('ue-mode'), setMode);
  $('ue-run').addEventListener('click', run);
  inp.addEventListener('input', function () { if (live.checked) run(); });
  scope.addEventListener('change', run); plus.addEventListener('change', run);
  $('ue-swap').addEventListener('click', function () { inp.value = out.value; setMode(mode === 'encode' ? 'decode' : 'encode'); });
  $('ue-copy').addEventListener('click', function () { TL.copy(out.value, st); });
  $('ue-clear').addEventListener('click', function () { inp.value = ''; out.value = ''; TL.say(st, ''); parseUrl(''); inp.focus(); });
  parseUrl('');
  window.UE = { encode: encode, decode: decode };
})();
