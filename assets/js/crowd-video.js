/* About page: silent looping crowd video. Loads near the screen, pauses off screen, stays a still picture with reduced motion or data saver. */
(function () {
  var v = document.querySelector('video[data-crowd]'), b = document.querySelector('[data-crowd-toggle]');
  if (!v || !b) return;
  var c = navigator.connection, want = !(matchMedia('(prefers-reduced-motion: reduce)').matches || (c && c.saveData)), seen = false;
  function label() { var p = v.paused; b.setAttribute('aria-label', p ? 'Play video' : 'Pause video'); b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="' + (p ? 'M8 5v14l11-7z' : 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z') + '"/></svg>'; }
  function sync() { if (want && seen) { var p = v.play(); if (p) p.catch(label); } else v.pause(); }
  v.muted = true; b.hidden = false; b.style.display = 'grid'; label();
  v.addEventListener('play', label); v.addEventListener('pause', label);
  b.addEventListener('click', function () { want = v.paused; seen = true; sync(); });
  if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { seen = e[e.length - 1].isIntersecting; sync(); }, { rootMargin: '150px' }).observe(v);
  else { seen = true; sync(); }
})();
