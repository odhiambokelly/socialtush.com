/* Runs the SocialTush humanizer engine off the main thread so long documents never freeze the page.
   Text is processed in memory only and discarded when the result is sent back. */
importScripts('humanizer-core.js?v=1');
function pairedDiff(a, b) {
  var pa = a.split(/\n{2,}/), pb = b.split(/\n{2,}/);
  if (pa.length !== pb.length) return a.length + b.length < 30000 ? STHumanizer.diff(a, b) : null;
  var out = [];
  pa.forEach(function (p, i) { if (i) out.push({ t: 'eq', v: '\n\n' }); out = out.concat(p === pb[i] ? [{ t: 'eq', v: p }] : STHumanizer.diff(p, pb[i])); });
  return out;
}
self.onmessage = function (e) {
  var d = e.data || {};
  try {
    var r = STHumanizer.process(d.text, d.opts || {});
    if (r.ok && r.text && (d.opts || {}).op === 'humanize') r.diff = pairedDiff(d.text, r.text);
    self.postMessage({ id: d.id, result: r });
  } catch (err) {
    self.postMessage({ id: d.id, error: 'The engine hit an unexpected problem (' + (err && err.message || err) + '). Your text was not changed.' });
  }
};
