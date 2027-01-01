/* SocialTush certificate generator: keys, requests (CSR), self-signed certificates and the Let's Encrypt (ACME, RFC 8555) client.
   Uses only the browser's own cryptography. The private key is made here and is never sent anywhere.
   No page code, so it can be tested with OpenSSL: tests/domain-tools.test.mjs */
const subtle = globalThis.crypto.subtle;
const utf8 = (s) => new TextEncoder().encode(s);
const join = (...a) => { const r = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { r.set(x, i); i += x.length; } return r; };
const b64 = (u) => { let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s); };
export const b64u = (u) => b64(typeof u === 'string' ? utf8(u) : u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const pem = (label, der) => '-----BEGIN ' + label + '-----\n' + b64(der).match(/.{1,64}/g).join('\n') + '\n-----END ' + label + '-----\n';
export const unpem = (t) => Uint8Array.from(atob(t.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));

/* ---------- DER (the binary format of certificates) ---------- */
function tlv(tag, ...parts) {
  const v = join(...parts), n = v.length;
  const len = n < 128 ? [n] : n < 256 ? [0x81, n] : n < 65536 ? [0x82, n >> 8, n & 255] : [0x83, n >> 16, (n >> 8) & 255, n & 255];
  return join(Uint8Array.of(tag, ...len), v);
}
const seq = (...p) => tlv(0x30, ...p), set = (...p) => tlv(0x31, ...p), oct = (...p) => tlv(0x04, ...p), bits = (v, unused = 0) => tlv(0x03, Uint8Array.of(unused), v);
const int = (v) => { v = typeof v === 'number' ? Uint8Array.of(v) : v; let i = 0; while (i < v.length - 1 && v[i] === 0) i++; v = v.subarray(i); return tlv(0x02, v[0] & 0x80 ? Uint8Array.of(0) : new Uint8Array(0), v); };
function oid(s) {
  const p = s.split('.').map(Number), o = [p[0] * 40 + p[1]];
  for (const n of p.slice(2)) { const t = [n & 127]; for (let x = n >>> 7; x; x >>>= 7) t.unshift((x & 127) | 128); o.push(...t); }
  return tlv(0x06, Uint8Array.from(o));
}
const time = (d) => { const s = d.toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z'; return d.getUTCFullYear() < 2050 ? tlv(0x17, utf8(s.slice(2))) : tlv(0x18, utf8(s)); };
const ATTR = { CN: '2.5.4.3', C: '2.5.4.6', ST: '2.5.4.8', L: '2.5.4.7', O: '2.5.4.10', OU: '2.5.4.11' };
const name = (subject) => seq(...['C', 'ST', 'L', 'O', 'OU', 'CN'].filter((k) => subject[k]).map((k) => set(seq(oid(ATTR[k]), tlv(k === 'C' ? 0x13 : 0x0c, utf8(subject[k]))))));
const isIp = (d) => /^\d{1,3}(\.\d{1,3}){3}$/.test(d);
const san = (names) => seq(oid('2.5.29.17'), oct(seq(...names.map((d) => isIp(d) ? tlv(0x87, Uint8Array.from(d.split('.').map(Number))) : tlv(0x82, utf8(d))))));

/* ---------- keys ---------- */
export const KEYS = {
  ec256: { gen: { name: 'ECDSA', namedCurve: 'P-256' }, sign: { name: 'ECDSA', hash: 'SHA-256' }, alg: () => seq(oid('1.2.840.10045.4.3.2')) },
  rsa2048: { gen: { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1), hash: 'SHA-256' }, sign: { name: 'RSASSA-PKCS1-v1_5' }, alg: () => seq(oid('1.2.840.113549.1.1.11'), tlv(0x05)) },
  rsa4096: { gen: { name: 'RSASSA-PKCS1-v1_5', modulusLength: 4096, publicExponent: Uint8Array.of(1, 0, 1), hash: 'SHA-256' }, sign: { name: 'RSASSA-PKCS1-v1_5' }, alg: () => seq(oid('1.2.840.113549.1.1.11'), tlv(0x05)) },
};
export async function makeKey(type) { const k = await subtle.generateKey(KEYS[type].gen, true, ['sign', 'verify']); return { type, ...k }; }
export async function keyPem(key) { return pem('PRIVATE KEY', new Uint8Array(await subtle.exportKey('pkcs8', key.privateKey))); }
const spki = async (key) => new Uint8Array(await subtle.exportKey('spki', key.publicKey));
async function signed(key, body) {
  const k = KEYS[key.type]; let sig = new Uint8Array(await subtle.sign(k.sign, key.privateKey, body));
  if (key.type === 'ec256') sig = seq(int(sig.slice(0, 32)), int(sig.slice(32)));   // WebCrypto gives r||s, certificates want DER
  return seq(body, k.alg(), bits(sig));
}

/** Certificate signing request with every name in the subjectAltName list. Returns DER bytes. */
export async function makeCsr(key, names, subject = {}) {
  const sub = { ...subject }; if (sub.CN === undefined && names[0].length <= 64) sub.CN = names[0];
  const ext = tlv(0xa0, seq(oid('1.2.840.113549.1.9.14'), set(seq(san(names)))));
  return signed(key, seq(int(0), name(sub), await spki(key), ext));
}
/** Self-signed certificate for local testing. Returns DER bytes. */
export async function selfSigned(key, names, days, now = new Date()) {
  const serial = crypto.getRandomValues(new Uint8Array(16)); serial[0] = (serial[0] & 0x7f) | 0x40;
  const pub = await spki(key), id = new Uint8Array(await subtle.digest('SHA-1', pub)).slice(0, 20), who = name({ CN: names[0].slice(0, 64) });
  const ext = tlv(0xa3, seq(seq(oid('2.5.29.14'), oct(oct(id))), san(names), seq(oid('2.5.29.19'), tlv(0x01, Uint8Array.of(255)), oct(seq())),
    seq(oid('2.5.29.15'), tlv(0x01, Uint8Array.of(255)), oct(bits(Uint8Array.of(0xa0), 5))), seq(oid('2.5.29.37'), oct(seq(oid('1.3.6.1.5.5.7.3.1'))))));
  return signed(key, seq(tlv(0xa0, int(2)), int(serial), KEYS[key.type].alg(), who, seq(time(new Date(now - 3600e3)), time(new Date(+now + days * 864e5))), who, pub, ext));
}
/** Start and end dates read from a certificate itself. */
export function certDates(der) {
  const at = (i) => { let n = der[i + 1], h = 2; if (n & 128) { const c = n & 127; n = 0; for (let k = 0; k < c; k++) n = n * 256 + der[i + 2 + k]; h += c; } return { tag: der[i], start: i + h, end: i + h + n }; };
  let i = at(at(0).start).start; if (der[i] === 0xa0) i = at(i).end;
  for (let k = 0; k < 3; k++) i = at(i).end;   // serial, algorithm, issuer
  let p = at(i).start; const out = [];
  for (let k = 0; k < 2; k++) { const t = at(p); let s = String.fromCharCode(...der.slice(t.start, t.end)); if (t.tag === 0x17) s = (+s.slice(0, 2) < 50 ? '20' : '19') + s; out.push(new Date(s.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z'))); p = t.end; }
  return { from: out[0], to: out[1] };
}
export const splitChain = (text) => text.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];

/* ---------- names typed by people ---------- */
export function parseNames(text, { wildcard = true, local = false } = {}) {
  const out = [];
  for (let s of String(text).split(/[\s,;]+/)) {
    if (!s) continue;
    s = s.replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/\.$/, '');
    const star = s.startsWith('*.'); let host = star ? s.slice(2) : s;
    if (/[^\x00-\x7f]/.test(host)) { try { host = new URL('http://' + host).hostname; } catch (e) { /* refused below */ } }
    host = host.toLowerCase();
    const ip = isIp(host), okName = host.length <= 253 && host.split('.').every((l) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l)) && (local || (/\.[a-z]/.test(host) && host.includes('.')));
    if (ip ? !local || host.split('.').some((n) => n > 255) : !okName) throw new Error('"' + s.slice(0, 80) + '" is not a ' + (local ? 'name or IP address' : 'domain name') + ' we can use.');
    if (star && !wildcard) throw new Error('A wildcard name (*.' + host + ') works only with the DNS method.');
    const n = (star ? '*.' : '') + host; if (!out.includes(n)) out.push(n);
  }
  if (!out.length) throw new Error('Enter your domain name, for example example.com.');
  if (out.length > 20) throw new Error('Use up to 20 names in one certificate.');
  return out;
}

/* ---------- Let's Encrypt ---------- */
export const DIRECTORY = { live: 'https://acme-v02.api.letsencrypt.org/directory', test: 'https://acme-staging-v02.api.letsencrypt.org/directory' };
const SAY = { rateLimited: 'Let’s Encrypt is limiting requests for this domain or connection. ', rejectedIdentifier: 'Let’s Encrypt does not issue certificates for this name. ', caa: 'The domain’s CAA record does not allow Let’s Encrypt. ', unauthorized: 'Let’s Encrypt could not confirm the proof. ',
  dns: 'Let’s Encrypt could not look up the domain. ', connection: 'Let’s Encrypt could not connect to the website. ' };
export function acmeError(p, fallback) {
  const k = String((p && p.type) || '').split(':').pop(), subs = ((p && p.subproblems) || []).map((x) => (x.identifier ? x.identifier.value + ': ' : '') + x.detail).join(' ');
  const e = new Error((SAY[k] || '') + (subs || (p && p.detail) || fallback || 'Let’s Encrypt did not accept the request.')); e.kind = k; return e;
}
/** Runs fn again after a dropped connection (fetch reports those as TypeError). Other errors are passed on at once. */
export async function steady(fn, wait = (ms) => new Promise((r) => setTimeout(r, ms)), tries = 5) {
  for (let i = 1; ; i++) { try { return await fn(); } catch (e) { if (!(e instanceof TypeError) || i >= tries) throw e; await wait(Math.min(8000, 1000 * 2 ** (i - 1))); } }
}
/** True when this certificate (DER) was made for this key. */
export async function certFits(key, der) {
  const k = await spki(key); outer: for (let i = 0; i + k.length <= der.length; i++) { for (let j = 0; j < k.length; j++) if (der[i + j] !== k[j]) continue outer; return true; } return false;
}
export class Acme {
  constructor({ directory = DIRECTORY.live, account = null, fetchFn = (...a) => fetch(...a), wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) { Object.assign(this, { directory, account, fetchFn, wait, nonce: null, dir: null }); }
  async links() { return this.dir || (this.dir = await steady(async () => (await this.fetchFn(this.directory)).json(), this.wait)); }
  async terms() { return ((await this.links()).meta || {}).termsOfService; }
  async key() {
    if (!this.account) { const k = await subtle.generateKey(KEYS.ec256.gen, true, ['sign', 'verify']); this.account = { jwk: await subtle.exportKey('jwk', k.privateKey), kid: null }; }
    this.priv = this.priv || await subtle.importKey('jwk', this.account.jwk, KEYS.ec256.gen, false, ['sign']);
    const { crv, kty, x, y } = this.account.jwk; return { crv, kty, x, y };   // alphabetical order matters for the thumbprint
  }
  /** once: do not repeat after a dropped connection, because the request may have arrived. */
  async post(url, payload, { once = false } = {}) { return steady(() => this.send(url, payload), this.wait, once ? 1 : 5); }
  async send(url, payload, retry = 3) {
    const jwk = await this.key();
    if (!this.nonce) { const at = (await this.links()).newNonce; this.nonce = (await steady(() => this.fetchFn(at, { method: 'HEAD', cache: 'no-store' }), this.wait)).headers.get('replay-nonce'); }
    const head = b64u(JSON.stringify({ alg: 'ES256', nonce: this.nonce, url, ...(this.account.kid ? { kid: this.account.kid } : { jwk }) })), body = payload === null ? '' : b64u(JSON.stringify(payload));
    const signature = b64u(new Uint8Array(await subtle.sign(KEYS.ec256.sign, this.priv, utf8(head + '.' + body))));
    this.nonce = null;
    const r = await this.fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'application/jose+json' }, body: JSON.stringify({ protected: head, payload: body, signature }), cache: 'no-store' });
    this.nonce = r.headers.get('replay-nonce');
    const text = await r.text(); let data = text; if (/json/.test(r.headers.get('content-type') || '')) data = JSON.parse(text);
    if (!r.ok) { if (data && /badNonce$/.test(data.type || '') && retry > 0) return this.send(url, payload, retry - 1); throw acmeError(data, 'Let’s Encrypt answered HTTP ' + r.status + '.'); }
    return { data, location: r.headers.get('location'), after: Math.min(20, Math.max(2, +r.headers.get('retry-after') || 2)) };
  }
  async register() { if (!this.account || !this.account.kid) { const r = await this.post((await this.links()).newAccount, { termsOfServiceAgreed: true }); this.account.kid = r.location; } }
  async order(names) { const r = await this.post((await this.links()).newOrder, { identifiers: names.map((value) => ({ type: 'dns', value })) }); return { url: r.location, ...r.data }; }
  /** What has to be shown to prove control, one entry per name that is not confirmed yet. */
  async proofs(order, type) {
    const { crv, kty, x, y } = await this.key(), thumb = b64u(new Uint8Array(await subtle.digest('SHA-256', utf8(JSON.stringify({ crv, kty, x, y }))))), out = [];
    for (const url of order.authorizations) {
      const a = (await this.post(url, null)).data; if (a.status === 'valid') continue;
      if (a.status !== 'pending') throw new Error('The proof for ' + a.identifier.value + ' can no longer be used. Please start again.');
      const c = a.challenges.find((q) => q.type === type);
      if (!c) throw new Error('Let’s Encrypt does not offer this method for ' + (a.wildcard ? '*.' : '') + a.identifier.value + '. Use the DNS method.');
      const text = c.token + '.' + thumb;
      out.push({ auth: url, url: c.url, domain: a.identifier.value, wildcard: !!a.wildcard, token: c.token, text, dns: b64u(new Uint8Array(await subtle.digest('SHA-256', utf8(text)))) });
    }
    return out;
  }
  async confirm(p) {
    await this.post(p.url, {});
    for (let i = 0; i < 30; i++) {
      const r = await this.post(p.auth, null);
      if (r.data.status === 'valid') return;
      if (r.data.status !== 'pending') { const c = r.data.challenges.find((q) => q.error); throw acmeError(c && c.error, 'Let’s Encrypt could not confirm ' + p.domain + '.'); }
      await this.wait(r.after * 1000);
    }
    throw new Error('Let’s Encrypt is taking too long. Please try again in a few minutes.');
  }
  /** Sends the CSR and returns the certificate chain as PEM text. */
  async finish(order, csr) {
    let r = { data: (await this.post(order.url, null)).data, after: 2 };
    for (let i = 0; i < 40; i++) {
      const o = r.data;
      if (o.status === 'valid') return (await this.post(o.certificate, null)).data;
      if (o.status === 'invalid') throw acmeError(o.error, 'Let’s Encrypt closed this order. Please start again.');
      if (o.status === 'ready' && csr) {
        try { r = await this.post(o.finalize, { csr: b64u(csr) }, { once: true }); csr = null; if (r.data.status === 'valid') continue; }
        catch (e) { if (!(e instanceof TypeError)) throw e; }   // did it arrive? The order's status below tells: still "ready" means send it again
      }
      await this.wait(r.after * 1000); r = await this.post(order.url, null);
    }
    throw new Error('Let’s Encrypt is taking too long. Please try again in a few minutes.');
  }
}
