/* SocialTush seasonal falling stars: a self-contained, decorative overlay (no text).
 * Shown only from 4 December 2026 to the end of 10 January 2027 (UTC); from 11 January 2027 it does nothing,
 * so it switches itself off without removing any code. Styles: assets/css/falling-stars.css. */
(function () {
  'use strict';
  var START = Date.UTC(2026, 11, 4);  // 2026-12-04 00:00 UTC
  var END = Date.UTC(2027, 0, 11);    // 2027-01-11 00:00 UTC (first moment it is off)
  var COUNT = 28;

  function isActive(now) { var t = +(now || new Date()); return t >= START && t < END; }

  // Exposed only so the date window can be checked in tests.
  window.SocialTushFallingStars = { isActive: isActive, start: new Date(START), end: new Date(END) };

  if (!isActive()) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (document.querySelector('.st-stars')) return; // mount once

  // Load the stylesheet that sits next to this script (works from any page depth).
  var me = document.currentScript && document.currentScript.src;
  var cssHref = me ? me.replace(/js\/falling-stars\.js(\?.*)?$/, 'css/falling-stars.css?v=1') : '/assets/css/falling-stars.css?v=1';

  // Small deterministic generator so the layout looks organic but stays the same on every page.
  var seed = 20261204;
  function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
  function between(a, b) { return a + (b - a) * rnd(); }

  var NS = 'http://www.w3.org/2000/svg';
  var PATHS = [
    'M12 0C13 8 16 11 24 12C16 13 13 16 12 24C11 16 8 13 0 12C8 11 11 8 12 0Z',                         // 4-point
    'M12 1.5l3.09 6.26 6.91 1-5 4.87 1.18 6.88L12 17.27 5.82 20.5 7 13.63 2 8.76l6.91-1z'                 // 5-point
  ];

  function mount() {
    var link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = cssHref;
    document.head.appendChild(link);

    var layer = document.createElement('div');
    layer.className = 'st-stars';
    layer.setAttribute('aria-hidden', 'true');
    layer.setAttribute('role', 'presentation');

    for (var i = 0; i < COUNT; i++) {
      var star = document.createElement('span');
      star.className = 'st-star st-c' + (i % 5);
      // Spread stars across the width in lanes, with a little jitter.
      var x = ((i * 37) % COUNT) / COUNT * 100 + between(0, 100 / COUNT);
      var dur = between(9, 16);
      star.style.cssText =
        '--x:' + x.toFixed(2) + '%;' +
        '--size:' + Math.round(between(10, 22)) + 'px;' +
        '--dur:' + dur.toFixed(2) + 's;' +
        '--delay:' + (-between(0, dur)).toFixed(2) + 's;' +   // staggered: each star starts at a different point of its fall
        '--drift:' + Math.round(between(-30, 30)) + 'px;' +
        '--spin:' + Math.round(between(-200, 200)) + 'deg;' +
        '--alpha:' + between(0.7, 0.95).toFixed(2) + ';';
      var svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('focusable', 'false');
      var path = document.createElementNS(NS, 'path');
      path.setAttribute('d', PATHS[i % 3 === 0 ? 1 : 0]);
      svg.appendChild(path);
      star.appendChild(svg);
      layer.appendChild(star);
    }
    document.body.appendChild(layer);

    // If the visitor turns on "reduce motion" while the page is open, remove the stars.
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      var off = function (e) { if (e.matches && layer.parentNode) layer.parentNode.removeChild(layer); };
      if (mq.addEventListener) mq.addEventListener('change', off); else if (mq.addListener) mq.addListener(off);
    }
  }

  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
