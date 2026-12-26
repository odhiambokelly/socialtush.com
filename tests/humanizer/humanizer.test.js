// Automated tests for the AI Humanizer & Summarizer engine. Run: node --test tests/humanizer/
const test = require('node:test');
const assert = require('node:assert');
const H = require('../../assets/js/humanizer-core.js');
const F = require('./fixtures.js');
const STYLES = H.STYLES, STRENGTHS = H.STRENGTHS;
const hard = (r) => r.checks.filter((c) => !c.pass && /numbers|Names|Links|Headings|empty/.test(c.name));
function okHumanize(text, style, strength) {
  const t0 = Date.now(); const r = H.humanize(text, { style, strength }); const ms = Date.now() - t0;
  assert.ok(r.ok, style + '/' + strength + ' not ok: ' + (r.error || r.messages.join(' ')));
  assert.notStrictEqual(r.status, 'failed', style + '/' + strength + ' failed: ' + JSON.stringify(r.checks.filter((c) => !c.pass)));
  assert.deepStrictEqual(hard(r), [], 'hard checks failed for ' + style + '/' + strength);
  assert.ok(r.text.trim().length > 0);
  return Object.assign(r, { ms });
}

test('1. short paragraph: every style and strength works, wording actually changes', () => {
  for (const s of STYLES) for (const g of STRENGTHS) {
    const r = okHumanize(F.short, s, g);
    assert.notStrictEqual(r.text, F.short, s + '/' + g + ' returned the input unchanged');
    assert.ok(!/it is important to note/i.test(r.text), 'cliche kept in ' + s);
  }
});

test('2. 500-word article: strong rewrite changes enough and removes robotic patterns', () => {
  assert.ok(F.a500.split(/\s+/).length >= 450);
  const r = okHumanize(F.a500, 'natural', 'strong');
  assert.strictEqual(r.status, 'success');
  assert.ok(r.changedPercent >= 10, 'changed only ' + r.changedPercent + '%');
  assert.ok((r.text.match(/\bMoreover\b|\bFurthermore\b|\bAdditionally\b/g) || []).length < (F.a500.match(/\bMoreover\b|\bFurthermore\b|\bAdditionally\b/g) || []).length / 2);
  assert.ok(r.after.cliches < r.before.cliches);
});

test('3. 1,000-word article: all styles, medium strength, under 2 seconds each', () => {
  assert.ok(F.a1000.split(/\s+/).length >= 900);
  for (const s of STYLES) { const r = okHumanize(F.a1000, s, 'medium'); assert.ok(r.ms < 2000, s + ' took ' + r.ms + 'ms'); assert.ok(r.changedPercent > 4, s + ' changed ' + r.changedPercent + '%'); }
});

test('4. long document (~8,000 words): humanize and summarize complete with checks passing', () => {
  const n = F.long.split(/\s+/).length; assert.ok(n > 7000, 'long doc only ' + n + ' words');
  const r = okHumanize(F.long, 'professional', 'strong');
  assert.ok(r.ms < 15000, 'took ' + r.ms + 'ms');
  const s = H.summarize(F.long, { length: 'medium', format: 'paragraph' });
  assert.ok(s.ok, s.error); assert.ok(s.text.split(/\s+/).length < n / 3);
});

test('5. academic writing: formal voice, citations and figures untouched, no contractions added', () => {
  const r = okHumanize(F.academic, 'academic', 'strong');
  ['(Smith, 2019)', '412', '9', '12%', 'January 2022', 'June 2023'].forEach((x) => assert.ok(r.text.includes(x), 'lost ' + x));
  assert.ok(!/\b\w+n't\b|\bit's\b/i.test(r.text), 'contraction in academic output');
  assert.ok(/consider/.test(r.text) && !/take into consideration/.test(r.text));
});

