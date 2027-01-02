// Control Centre: every admin action against the real admin-api code. Usage: node t-control.mjs http://localhost:8774   (fresh server)
const B = process.argv[2] || 'http://localhost:8774', PW = 'Blue-Mango-4821x'; let ok = 0, bad = 0;
const t = (n, c, x) => { if (c) ok++; else { bad++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x).slice(0, 300)); } };
const sql = (q) => fetch(B + '/_sql', { method: 'POST', body: q }).then((r) => r.json());
const post = (p, b, h = {}) => fetch(B + p, { method: 'POST', headers: { 'content-type': 'application/json', apikey: 'local', ...h }, body: JSON.stringify(b) }).then(async (r) => ({ s: r.status, j: await r.json().catch(() => null) }));
const ids = {}, tok = {};
for (const n of ['amina', 'brian', 'chao']) { await post('/auth/v1/signup', { email: n + '@example.test', password: PW, data: { full_name: n, terms: 'yes', terms_version: '2027-01' } }); }
await sql(`update auth.users set email_confirmed_at=now() where email<>'chao@example.test'`);
for (const r of await sql('select id,email from auth.users')) ids[r.email.split('@')[0]] = r.id;
await sql(`insert into admin_roles(user_id,role) values('${ids.brian}','superadmin')`);
const login = async (n) => (tok[n] = (await post('/auth/v1/token?grant_type=password', { email: n + '@example.test', password: PW })).j.access_token); await login('amina'); await login('brian');
const api = (action, p = {}, who = 'brian', h = {}) => post('/functions/v1/admin-api', { action, ...p }, { ...(who ? { authorization: 'Bearer ' + tok[who] } : {}), ...h });
const rpc = (f, a = {}, who) => post('/rest/v1/rpc/' + f, a, who ? { authorization: 'Bearer ' + tok[who] } : {});

// --- access
const READS = ['overview', 'activity', 'search', 'tools.list', 'tool.get', 'client.more', 'reconcile', 'system', 'storage', 'engines', 'security', 'email.status', 'jobs', 'backups.list', 'services.status', 'stats', 'settings.get', 'billing.status', 'audit.list'];
const WRITES = ['tool.save', 'plan.delete', 'client.verify', 'client.reset', 'client.signout', 'client.mfa_reset', 'session.end', 'job.set', 'email.test', 'backup.run', 'backup.verify', 'backup.download', 'backup.delete', 'role.set', 'client.delete'];
for (const a of [...READS, ...WRITES]) { const r = await api(a, { id: ids.amina }, null); t('logged out ' + a, r.s === 401, r); }
for (const a of [...READS, ...WRITES].slice(0, 9)) { const r = await api(a, { id: ids.amina }, 'amina'); t('customer ' + a, r.s === 403, r); }
await sql(`insert into admin_roles(user_id,role) values('${ids.amina}','admin')`);                         // an old staff role, if one ever existed
for (const a of WRITES) { await new Promise((r) => setTimeout(r, 5)); const r = await api(a, { id: ids.amina, password: PW }, 'amina'); t('staff cannot ' + a, r.s === 403, r); }
await sql(`delete from admin_roles where user_id='${ids.amina}'`);
t('other website refused', (await api('overview', {}, 'brian', { origin: 'https://evil.example' })).s === 403);
for (const f of ['st_admin_overview', 'st_admin_security', 'st_backup_rows', 'st_admin_search', 'st_admin_jobs', 'st_backup_ask', 'st_health_tick', 'st_admin_tool_save']) { const r = await sql(`select bool_or(has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')) x from pg_proc p where proname='${f}'`); t('no direct call ' + f, r[0].x === false, r); }
for (const x of ['tool_settings', 'tool_daily', 'page_daily', 'app_errors', 'signal_salt', 'signal_guard', 'health_checks', 'health_targets', 'backups', 'backup_tokens']) { const r = await fetch(`${B}/rest/v1/${x}?select=*`, { headers: { apikey: 'local', authorization: 'Bearer ' + tok.amina } }); t('table closed ' + x, r.status === 403, r.status); }
t('every table has row security', (await sql(`select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace where nspname='public' and relkind='r' and not relrowsecurity`))[0].n === 0);

// --- reads
for (const a of READS) { const r = await api(a, { id: a === 'tool.get' ? 'seo-checker' : ids.amina, q: 'amina' }); t('read ' + a, r.s === 200 && r.j, r); }
t('search finds the customer', (await api('search', { q: 'amina' })).j[0].link === '#/client/' + ids.amina);
t('search treats % as text', (await api('search', { q: '%%' })).j.length === 0);
t('bad range', (await api('overview', { from: '2020-01-01', to: '2027-01-01' })).s === 400);

