/* SocialTush domain tools: calculations without any page code, so they can be tested (tests/domain-tools.test.mjs). */

/** Calendar age between two moments in UTC: whole years, then months, days, hours, minutes and seconds. */
export function age(fromMs, toMs) {
  if (!(toMs >= fromMs)) return { years: 0, months: 0, days: 0, hours: 0, minutes: 0, seconds: 0, totalMonths: 0, totalDays: 0, totalSeconds: 0 };
  const a = new Date(fromMs), b = new Date(toMs);
  const plus = (n) => {   // the same day n months later; 31 January + 1 month is the last day of February
    const y = a.getUTCFullYear(), m = a.getUTCMonth() + n, last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return Date.UTC(y, m, Math.min(a.getUTCDate(), last), a.getUTCHours(), a.getUTCMinutes(), a.getUTCSeconds(), a.getUTCMilliseconds());
  };
  let n = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  if (plus(n) > toMs) n--;
  const s = Math.floor((toMs - plus(n)) / 1000), total = Math.floor((toMs - fromMs) / 1000);
  return { years: Math.floor(n / 12), months: n % 12, days: Math.floor(s / 86400), hours: Math.floor(s / 3600) % 24, minutes: Math.floor(s / 60) % 60, seconds: s % 60,
    totalMonths: n, totalDays: Math.floor(total / 86400), totalSeconds: total };
}

/** Reads a registry's own RDAP answer in the browser (used when a registry limits our server). Same rules as domain.php. */
export function readRdap(status, type, body, domain) {
  let j = null; try { j = JSON.parse(body); } catch (e) { /* not JSON */ }
  if (status === 404) return /json/i.test(type || '') || (j && j.errorCode === 404) ? { state: 'available' } : { state: 'unknown' };
  if (status !== 200 || !j || j.objectClassName !== 'domain' || (j.ldhName && j.ldhName.toLowerCase().replace(/\.$/, '') !== domain)) return { state: 'unknown' };
  const ev = {};
  for (const e of j.events || []) if (e.eventAction && !isNaN(Date.parse(e.eventDate)) && !(e.eventAction in ev)) ev[e.eventAction.toLowerCase()] = { t: new Date(e.eventDate).toISOString(), exact: /T/.test(e.eventDate) };
  const r = (j.entities || []).find((e) => (e.roles || []).includes('registrar'));
  const fn = r && ((r.vcardArray || [])[1] || []).find((p) => p[0] === 'fn');
  return { state: 'registered', created: ev.registration || null, expires: ev.expiration || null, updated: ev['last changed'] || null, registrar: fn ? String(fn[3]) : null, status: j.status || [],
    ns: (j.nameservers || []).map((n) => String(n.ldhName || '').toLowerCase().replace(/\.$/, '')).filter(Boolean), dnssec: j.secureDNS && 'delegationSigned' in j.secureDNS ? !!j.secureDNS.delegationSigned : null };
}

/** Plain words for the registry's status codes. */
const STATUS = { ok: 'Active, no locks', active: 'Active', connect: 'Active', clienttransferprohibited: 'Locked against transfer', servertransferprohibited: 'Locked against transfer by the registry', clientdeleteprohibited: 'Locked against deletion',
  serverdeleteprohibited: 'Locked against deletion by the registry', clientupdateprohibited: 'Locked against changes', serverupdateprohibited: 'Locked against changes by the registry', clienthold: 'Switched off by the registrar', serverhold: 'Switched off by the registry',
  redemptionperiod: 'Expired: only the last owner can restore it', pendingdelete: 'Expired: about to be released', autorenewperiod: 'Just renewed automatically', addperiod: 'Newly registered', inactive: 'No name servers set', pendingtransfer: 'Being transferred', renewperiod: 'Just renewed' };
export function statusText(s) { return STATUS[String(s).toLowerCase().replace(/[^a-z]/g, '')] || String(s); }
/** Registered, but on its way to becoming free again. */
export function dropping(list) { const k = (list || []).map((s) => String(s).toLowerCase().replace(/[^a-z]/g, '')); return k.includes('pendingdelete') ? 'pendingdelete' : k.includes('redemptionperiod') ? 'redemption' : null; }

/** The same name with other endings. */
export function alternatives(name, suffix) {
  const label = name.slice(0, -(suffix.length + 1));
  return ['com', 'co.ke', 'net', 'org', 'io', 'online', 'xyz', 'app'].filter((s) => s !== suffix).map((s) => label + '.' + s);
}
