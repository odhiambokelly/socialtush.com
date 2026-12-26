// node tests/ytseo/core.test.js : checks real generator output against YouTube limits and the no-invention rules.
const Y = require('../../assets/js/yt-seo-core.js');
let pass = 0, fail = 0;
function ok(c, m) { if (c) pass++; else { fail++; console.log('FAIL', m); } }
const cases = [
  { topic: 'How to start a vegetable garden on a balcony', keyword: 'balcony garden', category: 'Howto & Style', audience: 'beginners', language: 'en', channel: 'Simple gardening tutorials.', timestamps: '0:00 Intro\n0:45 Choosing containers\n3:10 Soil and compost\n6:30 What to plant first' },
  { topic: 'Elden Ring boss fight Malenia', keyword: 'Malenia guide', category: 'Gaming', language: 'en' },
  { topic: 'iPhone 16 battery saving settings', keyword: 'iPhone battery', category: 'Science & Technology', audience: 'iPhone owners', language: 'en' },
  { topic: 'Learn Python lists', keyword: 'learn python', category: 'Education', audience: 'students', language: 'en' },
  { topic: 'Easy chicken curry', keyword: 'chicken curry recipe', category: 'Food & Cooking', audience: 'busy families', language: 'en' },
  { topic: 'Budget travel tips for Tokyo', keyword: 'Tokyo travel', category: 'Travel & Events', language: 'en' },
  { topic: 'cómo hacer pan casero', keyword: 'pan casero', category: 'Food & Cooking', audience: 'principiantes', language: 'es' },
  { topic: 'Réparer un vélo', keyword: 'réparation vélo', category: 'Autos & Vehicles', audience: 'débutants', language: 'fr' },
  { topic: 'Como economizar dinheiro', keyword: 'economizar dinheiro', category: 'Business & Finance', audience: 'jovens', language: 'pt' },
  { topic: 'Full body workout at home', keyword: 'home workout', category: 'Health & Fitness', audience: '', language: 'en', timestamps: '0:00 Warm up\n2:00 Squats\n1:00:05 Cool down' },
];
for (const c of cases) {
  const r = Y.generate(c), tag = c.topic;
  ok(r.ok, tag + ' ok');
  ok(r.titles.length === 5, tag + ' five titles');
  ok(new Set(r.titles.map(t => t.text.toLowerCase())).size === 5, tag + ' titles distinct');
  r.titles.forEach(t => {
    ok(t.length <= 100, tag + ' title <=100: ' + t.text);
    ok(t.text.toLowerCase().includes(c.keyword.toLowerCase()), tag + ' keyword in title: ' + t.text);
    ok(!/\b(\w+) \1\b/i.test(t.text), tag + ' no doubled word: ' + t.text);
    ok(!/\s[|:]\S|\S\|/.test(t.text.replace(/ : /g, ' ')), tag + ' punctuation spacing: ' + t.text);
    ok(t.length === t.text.length, tag + ' counter matches');
  });
  const allowed = new Set(((c.topic + ' ' + c.keyword + ' ' + (c.audience || '') + ' ' + (c.channel || '') + ' ' + (c.timestamps || '')).match(/\d+/g) || []));
  const generated = r.titles.map(t => t.text).join(' ') + ' ' + r.description + ' ' + r.tags.join(' ') + ' ' + r.hashtags.join(' ') + ' ' + r.keywords.join(' ') + ' ' + r.ctas.join(' ');
  ((r.chapters.text || '').match(/\d+/g) || []).forEach(n => allowed.add(n)); // chapter times are the user's own, reformatted
  const nums = (generated.match(/\d+/g) || []).filter(n => !allowed.has(n));
  ok(nums.length === 0, tag + ' no invented numbers: ' + nums.join(','));
  ok(!/\b(million|views|ranked|#1|guaranteed|proven to|studies show)\b/i.test(generated), tag + ' no invented claims');
  ok(r.description.length <= 5000 && r.descriptionLength === r.description.length, tag + ' description limit');
  ok(r.description.slice(0, 150).toLowerCase().includes(c.keyword.toLowerCase()), tag + ' keyword before more');
  ok(r.tagsLength <= 500 && r.tags.join(',').length === r.tagsLength, tag + ' tags limit + counter');
  ok(r.tags.every(t => t === t.trim() && t.length > 1), tag + ' tags clean');
  ok(r.hashtags.length >= 3 && r.hashtags.length <= 15 && r.hashtags.every(h => /^#[\p{L}\p{N}]+$/u.test(h)), tag + ' hashtags valid: ' + r.hashtags.join(' '));
  ok(r.keywords.length >= 5 && r.keywords.every(k => k.includes(c.keyword.toLowerCase())), tag + ' keywords');
  ok(r.ctas.length === 5, tag + ' ctas');
  ok(r.checks.every(x => x.pass) || (c.timestamps && !r.chapters.valid), tag + ' checks pass: ' + r.checks.filter(x => !x.pass).map(x => x.name));
  if (!c.timestamps) { ok(!r.chapters.provided && !/\d+:\d\d/.test(r.description), tag + ' no timestamps invented'); }
}
// language output
ok(/^En este video/.test(Y.generate(cases[6]).description), 'Spanish description');
ok(/^Dans cette vidéo/.test(Y.generate(cases[7]).description), 'French description');
ok(/^Neste vídeo/.test(Y.generate(cases[8]).description), 'Portuguese description');
// chapters
const good = Y.chapters('0:00 Intro\n0:45 Containers\n3:10 Soil');
ok(good.valid && good.text === '0:00 Intro\n0:45 Containers\n3:10 Soil', 'valid chapters kept exactly');
const long = Y.chapters('0:00 A\n10:00 B\n1:02:03 C');
ok(long.valid && long.text.split('\n')[0] === '0:00:00 A' && long.text.includes('1:02:03 C'), 'hour format');
ok(Y.chapters('1:00 A\n2:00 B\n3:00 C').problems.some(p => /0:00/.test(p)), 'must start at 0:00');
ok(Y.chapters('0:00 A\n0:05 B\n1:00 C').problems.some(p => /10 seconds/.test(p)), '10 second minimum');
ok(Y.chapters('0:00 A\n1:00 B').problems.some(p => /at least 3/.test(p)), 'three chapters minimum');
ok(Y.chapters('0:00 A\n2:00 B\n1:00 C').problems.some(p => /not later/.test(p)), 'order');
ok(Y.chapters('0:00 A\nhello\n2:00 C').problems.some(p => /no timestamp/.test(p)), 'bad line reported');
ok(Y.chapters('0:00\n1:00 B\n2:00 C').problems.some(p => /no title/.test(p)), 'missing title reported');
ok(Y.chapters('0:00 A\n1:75 B\n2:00 C').items.length === 3, 'parses');
const r10 = Y.generate(cases[9]); ok(r10.chapters.provided && !r10.chapters.valid === false || r10.chapters.valid, 'workout chapters valid');
// validation and escaping
ok(!Y.generate({ topic: '', keyword: '', category: '' }).ok, 'empty rejected');
ok(Y.generate({ topic: 'abc', keyword: 'x y z a b c d e f', category: 'Education' }).errors.some(e => /very long/.test(e)), 'long keyword rejected');
ok(!Y.generate({ topic: 'abc def', keyword: 'test', category: 'Not a category' }).ok, 'bad category rejected');
const xss = Y.generate({ topic: '<script>alert(1)</script> guitar lesson', keyword: 'guitar <b>', category: 'Music', language: 'en' });
ok(xss.ok && !/[<>]/.test(JSON.stringify([xss.titles, xss.description, xss.tags, xss.hashtags])), 'angle brackets stripped');
ok(Y.generate({ topic: 'x'.repeat(500), keyword: 'xx', category: 'Education' }).titles.every(t => t.length <= 100), 'very long topic capped');
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