// --- anonymous counters
await rpc('st_signal', { p_kind: 'tool', p_page: '/seo-checker', p_a: 1 }); await rpc('st_signal', { p_kind: 'tool', p_page: '/seo-checker', p_a: 0 }); await rpc('st_signal', { p_kind: 'tool', p_page: '/not-a-tool', p_a: 1 });
await rpc('st_signal', { p_kind: 'page', p_page: '/seo-checker', p_a: 5000, p_b: 200 }); await rpc('st_signal', { p_kind: 'page', p_page: '/<script>', p_a: 5000, p_b: 200 });
await rpc('st_signal', { p_kind: 'error', p_page: '/seo-checker', p_text: 'Oops for joe@example.com at /x?token=secret' });
let o = (await api('overview')).j; t('tool runs counted', o.tool_runs === 2 && o.tool_failed === 1, o.tool_runs); t('page speed', o.page.load === 5000 && o.page.slow === 1, o.page);
const er = (await api('system')).j.errors[0]; t('errors hide private text', !/joe|secret/.test(er.message) && /\[email\]/.test(er.message), er);
await Promise.all([...Array(40)].map(() => rpc('st_signal', { p_kind: 'error', p_page: '/seo-checker', p_text: 'flood' }))); t('flood stopped', (await sql(`select sum(n)::int n from app_errors`))[0].n <= 30);
t('no address kept', (await sql(`select count(*)::int n from signal_guard where who ~ '203\\.0'`))[0].n === 0);

// --- tools
const rec = (who) => rpc('st_tool_record', { p_tool: 'seo-checker', p_label: 'x' }, who);
t('rules empty', JSON.stringify((await rpc('st_tool_rules')).j) === '{}'); t('record works', (await rec('amina')).j.saved === true);
let r = await api('tool.save', { id: 'seo-checker', data: { enabled: false, message: 'Back soon' } }); t('switch off', r.s === 200 && r.j.enabled === false, r);
r = await rec('amina'); t('off: nothing new saved', r.s === 400 && /switched off/.test(r.j.message), r); t('off: old reports stay', (await sql(`select count(*)::int n from tool_runs where user_id='${ids.amina}'`))[0].n === 1);
t('rules show it', (await rpc('st_tool_rules')).j['seo-checker'].off === true); t('access says off', (await rpc('st_tool_access', { p_tool: 'seo-checker' }, 'amina')).j.why === 'off');
await api('tool.save', { id: 'seo-checker', data: { enabled: true, maintenance: true } }); t('maintenance', (await rec('amina')).s === 400); await api('tool.save', { id: 'seo-checker', data: { maintenance: false, access: 'account', daily_limit: 3 } });
t('login needed', (await rpc('st_tool_access', { p_tool: 'seo-checker' })).j.why === 'login'); await rec('amina'); r = await rec('amina'); t('3rd of 3 saved', r.s === 200 && r.j.saved, r); t('then limited', (await rpc('st_tool_access', { p_tool: 'seo-checker' }, 'amina')).j.why === 'limit');
const plan = (await api('plan.save', { plan: { name: 'Test plan', price: 120, billing_period: 'year', features: ['a'] } })).j; t('plan made', !!plan.id, plan);
t('unknown plan refused', (await api('tool.save', { id: 'seo-checker', data: { access: 'plan', plan_ids: [ids.amina] } })).s === 400);
await api('tool.save', { id: 'seo-checker', data: { access: 'plan', plan_ids: [plan.id], daily_limit: '' } }); t('plan needed', (await rpc('st_tool_access', { p_tool: 'seo-checker' }, 'amina')).j.why === 'plan');
t('plan used by a tool is kept', (await api('plan.delete', { id: plan.id })).s === 400);
r = await api('sub.create', { user_id: ids.amina, plan_id: plan.id, data: {} }); t('subscription', r.s === 200, r); t('plan opens the tool', (await rpc('st_tool_access', { p_tool: 'seo-checker' }, 'amina')).j.why === null);
o = (await api('overview')).j; t('MRR is a twelfth of a year', Number(o.mrr.USD) === 10, o.mrr); t('paid and free accounts', o.paid_accounts === 1 && o.free_accounts === 1, [o.paid_accounts, o.free_accounts]);
await api('tool.save', { id: 'seo-checker', data: { access: 'free', message: '', plan_ids: [] } }); t('plan with a customer is kept', (await api('plan.delete', { id: plan.id })).s === 400);
const p2 = (await api('plan.save', { plan: { name: 'Empty', price: 5, billing_period: 'month', features: [] } })).j; t('unused plan deleted', (await api('plan.delete', { id: p2.id })).j.deleted === true);
t('bad limit', (await api('tool.save', { id: 'seo-checker', data: { access: 'account', daily_limit: -1 } })).s === 400); t('unknown tool', (await api('tool.save', { id: 'nope', data: { enabled: false } })).s === 404);
t('tool change is in the log', (await sql(`select count(*)::int n from admin_audit_log where action='tool.update' and old_value is not null and new_value is not null`))[0].n >= 5);

