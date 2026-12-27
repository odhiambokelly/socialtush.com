// deno test tests/adstudio/edge.test.ts  — SSRF guard, extraction and config validation of the adstudio Edge Function.
// The module calls createClient and Deno.serve at load; stub them so only the pure functions are exercised.
Deno.env.set('SUPABASE_URL', 'http://127.0.0.1:1'); Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'x.y.z');
(Deno as any).serve = () => ({});
const M = await import('../../supabase/functions/adstudio/index.ts');
const throws = (f: () => unknown, re: RegExp) => { try { f(); } catch (e) { if (!re.test((e as Error).message)) throw new Error('wrong message: ' + (e as Error).message); return; } throw new Error('did not throw'); };
Deno.test('private and reserved IPs are blocked', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '2001:db8::1', '192.0.0.8', '198.18.0.1', 'garbage'])
    if (!M.privateIp(ip)) throw new Error(ip + ' should be private');
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '185.199.108.153', '2606:4700::1111'])
    if (M.privateIp(ip)) throw new Error(ip + ' should be public');
});
Deno.test('URL validation rejects dangerous addresses', () => {
  throws(() => M.checkUrl(''), /Enter a website/);
  throws(() => M.checkUrl('ftp://example.org'), /Only http and https/);
  throws(() => M.checkUrl('file:///etc/passwd'), /Only http and https/);
  throws(() => M.checkUrl('javascript:alert(1)'), /not a valid|Only http/);
  throws(() => M.checkUrl('http://127.0.0.1/admin'), /not an IP/);
  throws(() => M.checkUrl('http://[::1]/'), /not an IP/);
  throws(() => M.checkUrl('http://2130706433/'), /not an IP|not a public/);
  throws(() => M.checkUrl('http://0x7f000001/'), /not an IP|not a public/);
  throws(() => M.checkUrl('http://localhost:8080/'), /ports|not a public/);
  throws(() => M.checkUrl('https://intranet.corp/'), /not a public/);
  throws(() => M.checkUrl('https://user:pass@example.com/'), /user name/);
  throws(() => M.checkUrl('https://socialtush.com:8443/'), /ports/);
  throws(() => M.checkUrl('https://uqkwygjmhpegfwaxejut.supabase.co/rest/v1/'), /not a public/);
  throws(() => M.checkUrl('https://' + 'a'.repeat(600) + '.com'), /too long/);
  if (M.checkUrl('socialtush.com').href !== 'https://socialtush.com/') throw new Error('scheme not added');
  if (M.checkUrl('https://www.example.co.ke/shop?x=1#top').hash !== '') throw new Error('hash kept');
});
Deno.test('HTML extraction is text-only and finds the parts', () => {
  const html = `<html lang="en"><head><title>Mama Njeri Bakery | Fresh Sourdough</title><meta name="description" content="Fresh sourdough &amp; pastries in Westlands."><script>alert('x')</script><style>p{}</style></head>
  <body><h1>Fresh sourdough every morning</h1><h2>Delivered in Westlands</h2><p>Our sourdough is baked daily with flour, water and salt, and delivered across Westlands every morning.</p>
  <a href="/order">Order now &rarr;</a><span>&unknownentity;</span><button>Chat on WhatsApp</button><a href="/about">About us</a><p>One loaf costs KES 350 and a box of pastries KSh 600.</p><!-- <h1>hidden</h1> --></body></html>`;
  const d = M.extract(html, 'https://example.co.ke/');
  if (d.title !== 'Mama Njeri Bakery | Fresh Sourdough') throw new Error('title ' + d.title);
  if (d.description !== 'Fresh sourdough & pastries in Westlands.') throw new Error('description');
  if (d.headings.join('|') !== 'Fresh sourdough every morning|Delivered in Westlands') throw new Error('headings ' + d.headings);
  if (!d.ctas.includes('Order now \u2192') || !d.ctas.includes('Chat on WhatsApp') || d.ctas.includes('About us')) throw new Error('ctas ' + d.ctas);
  if (!d.prices.includes('KES 350') || !d.prices.includes('KSh 600')) throw new Error('prices ' + d.prices);
  if (JSON.stringify(d).includes('alert') || JSON.stringify(d).includes('hidden')) throw new Error('script/comment leaked');
  if (d.language !== 'en') throw new Error('lang');
});
Deno.test('settings and rules are validated', () => {
  const s = M.cleanSettings({ models: { cpu: { id: 'Qwen/Qwen2.5-0.5B-Instruct-GGUF', file: 'qwen2.5-0.5b-instruct-q4_k_m.gguf', mb: 491 } }, limits: { max_platforms: 99, max_description: 5 }, languages: ['English', '<script>', 'Kiswahili'], platforms: ['facebook', 'myspace'] });
  if (s.limits.max_platforms !== 12 || s.limits.max_description !== 200) throw new Error('limits not clamped');
  if (s.languages.join() !== 'English,Kiswahili') throw new Error('languages ' + s.languages);
  if (s.platforms.join() !== 'facebook') throw new Error('platforms');
  throws(() => M.cleanSettings({ models: { gpu: { id: 'https://evil.example/model', file: 'a.gguf' } } }), /repository id/);
  throws(() => M.cleanSettings({ models: { gpu: { id: 'Qwen/x-GGUF', file: '../../etc/passwd.gguf' } } }), /gguf file/);
  throws(() => M.cleanSettings({ models: { gpu: { id: 'Qwen/x-GGUF', file: 'model.exe' } } }), /gguf file/);
  if (s.models.cpu.file !== 'qwen2.5-0.5b-instruct-q4_k_m.gguf' || s.models.quality.mb !== 1117) throw new Error('models');
  throws(() => M.cleanRules({}), /platforms/);
  throws(() => M.cleanRules({ platforms: { myspace: {} } }), /Unknown platform/);
  throws(() => M.cleanRules({ platforms: { x: { fields: { primary: { max: 280, rec: 400 } }, ratios: ['1:1'] } } }), /rec <= max/);
  throws(() => M.cleanRules({ platforms: { x: { fields: { primary: { max: 280, rec: 200 } }, ratios: ['square'] } } }), /ratios/);
  M.cleanRules({ platforms: { x: { fields: { primary: { max: 280, rec: 240 } }, ratios: ['1:1', '16:9'] } } });
});
