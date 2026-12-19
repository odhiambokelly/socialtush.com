/* SocialTush SEO checklist: saves ticks in this browser only. */
(function () {
  var KEY = 'st-seo-checklist-v1';
  var boxes = Array.prototype.slice.call(document.querySelectorAll('input[data-ck]'));
  var status = document.getElementById('ck-status');
  var state = {};
  try { state = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { state = {}; }
  boxes.forEach(function (b) { b.checked = !!state[b.getAttribute('data-ck')]; });
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); status.textContent = ''; }
    catch (e) { status.textContent = 'Your browser is not allowing this page to save ticks (private mode?). They will be lost when you leave.'; }
  }
  function draw() {
    var lists = {}, done = 0;
    boxes.forEach(function (b) {
      var k = b.getAttribute('data-ck').split('/')[0];
      lists[k] = lists[k] || [0, 0]; lists[k][1]++;
      if (b.checked) { lists[k][0]++; done++; }
      b.closest('.ck-item').classList.toggle('done', b.checked);
    });
    Object.keys(lists).forEach(function (k) {
      document.querySelectorAll('[data-prog="' + k + '"]').forEach(function (el) { el.textContent = lists[k][0] + '/' + lists[k][1]; });
      var bar = document.querySelector('[data-bar="' + k + '"]');
      if (bar) bar.style.width = (lists[k][0] / lists[k][1] * 100).toFixed(0) + '%';
    });
    document.getElementById('ck-total').textContent = Math.round(done / (boxes.length || 1) * 100) + '%';
  }
  boxes.forEach(function (b) { b.addEventListener('change', function () { state[b.getAttribute('data-ck')] = b.checked || undefined; save(); draw(); }); });
  document.getElementById('ck-reset').addEventListener('click', function () {
    if (!boxes.some(function (b) { return b.checked; })) return;
    state = {}; boxes.forEach(function (b) { b.checked = false; }); save(); draw();
    status.textContent = 'All ticks cleared.';
  });
  document.getElementById('ck-print').addEventListener('click', function () { window.print(); });
  draw();
})();
