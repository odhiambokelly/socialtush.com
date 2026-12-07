/* Shared helpers for SocialTush free tools. Everything runs in the browser; nothing is uploaded. */
(function (root) {
  'use strict';
  var scripts = {};
  var TL = {
    $: function (id) { return document.getElementById(id); },
    say: function (el, msg, cls) { if (!el) return; el.textContent = msg || ''; el.className = 'tl-status' + (cls ? ' ' + cls : ''); },
    copy: function (text, statusEl) {
      if (!text) { TL.say(statusEl, 'Nothing to copy yet.', 'bad'); return Promise.resolve(false); }
      var done = function () { TL.say(statusEl, 'Copied to clipboard.', 'ok'); return true; };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(done, function () { return TL.copyFallback(text) ? done() : (TL.say(statusEl, 'Copy failed. Select the text and press Ctrl+C.', 'bad'), false); });
      }
      return Promise.resolve(TL.copyFallback(text) ? done() : false);
    },
    copyFallback: function (text) {
      var ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta); return ok;
    },
    download: function (data, name, mime) {
      var blob = data instanceof Blob ? data : new Blob([data], { type: mime || 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    },
    bytes: function (n) {
      if (n < 1024) return n + ' B';
      if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
      return (n / 1048576).toFixed(2) + ' MB';
    },
    utf8Len: function (s) { return new TextEncoder().encode(s).length; },
    loadScript: function (path, globalName) {
      if (globalName && root[globalName]) return Promise.resolve(root[globalName]);
      if (!scripts[path]) {
        scripts[path] = new Promise(function (resolve, reject) {
          var s = document.createElement('script'); s.src = path; s.async = true;
          s.onload = function () { resolve(globalName ? root[globalName] : true); };
          s.onerror = function () { delete scripts[path]; reject(new Error('A component could not be downloaded. Check your connection and try again.')); };
          document.head.appendChild(s);
        });
      }
      return scripts[path].then(function () {
        if (globalName && !root[globalName]) throw new Error('A component failed to start. Refresh the page and try again.');
        return globalName ? root[globalName] : true;
      });
    },
    /** Wire a drop zone + hidden file input. onFiles receives an array of File objects. */
    dropzone: function (zone, input, onFiles) {
      zone.addEventListener('click', function (e) { if (e.target !== input) input.click(); });
      zone.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
      ['dragenter', 'dragover'].forEach(function (ev) { zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.add('over'); }); });
      ['dragleave', 'drop'].forEach(function (ev) { zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.remove('over'); }); });
      zone.addEventListener('drop', function (e) { var f = Array.prototype.slice.call(e.dataTransfer.files || []); if (f.length) onFiles(f); });
      input.addEventListener('change', function () { var f = Array.prototype.slice.call(input.files || []); if (f.length) onFiles(f); input.value = ''; });
    },
    tabs: function (container, onChange) {
      var btns = container.querySelectorAll('[role=tab]');
      btns.forEach(function (b) {
        b.addEventListener('click', function () {
          btns.forEach(function (x) { x.setAttribute('aria-selected', String(x === b)); });
          onChange(b.dataset.tab);
        });
      });
    }
  };
  root.TL = TL;
})(window);
