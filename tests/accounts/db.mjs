import fs from 'node:fs'; import path from 'node:path'; import { PGlite } from '@electric-sql/pglite'; import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
export const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', S = '33333333-3333-4333-8333-333333333333';
export async function makeDb(ROOT) {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create role supabase_auth_admin nologin;
   create schema auth; create schema extensions; create schema storage; create schema net; create schema cron; create extension pgcrypto with schema extensions;
   grant usage on schema auth, public, storage to anon, authenticated, service_role;
   create type auth.aal_level as enum ('aal1','aal2','aal3'); create type auth.factor_status as enum ('unverified','verified');
   create table auth.users(id uuid primary key default gen_random_uuid(), email text unique, phone text, encrypted_password text, email_confirmed_at timestamptz, last_sign_in_at timestamptz, banned_until timestamptz, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}', is_anonymous boolean default false, deleted_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now());
   create table auth.sessions(id uuid primary key default gen_random_uuid(), user_id uuid references auth.users on delete cascade, created_at timestamptz default now(), updated_at timestamptz default now(), refreshed_at timestamp, not_after timestamptz, aal auth.aal_level default 'aal1', ip inet, user_agent text);
   create table auth.mfa_factors(id uuid primary key default gen_random_uuid(), user_id uuid references auth.users on delete cascade, status auth.factor_status, factor_type text, friendly_name text);
   create table auth.refresh_tokens(id bigserial primary key, user_id varchar, session_id uuid);
   create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
   create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
   create function auth.role() returns text language sql stable as $$ select auth.jwt()->>'role' $$; create function auth.email() returns text language sql stable as $$ select auth.jwt()->>'email' $$;
   grant execute on all functions in schema auth to public;
   create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]); create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid); alter table storage.objects enable row level security;
   create table net._http_response(id bigint primary key, status_code int, content text, created timestamptz default now()); create table net.calls(id bigserial primary key, kind text, url text, params jsonb, headers jsonb, body jsonb);
   create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 1000) returns bigint language sql as $$ insert into net.calls(kind,url,params,headers,body) values('post',url,params,headers,body) returning id $$;
   create function net.http_get(url text, params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 1000) returns bigint language sql as $$ insert into net.calls(kind,url,params,headers) values('get',url,params,headers) returning id $$;
   create table cron.job(jobid bigserial primary key, jobname text, schedule text, command text, active boolean default true); create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.job(jobname,schedule,command) values(n,s,c) returning jobid $$; create function cron.unschedule(j bigint) returns boolean language sql as $$ delete from cron.job where jobid=j returning true $$;
   alter default privileges in schema public grant all on tables to anon, authenticated, service_role; alter default privileges in schema public grant all on functions to anon, authenticated, service_role; alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;`);
  const run = async (f) => { const q = fs.readFileSync(path.join(ROOT, 'supabase', f), 'utf8').replace(/create extension[^;]*;/gi, ''); try { await db.exec(q); } catch (e) { console.log('LOAD ' + f + ': ' + e.message + ' ' + (e.where || '') + ' at ' + (e.position ? q.slice(Math.max(0, e.position - 120), +e.position + 60).replace(/\n/g, ' ') : '')); throw e; } };
  for (const f of ['schema.sql', 'dashboard.sql', 'monitoring.sql', 'admin.sql', 'portal-schema.sql', 'portal-logic.sql', 'portal-admin.sql', 'portal-docs.sql', 'catalogue-2026.sql', 'checkout-links.sql', 'billing-cron.sql', 'seo-saved.sql']) await run(f);
  return { db, run };
}
export const as = (db, uid, q, p, claims = {}) => db.transaction(async (t) => { await t.query(`select set_config('request.jwt.claims',$1,true)`, [uid ? JSON.stringify({ sub: uid, role: 'authenticated', aal: 'aal1', ...claims }) : '{}']); await t.exec(`set local role ${uid ? 'authenticated' : 'anon'}`); return t.query(q, p); });