// --- customers
t('verify asks for password', (await api('client.verify', { id: ids.chao })).j.code === 'reauth'); r = await api('client.verify', { id: ids.chao, password: PW }); t('verify', r.s === 200 && (await sql(`select email_confirmed_at from auth.users where id='${ids.chao}'`))[0].email_confirmed_at, r);
r = await api('client.reset', { id: ids.chao }); t('reset email', r.s === 200 && (await fetch(B + '/_mail').then((x) => x.json())).some((m) => m.kind === 'reset' && m.to === 'chao@example.test'), r);
await sql(`insert into auth.mfa_factors(user_id,status,factor_type) values('${ids.amina}','verified','totp')`); r = await api('client.mfa_reset', { id: ids.amina, password: PW }); t('two-step reset', r.s === 200 && r.j.notice.sent === 1, r);
t('signed out after it', (await sql(`select count(*)::int n from auth.sessions where user_id='${ids.amina}'`))[0].n === 0); t('own two-step protected', (await api('client.mfa_reset', { id: ids.brian, password: PW })).s === 403);
await login('amina'); t('sign out everywhere', (await api('client.signout', { id: ids.amina })).j.ended === 1); await login('amina');
t('no second administrator', (await api('role.set', { id: ids.amina, role: 'admin', password: PW })).s === 403); t('own account safe', (await api('client.status', { id: ids.brian, status: 'suspended', reason: 'other', password: PW })).s === 400);
r = await api('settings.set', { key: 'email_texts', value: { suspended: { title: 'Paused', body: 'Reason: {reason}' } } }); t('own wording saved', r.s === 200, r);
r = await api('client.status', { id: ids.amina, status: 'suspended', reason: 'payment', password: PW }); const last = (await fetch(B + '/_mail').then((x) => x.json())).pop(); t('own wording used', r.s === 200 && last.subject === 'Paused' && /Reason: payment issue/.test(last.html), [r, last && last.subject]);
t('suspended cannot use tools', (await rec('amina')).s >= 400); r = await api('client.status', { id: ids.amina, status: 'active' }); t('reactivated', r.s === 200, r);
await sql(`update admin_audit_log set id=id where false`);

// --- jobs, email, sessions
t('jobs', (await api('jobs')).j.jobs.some((j) => j.name === 'st-backup')); r = await api('job.set', { name: 'st-health', op: 'run' }); t('run a job', r.s === 200 && (await sql('select count(*)::int n from health_checks'))[0].n === 6, r);
await sql(`insert into net._http_response(id,status_code,created) select request_id,200,now()+interval '120 milliseconds' from health_checks`); await api('job.set', { name: 'st-health', op: 'run' }); const sv = (await api('system')).j.services; t('health result', sv.find((x) => x.id === 'website').ok === true && sv.find((x) => x.id === 'portal').ok === false, sv);
await api('job.set', { name: 'st-health', op: 'pause' }); t('pause', (await api('jobs')).j.jobs.find((j) => j.name === 'st-health').active === false); await api('job.set', { name: 'st-health', op: 'resume' }); t('only own jobs', (await api('job.set', { name: 'x; drop table plans', op: 'run' })).s === 404);
r = await api('email.test'); t('test email only to the owner', r.s === 200 && r.j.to === 'brian@example.test', r);
await login('brian'); const se = (await api('security')).j.sessions; t('sessions', se.length === 2, se.length); const mine = JSON.parse(Buffer.from(tok.brian.split('.')[1], 'base64url')).session_id; t('end one', (await api('session.end', { session: se.find((x) => x.id !== mine).id })).j.ended === 1); t('not someone else’s', (await api('session.end', { session: (await sql(`select id from auth.sessions where user_id='${ids.amina}'`))[0]?.id || ids.amina })).j.ended === 0);

// --- backups
await sql(`select pg_sleep(0)`); r = await api('backup.run'); t('backup', r.s === 200 && r.j.verified && r.j.rows > 60, r); const b1 = r.j.id;
t('download needs the password', (await api('backup.download', { id: b1 })).j.code === 'reauth'); r = await api('backup.download', { id: b1, password: PW }); t('link', r.s === 200, r);
const gz = await fetch(r.j.url).then((x) => x.arrayBuffer()), dump = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text(), J = JSON.parse(dump);
t('backup has the customers', J.tables.profiles.length === 3 && J.tables['auth.users'].length === 3); t('no passwords or secrets', !/encrypted_password|webhook_secret|backup_tokens/.test(dump) && !J.tables.billing_config);
t('newest is protected', (await api('backup.delete', { id: b1, password: PW, confirm: 'DELETE' })).s === 403); const b2 = (await api('backup.run')).j.id; t('delete needs the word', (await api('backup.delete', { id: b1, password: PW })).s === 400); t('older can go', (await api('backup.delete', { id: b1, password: PW, confirm: 'DELETE' })).j.deleted === true);
t('scheduled needs a code', (await post('/functions/v1/admin-api', { action: 'backup.scheduled', token: 'x' })).s === 401); await sql('select st_backup_ask()'); const c = (await sql(`select body from net.calls where kind='post' order by id desc limit 1`))[0].body;
t('scheduled backup', (await post('/functions/v1/admin-api', c)).s === 200); t('code works once', (await post('/functions/v1/admin-api', c)).s === 401);
console.log(`${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
