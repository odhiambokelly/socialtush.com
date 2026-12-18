/**
 * SocialTush dashboard storage.
 * Saves SEO audit summaries and keyword lists to the user's Supabase account (tables from
 * supabase/dashboard.sql, owner-only). Falls back to this browser (localStorage) when the user is
 * logged out or the tables are not set up yet, and can move those device copies into the account later.
 */
const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js';
const LOCAL_KEY = 'st-dashboard-v1';
const MAX_LOCAL_AUDITS = 200, MAX_LOCAL_LISTS = 30;

let clientPromise = null;
function loadScript(src) {
  return new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = src; s.async = true; s.onload = ok; s.onerror = () => bad(new Error('Could not load the account library.'));
    document.head.append(s);
  });
}
export function client() {
  if (!clientPromise) {
    clientPromise = (async () => {
      const cfg = window.SOCIALTUSH_AUTH || {};
      if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return null;
      if (!window.supabase) await loadScript(SUPABASE_JS);
      return window.supabase.createClient(cfg.supabaseUrl.replace(/\/$/, ''), cfg.supabaseAnonKey, {
        auth: { flowType: 'implicit', detectSessionInUrl: false, persistSession: true, autoRefreshToken: true }
      });
    })();
  }
  return clientPromise;
}
export async function currentUser() {
  const sb = await client().catch(() => null);
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data && data.session ? data.session.user : null;
}

/* ---------- device copy ---------- */
function readLocal() {
  try { const v = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null'); if (v && Array.isArray(v.audits)) return v; } catch (e) { /* ignore */ }
  return { audits: [], lists: [] };
}
function writeLocal(v) {
  v.audits = v.audits.slice(0, MAX_LOCAL_AUDITS); v.lists = (v.lists || []).slice(0, MAX_LOCAL_LISTS);
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(v)); } catch (e) { throw new Error('This browser has no room left to save results.'); }
}
const localId = () => 'local-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** is this error "the table does not exist yet"? */
export const notSetUp = (e) => !!e && (e.code === 'PGRST205' || e.code === '42P01' || /schema cache|does not exist/i.test(e.message || ''));

function auditRow(s) {
  return { site: s.site, url: s.url, score: s.score, pages: s.pages, errors: s.errors, warnings: s.warnings, notices: s.notices,
    summary: { issues: s.issues || [], at: s.at } };
}

/** save an audit summary. Returns { where: 'account' | 'device', reason? } */
export async function saveAudit(s) {
  const user = await currentUser().catch(() => null);
  if (user) {
    const sb = await client();
    const { error } = await sb.from('seo_audits').insert(auditRow(s));
    if (!error) return { where: 'account' };
    if (!notSetUp(error)) throw new Error(error.message);
  }
  const v = readLocal();
  v.audits.unshift(Object.assign({ id: localId(), created_at: s.at || new Date().toISOString(), local: true }, auditRow(s)));
  writeLocal(v);
  return { where: 'device', reason: user ? 'not-set-up' : 'logged-out' };
}

export async function saveKeywordList(d) {
  const row = { seed: d.seed, country: d.gl || null, language: d.hl || null, total: d.rows.length,
    keywords: d.rows.slice(0, 500).map((r) => ({ k: r.keyword, i: r.intent, q: r.question ? 1 : 0, e: r.engines || [] })) };
  const user = await currentUser().catch(() => null);
  if (user) {
    const sb = await client();
    const { error } = await sb.from('seo_keyword_lists').insert(row);
    if (!error) return { where: 'account' };
    if (!notSetUp(error)) throw new Error(error.message);
  }
  const v = readLocal();
  v.lists.unshift(Object.assign({ id: localId(), created_at: new Date().toISOString(), local: true }, row));
  writeLocal(v);
  return { where: 'device', reason: user ? 'not-set-up' : 'logged-out' };
}

/** everything the dashboard shows. cloud: 'ok' | 'not-set-up' | 'logged-out' | 'error' */
export async function loadAll() {
  const local = readLocal();
  const out = { audits: local.audits.slice(), lists: local.lists.slice(), requests: null, cloud: 'logged-out', localCount: local.audits.length + local.lists.length };
  const user = await currentUser().catch(() => null);
  if (!user) return out;
  const sb = await client();
  const [a, k, r] = await Promise.all([
    sb.from('seo_audits').select('id,created_at,site,url,score,pages,errors,warnings,notices,summary').order('created_at', { ascending: false }).limit(300),
    sb.from('seo_keyword_lists').select('id,created_at,seed,country,language,total,keywords').order('created_at', { ascending: false }).limit(50),
    sb.from('inquiries').select('ref,kind,service,status,created_at,booking_date,booking_time').order('created_at', { ascending: false }).limit(20)
  ]);
  if (a.error || k.error) out.cloud = notSetUp(a.error || k.error) ? 'not-set-up' : 'error';
  else {
    out.cloud = 'ok';
    out.audits = a.data.concat(out.audits).sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
    out.lists = k.data.concat(out.lists).sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
  }
  if (!r.error) out.requests = r.data;
  return out;
}

/** delete every saved audit of a site (account and device) */
export async function deleteSite(site) {
  const v = readLocal(); v.audits = v.audits.filter((x) => x.site !== site); writeLocal(v);
  const user = await currentUser().catch(() => null);
  if (!user) return;
  const sb = await client();
  const { error } = await sb.from('seo_audits').delete().eq('site', site);
  if (error && !notSetUp(error)) throw new Error(error.message);
}
export async function deleteList(id) {
  if (String(id).startsWith('local-')) { const v = readLocal(); v.lists = v.lists.filter((x) => x.id !== id); writeLocal(v); return; }
  const sb = await client();
  const { error } = await sb.from('seo_keyword_lists').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** copy results saved on this device into the account, then remove the device copies */
export async function moveLocalToAccount() {
  const sb = await client();
  const v = readLocal();
  if (v.audits.length) {
    const { error } = await sb.from('seo_audits').insert(v.audits.slice().reverse().map((x) => ({ site: x.site, url: x.url, score: x.score, pages: x.pages, errors: x.errors, warnings: x.warnings, notices: x.notices, summary: x.summary, created_at: x.created_at })));
    if (error) throw new Error(error.message);
  }
  if (v.lists.length) {
    const { error } = await sb.from('seo_keyword_lists').insert(v.lists.slice().reverse().map((x) => ({ seed: x.seed, country: x.country, language: x.language, total: x.total, keywords: x.keywords, created_at: x.created_at })));
    if (error) throw new Error(error.message);
  }
  writeLocal({ audits: [], lists: [] });
}