test('6. professional writing: concise and formal, names and dates kept', () => {
  const r = okHumanize(F.professional, 'professional', 'medium');
  ['14 November 2026', '85%', 'Maria Lopez'].forEach((x) => assert.ok(r.text.includes(x), 'lost ' + x));
  assert.ok(!/due to the fact that|at this point in time|in order to/i.test(r.text));
  assert.ok(!/don't/.test(r.text));
});

test('7. conversational writing: relaxed voice with contractions', () => {
  const r = okHumanize(F.conversational, 'conversational', 'medium');
  assert.ok(/don't|you're|it's/i.test(r.text), r.text);
  assert.ok(r.text.includes('Main Street'));
});

test('8. numbers, names and dates are never lost or altered', () => {
  for (const s of STYLES) for (const g of STRENGTHS) {
    const r = okHumanize(F.entities, s, g);
    ['3 March 2025', 'Amina Okafor', 'Lagos', '$2.4 million', '$3.1 million', '29%', '7', 'Nairobi', 'Accra', 'London', 'James Carter', '€450,000', '2026',
      'https://example.org/report-2025', 'investors@example.org'].forEach((x) => assert.ok(r.text.includes(x), s + '/' + g + ' lost "' + x + '"'));
  }
});

test('9. headings and bullet points keep their structure', () => {
  const r = okHumanize(F.formatted, 'natural', 'strong');
  assert.ok(r.text.startsWith('# Getting Started With Email Marketing'));
  assert.ok(r.text.includes('## Key steps'));
  assert.strictEqual((r.text.match(/^- /gm) || []).length, 3);
  assert.strictEqual((r.text.match(/^\d\. /gm) || []).length, 2);
  assert.ok(!/in order to|Utilize/.test(r.text));
});

test('10. grammatical mistakes are corrected', () => {
  const r = okHumanize(F.grammar, 'natural', 'medium');
  ['There are many', "don't", 'the rules', 'We were', 'until', 'a lot of', 'Regardless', 'should have'].forEach((x) => assert.ok(r.text.includes(x), 'not fixed: ' + x + ' -> ' + r.text));
  assert.ok(!/the the|alot|untill| ,/.test(r.text));
});

test('11. other languages: language kept, honest partial status, summaries work', () => {
  for (const [k, code] of [['spanish', 'es'], ['french', 'fr'], ['german', 'de'], ['swahili', 'sw']]) {
    const r = H.humanize(F[k], { style: 'natural', strength: 'strong' });
    assert.strictEqual(r.language.code, code, k + ' detected as ' + r.language.code);
    assert.strictEqual(r.status, 'partial'); assert.ok(r.messages.join(' ').includes('English only'));
    assert.ok(!/\b(the|and|because)\b/.test(r.text), 'English words added to ' + k);
    const s = H.summarize(F[k], { length: 'short', format: 'bullets' });
    assert.ok(s.ok, k + ' summary: ' + s.error);
  }
});

test('12. empty input is refused with a clear message', () => {
  for (const t of ['', '   ', '\n\n']) { const r = H.humanize(t, {}); assert.strictEqual(r.ok, false); assert.match(r.error, /enter some text/i); }
  assert.strictEqual(H.summarize('', {}).ok, false);
});

test('13. invalid input is refused (symbols, binary, too short, not a string)', () => {
  assert.match(H.humanize('$$$ %%% ### 12345 !!!! ?????', {}).error, /does not look like written text/);
  assert.match(H.humanize('Hello\u0000world this is binary', {}).error, /binary/);
  assert.match(H.humanize('Hi there', {}).error, /at least 3 words/);
  assert.strictEqual(H.humanize(null, {}).ok, false);
  assert.match(H.summarize('One sentence only here. And another one here.', {}).error, /too short to summarize/);
});

test('14. very long input above the limit is refused, not truncated silently', () => {
  const huge = F.long + '\n\n' + F.long + '\n\n' + F.long;
  const r = H.humanize(huge, {}); assert.strictEqual(r.ok, false); assert.match(r.error, /too long/);
});

test('15. repeated processing stays safe: entities intact and no degradation', () => {
  let t = F.entities;
  for (let i = 0; i < 4; i++) { const r = okHumanize(t, 'natural', 'strong'); t = r.text; }
  ['$2.4 million', 'James Carter', 'https://example.org/report-2025'].forEach((x) => assert.ok(t.includes(x)));
  assert.ok(!/(\b\w+\b)( \1\b){2,}/.test(t), 'repeated words after several passes');
});

test('summarizer: lengths, formats and nothing invented', () => {
  const src = F.a1000.replace(/\s+/g, ' ');
  const lens = {};
  for (const length of ['short', 'medium', 'detailed']) for (const format of ['paragraph', 'bullets', 'points', 'takeaways']) {
    const s = H.summarize(F.a1000, { length, format });
    assert.ok(s.ok, length + '/' + format + ': ' + s.error);
    assert.ok(s.checks.every((c) => c.pass));
    const pieces = s.text.split('\n').filter((l) => l && l !== 'Key takeaways:').map((l) => l.replace(/^(?:• |\d+\. )/, ''));
    if (format !== 'paragraph') pieces.forEach((p) => assert.ok(src.includes(p.slice(1, 60)), 'invented: ' + p));
    if (format === 'bullets') assert.ok(s.text.split('\n').every((l) => l.startsWith('• ')));
    if (format === 'points') assert.ok(/^1\. /.test(s.text));
    if (format === 'takeaways') assert.ok(s.text.startsWith('Key takeaways:'));
    if (format === 'paragraph') lens[length] = s.text.split(/\s+/).length;
  }
  assert.ok(lens.short < lens.medium && lens.medium < lens.detailed, JSON.stringify(lens));
});

test('humanize and summarize give different, meaningful results; combined modes work', () => {
  const h = H.process(F.a500, { op: 'humanize', style: 'natural', strength: 'medium' });
  const s = H.process(F.a500, { op: 'summarize', length: 'short', format: 'paragraph' });
  assert.ok(h.ok && s.ok); assert.notStrictEqual(h.text, s.text);
  assert.ok(s.text.split(/\s+/).length < h.text.split(/\s+/).length / 2);
  const hs = H.process(F.a500, { op: 'humanize_summarize', style: 'natural', strength: 'medium', length: 'short', format: 'bullets' });
  assert.ok(hs.ok, hs.error); assert.ok(hs.text.startsWith('• ')); assert.ok(!/it is important to note/i.test(hs.text));
  const sh = H.process(F.a500, { op: 'summarize_humanize', style: 'conversational', strength: 'medium', length: 'medium', format: 'paragraph' });
  assert.ok(sh.ok, sh.error); assert.ok(sh.text.split(/\s+/).length < F.a500.split(/\s+/).length);
});

test('honest results: already-natural text is not claimed as a big rewrite', () => {
  const natural = 'We opened the shop in May. Most of our customers live nearby, and many walk in on their way to work. On busy days we bake twice.';
  const r = H.humanize(natural, { style: 'natural', strength: 'strong' });
  assert.ok(r.ok); assert.ok(['unchanged', 'partial', 'success'].includes(r.status));
  if (r.changedPercent < 8) assert.notStrictEqual(r.status, 'success');
});

test('diff marks insertions and deletions', () => {
  const d = H.diff('the cat sat', 'the dog sat');
  assert.ok(d.some((x) => x.t === 'del' && x.v.includes('cat')) && d.some((x) => x.t === 'ins' && x.v.includes('dog')));
});
