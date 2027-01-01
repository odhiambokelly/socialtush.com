// node tests/domain-tools.test.mjs  (needs openssl on the PATH): age maths, CSR and certificates checked by OpenSSL, and the ACME client against a strict local stand-in
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, createPublicKey, verify, X509Certificate, createPrivateKey } from 'node:crypto';
import { age, readRdap, statusText, dropping, alternatives } from '../assets/js/domain-core.js';
import * as C from '../assets/js/cert-core.js';
let n = 0; const ok = (name, fn) => Promise.resolve().then(fn).then(() => { n++; }, (e) => { console.error('FAIL ' + name + '\n' + e.stack); process.exitCode = 1; });
const pick = (a) => [a.years, a.months, a.days, a.hours, a.minutes, a.seconds], U = (s) => Date.parse(s);

await ok('age', () => {
  assert.deepEqual(pick(age(U('1995-08-14T04:00:00Z'), U('2027-01-01T05:06:07Z'))), [31, 4, 18, 1, 6, 7]);
  assert.deepEqual(pick(age(U('2024-01-31T00:00:00Z'), U('2024-02-29T00:00:00Z'))), [0, 1, 0, 0, 0, 0]);
  assert.deepEqual(pick(age(U('2024-02-29T00:00:00Z'), U('2025-02-28T00:00:00Z'))), [1, 0, 0, 0, 0, 0]);
  assert.deepEqual(pick(age(U('2025-12-31T23:59:59Z'), U('2026-01-01T00:00:00Z'))), [0, 0, 0, 0, 0, 1]);
  assert.equal(age(U('2026-01-01'), U('2025-01-01')).totalSeconds, 0);
  let t = U('1999-01-30T10:20:30Z'); for (let i = 0; i < 20000; i++) { const b = t + Math.floor(Math.random() * 9e11), a = age(t, b); assert(a.months < 12 && a.days < 31 && a.hours < 24 && a.months >= 0 && a.days >= 0); }
});
await ok('rdap', () => {
  const body = JSON.stringify({ objectClassName: 'domain', ldhName: 'BBC.CO.UK', events: [{ eventAction: 'registration', eventDate: '1996-08-01T00:00:00Z' }], entities: [{ roles: ['registrar'], vcardArray: ['vcard', [['fn', {}, 'text', 'BBC']]] }], nameservers: [{ ldhName: 'NS1.BBC.COM' }] });
  const r = readRdap(200, 'application/rdap+json', body, 'bbc.co.uk'); assert.equal(r.created.t, '1996-08-01T00:00:00.000Z'); assert.equal(r.registrar, 'BBC'); assert.deepEqual(r.ns, ['ns1.bbc.com']);
  assert.equal(readRdap(404, 'application/rdap+json', '', 'x.uk').state, 'available');
  for (const [s, t] of [[404, 'text/html'], [429, 'application/json'], [500, ''], [200, 'text/html']]) assert.equal(readRdap(s, t, '<p>', 'x.uk').state, 'unknown');
  assert.equal(readRdap(200, 'application/json', body, 'other.uk').state, 'unknown');
  assert.equal(statusText('client transfer prohibited'), statusText('clientTransferProhibited')); assert.equal(dropping(['pending delete']), 'pendingdelete');
  assert(alternatives('a.co.ke', 'co.ke').includes('a.com') && !alternatives('a.co.ke', 'co.ke').includes('a.co.ke'));
});
await ok('names', () => {
  assert.deepEqual(C.parseNames('https://Example.com/x, www.example.com *.example.com example.com'), ['example.com', 'www.example.com', '*.example.com']);
  assert.deepEqual(C.parseNames('localhost 127.0.0.1', { local: true }), ['localhost', '127.0.0.1']); assert.deepEqual(C.parseNames('münchen.de'), ['xn--mnchen-3ya.de']);
  for (const b of ['', 'localhost', '1.2.3.4', 'a_b.com', '-a.com', 'a..com', '*.*.com']) assert.throws(() => C.parseNames(b), undefined, b);
  assert.throws(() => C.parseNames('*.a.com', { wildcard: false }));
});
const dir = mkdtempSync(join(tmpdir(), 'st-cert-')), ssl = (...a) => execFileSync('openssl', a, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const long = 'a-very-long-name-that-is-longer-than-sixty-four-characters-in-total.example.com';
await Promise.all(Object.keys(C.KEYS).map((type) => ok('openssl ' + type, async () => {
  const key = await C.makeKey(type), names = ['example.com', 'www.example.com', '*.example.com'], f = (x) => type + x;
  writeFileSync(join(dir, f('.key')), await C.keyPem(key));
  writeFileSync(join(dir, f('.csr')), C.pem('CERTIFICATE REQUEST', await C.makeCsr(key, names, { C: 'KE', O: 'Café Ltd', L: 'Nairobi' })));
  const csr = ssl('req', '-in', f('.csr'), '-noout', '-text', '-verify', '-nameopt', 'utf8');
  for (const d of names) assert(csr.includes('DNS:' + d)); assert(/C ?= ?KE/.test(csr));
  const der = await C.selfSigned(key, ['example.com', 'localhost', '127.0.0.1'], 365); writeFileSync(join(dir, f('.crt')), C.pem('CERTIFICATE', der));
  assert(/OK/.test(ssl('verify', '-CAfile', f('.crt'), '-x509_strict', f('.crt'))));
  const pub = ssl('pkey', '-in', f('.key'), '-pubout'); assert.equal(pub, ssl('req', '-in', f('.csr'), '-noout', '-pubkey')); assert.equal(pub, ssl('x509', '-in', f('.crt'), '-noout', '-pubkey'));
  const x = new X509Certificate(der); assert(x.checkHost('localhost') && x.checkIP('127.0.0.1') && x.checkPrivateKey(createPrivateKey(await C.keyPem(key)))); assert(x.verify(x.publicKey));
  const d = C.certDates(der); assert.equal(+d.to, Date.parse(x.validTo)); assert.equal(+d.from, Date.parse(x.validFrom));
  for (let i = 0; i < (type === 'ec256' ? 200 : 2); i++) { const c = new X509Certificate(await C.selfSigned(key, ['a.test'], 10)); assert(c.verify(c.publicKey)); }   // short r or s values must still encode correctly
  writeFileSync(join(dir, f('l.csr')), C.pem('CERTIFICATE REQUEST', await C.makeCsr(key, [long]))); assert(ssl('req', '-in', f('l.csr'), '-noout', '-text', '-verify').includes('DNS:' + long));
})));
rmSync(dir, { recursive: true, force: true });

/* A strict stand-in for Let's Encrypt: checks every signature, nonce, address and key id, the proof, and the CSR. */
function fakeCa({ badNonce = 0, failProof = false } = {}) {
  const B = 'https://ca.test', nonces = new Set(), s = { posts: 0, jwk: null, auth: {}, order: 'pending', polls: 0 }; let k = 0;
  const nn = () => { const x = 'n' + ++k; nonces.add(x); return x; };
  const res = (status, data, h = {}) => new Response(data === null ? null : typeof data === 'string' ? data : JSON.stringify(data), { status, headers: { 'replay-nonce': nn(), 'content-type': typeof data === 'string' ? 'application/pem-certificate-chain' : status >= 400 ? 'application/problem+json' : 'application/json', ...h } });
  const thumb = () => createHash('sha256').update(JSON.stringify({ crv: s.jwk.crv, kty: s.jwk.kty, x: s.jwk.x, y: s.jwk.y })).digest('base64url');
  const auth = (i) => ({ identifier: { type: 'dns', value: s.names[i].replace(/^\*\./, '') }, wildcard: s.names[i].startsWith('*') || undefined, status: s.auth[i], challenges: ['http-01', 'dns-01'].filter((t) => t === 'dns-01' || !s.names[i].startsWith('*')).map((type) => ({ type, url: B + '/ch/' + i, token: 'token-token-token-token-' + i, ...(s.auth[i] === 'invalid' ? { error: { type: 'urn:ietf:params:acme:error:unauthorized', detail: 'wrong text' } } : {}) })) });
  const order = () => ({ status: s.order, authorizations: s.names.map((_, i) => B + '/au/' + i), finalize: B + '/fin', ...(s.order === 'valid' ? { certificate: B + '/crt' } : {}) });
  return { s, thumb, fetchFn: async (url, o = {}) => {
    if (url === B + '/dir') return res(200, { newNonce: B + '/nonce', newAccount: B + '/acct', newOrder: B + '/order', meta: { termsOfService: B + '/tos' } });
    if (url === B + '/nonce') { assert.equal(o.method, 'HEAD'); return res(200, null); }
    assert.equal(o.method, 'POST'); assert.equal(o.headers['Content-Type'], 'application/jose+json'); s.posts++;
    const m = JSON.parse(o.body), h = JSON.parse(Buffer.from(m.protected, 'base64url')), p = m.payload === '' ? null : JSON.parse(Buffer.from(m.payload, 'base64url'));
    assert(nonces.delete(h.nonce), 'nonce used once'); assert.equal(h.url, url); assert.equal(h.alg, 'ES256');
    if (badNonce-- > 0) return res(400, { type: 'urn:ietf:params:acme:error:badNonce', detail: 'bad' });
    if (url === B + '/acct') { assert(h.jwk && !h.kid && !h.jwk.d, 'only the public key is sent'); s.jwk = h.jwk; } else { assert(!h.jwk); assert.equal(h.kid, B + '/acct/1'); }
    assert(verify('sha256', Buffer.from(m.protected + '.' + m.payload), { key: createPublicKey({ key: s.jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(m.signature, 'base64url')), 'signature');
    if (url === B + '/acct') { assert.equal(p.termsOfServiceAgreed, true); return res(201, { status: 'valid' }, { location: B + '/acct/1' }); }
    if (url === B + '/order') { s.names = p.identifiers.map((x) => x.value); s.names.forEach((_, i) => { s.auth[i] = 'pending'; }); return res(201, order(), { location: B + '/order/1' }); }
    let q; if ((q = /\/au\/(\d+)$/.exec(url))) { assert.equal(p, null); if (s.auth[q[1]] === 'processing') s.auth[q[1]] = failProof ? 'invalid' : 'valid'; const a = auth(q[1]); if (s.auth.valid) a.status = 'valid'; if (Object.values(s.auth).every((x) => x === 'valid') && s.order === 'pending') s.order = 'ready'; return res(200, a); }
    if ((q = /\/ch\/(\d+)$/.exec(url))) { assert.deepEqual(p, {}); s.auth[q[1]] = 'processing'; return res(200, {}); }
    if (url === B + '/fin') { assert.equal(s.order, 'ready'); s.csr = Buffer.from(p.csr, 'base64url'); s.order = 'processing'; return res(200, order(), { 'retry-after': '3' }); }
    if (url === B + '/order/1') { assert.equal(p, null); if (s.order === 'processing' && ++s.polls > 1) s.order = 'valid'; return res(200, order()); }
    if (url === B + '/crt') return res(200, '-----BEGIN CERTIFICATE-----\nAA==\n-----END CERTIFICATE-----\n\n-----BEGIN CERTIFICATE-----\nBB==\n-----END CERTIFICATE-----\n');
    throw new Error('unexpected ' + url);
  } };
}
await ok('acme issue', async () => {
  const ca = fakeCa({ badNonce: 2 }), waits = [], a = new C.Acme({ directory: 'https://ca.test/dir', fetchFn: ca.fetchFn, wait: async (ms) => { waits.push(ms); } });
  assert.equal(await a.terms(), 'https://ca.test/tos'); await a.register();
  const b = new C.Acme({ directory: 'https://ca.test/dir', fetchFn: ca.fetchFn, wait: a.wait, account: JSON.parse(JSON.stringify(a.account)) });   // page reloaded: carry on with the saved account
  const o = await b.order(['example.com', '*.example.com']), p = await b.proofs(o, 'dns-01');
  assert.equal(p.length, 2); assert(p[1].wildcard); assert.equal(p[0].text, p[0].token + '.' + ca.thumb()); assert.equal(p[0].dns, createHash('sha256').update(p[0].text).digest('base64url'));
  await assert.rejects(b.proofs(o, 'http-01'), /DNS method/);
  for (const x of p) await b.confirm(x);
  const chain = await b.finish(o, await C.makeCsr(await C.makeKey('ec256'), ['example.com', '*.example.com']));
  assert.equal(C.splitChain(chain).length, 2); assert(ca.s.csr.length > 200); assert(waits.includes(3000), 'waits as long as asked');
});
await ok('acme refused', async () => {
  const ca = fakeCa({ failProof: true }), a = new C.Acme({ directory: 'https://ca.test/dir', fetchFn: ca.fetchFn, wait: async () => {} });
  await a.register(); const p = await a.proofs(await a.order(['example.com']), 'http-01'); await assert.rejects(a.confirm(p[0]), /could not confirm the proof.*wrong text/);
});
await ok('dropped connections', async () => {
  // before: the request never arrived; after: it arrived but the answer was lost
  // one request in ten is lost at random (fixed seed), 200 orders
  let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647; let drops = 0;
  for (let run = 0; run < 200; run++) {
    const ca = fakeCa(), fetchFn = async (...x) => { const d = rnd() < 0.1 ? (drops++, rnd() < 0.5 ? 1 : 2) : 0; if (d === 1) throw new TypeError('Failed to fetch'); const r = await ca.fetchFn(...x); if (d === 2) throw new TypeError('Failed to fetch'); return r; };
    const a = new C.Acme({ directory: 'https://ca.test/dir', fetchFn, wait: async () => {} }); await a.register();
    const o = await a.order(['example.com', '*.example.com']); for (const x of await a.proofs(o, 'dns-01')) await a.confirm(x);
    assert.equal(C.splitChain(await a.finish(o, await C.makeCsr(await C.makeKey('ec256'), ['example.com', '*.example.com']))).length, 2);
  }
  assert(drops > 250, 'drops ' + drops);
  // the finalize answer itself is lost: it must be sent once only (the stand-in refuses a second one)
  for (const how of ['before', 'after']) {
    const ca = fakeCa(); let lost = 0, sent = 0; const fetchFn = async (u, x) => { if (!u.endsWith('/fin')) return ca.fetchFn(u, x); if (how === 'before' && !lost++) throw new TypeError('x'); sent++; const r = await ca.fetchFn(u, x); if (how === 'after' && !lost++) throw new TypeError('x'); return r; };
    const a = new C.Acme({ directory: 'https://ca.test/dir', fetchFn, wait: async () => {} }); await a.register(); const o = await a.order(['example.com']); for (const x of await a.proofs(o, 'dns-01')) await a.confirm(x);
    await a.finish(o, await C.makeCsr(await C.makeKey('ec256'), ['example.com'])); assert.equal(sent, 1); assert.equal(lost > 0, true);
  }
  const dead = new C.Acme({ directory: 'https://ca.test/dir', fetchFn: async () => { throw new TypeError('offline'); }, wait: async () => {} }); await assert.rejects(dead.register(), TypeError);
  for (const t of ['ec256', 'rsa2048']) { const k = await C.makeKey(t), other = await C.makeKey(t), der = await C.selfSigned(k, ['a.test'], 10); assert.equal(await C.certFits(k, der), true); assert.equal(await C.certFits(other, der), false); }
});
console.log(n + ' of 9 groups passed');
