-- Takes the Phase 2 Control Centre parts out again. Customers, payments, reports and settings are not touched.
-- Backup files in the private storage bucket "backups" stay until they are deleted by hand.
begin;
select cron.unschedule(jobid) from cron.job where jobname in ('st-health', 'st-backup', 'st-control-tidy');
drop trigger if exists st_tool_guard on public.tool_runs;
drop trigger if exists st_tool_guard on public.seo_monitors;
do $$ begin if to_regclass('public.speedtest_results') is not null then drop trigger if exists st_tool_guard on public.speedtest_results; end if; end $$;
drop function if exists public.st_tool_guard(), public.st_tool_access(text), public.st_tool_why(text, uuid), public.st_tool_rules(), public.st_signal(text, text, integer, integer, text), public.st_health_tick(), public.st_control_tidy(),
  public.st_admin_overview(timestamptz, timestamptz), public.st_admin_activity(integer), public.st_admin_tools(date, date), public.st_admin_tool(text, date, date), public.st_admin_tool_save(uuid, text, jsonb, text, text),
  public.st_admin_client_more(uuid), public.st_admin_search(text), public.st_admin_reconcile(), public.st_admin_system(), public.st_admin_storage(), public.st_admin_engines(timestamptz, timestamptz), public.st_admin_security(uuid),
  public.st_admin_session_end(uuid, uuid, uuid, text, text), public.st_admin_email(), public.st_admin_plan_delete(uuid, uuid, text, text), public.st_admin_jobs(), public.st_admin_job(uuid, text, text, text, text),
  public.st_backup_rows(text, integer, integer), public.st_backup_tables(), public.st_backup_ask(), public.st_backup_token_use(text), public.st_admin_backups();
drop table if exists public.tool_settings, public.tool_daily, public.page_daily, public.app_errors, public.signal_salt, public.signal_guard, public.health_checks, public.health_targets, public.backup_tokens, public.backups;
delete from public.platform_settings where key in ('email_texts', 'message_templates');
commit;
-- The rule "one administrator only" stays. The earlier version is st_admin_role_set in supabase/admin.sql.
