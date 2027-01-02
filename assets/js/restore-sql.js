/* SocialTush: turns tables of a Control Centre backup into SQL for the Supabase SQL editor.
 * It only adds records that are missing. Nothing that exists today is changed or deleted. */
(function (root) {
  'use strict';
  var ORDER = ['auth.users', 'profiles', 'plans', 'services', 'service_categories', 'subscriptions', 'service_requests', 'quotations', 'projects', 'invoices', 'payments', 'folders', 'tools'];
  function lit(v) { return "'" + JSON.stringify(v).replace(/'/g, "''") + "'"; }
  function make(backup, names) {
    if (!backup || backup.format !== 'socialtush-backup-1' || !backup.tables) throw new Error('This is not a SocialTush backup file.');
    names = names.filter(function (n) { return Array.isArray(backup.tables[n]); }); if (!names.length) throw new Error('Choose at least one table.');
    names.sort(function (a, b) { var x = ORDER.indexOf(a), y = ORDER.indexOf(b); return (x < 0 ? 99 : x) - (y < 0 ? 99 : y) || (a < b ? -1 : 1); });
    var out = ['-- SocialTush restore from the backup of ' + String(backup.created_at).slice(0, 19).replace(/[^0-9T:-]/g, ''), '-- Adds only records that are missing today. Run it once in Supabase, SQL Editor.', 'begin;', "set local session_replication_role = 'replica';"];
    names.forEach(function (n) {
      if (!/^(auth\.users|[a-z_0-9]+)$/.test(n)) throw new Error('Unknown table name.'); var rows = backup.tables[n];
      for (var i = 0; i < rows.length; i += 200) {
        var part = rows.slice(i, i + 200);
        if (n === 'auth.users') out.push("insert into auth.users (instance_id, id, aud, role, email, phone, email_confirmed_at, created_at, updated_at, last_sign_in_at, raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token, email_change, email_change_token_new)\n  select '00000000-0000-0000-0000-000000000000', x.id, 'authenticated', 'authenticated', x.email, x.phone, x.email_confirmed_at, x.created_at, now(), x.last_sign_in_at, '{\"provider\":\"email\",\"providers\":[\"email\"]}', x.raw_user_meta_data, '', '', '', ''\n  from jsonb_to_recordset(" + lit(part) + "::jsonb) x(id uuid, email text, phone text, email_confirmed_at timestamptz, created_at timestamptz, last_sign_in_at timestamptz, raw_user_meta_data jsonb) on conflict do nothing;");
        else {
          var cols = Object.keys(part[0]).filter(function (c) { return /^[a-z_0-9]+$/.test(c); }).map(function (c) { return '"' + c + '"'; }).join(', ');
          out.push('insert into public.' + n + ' (' + cols + ') overriding system value\n  select ' + cols + ' from jsonb_populate_recordset(null::public.' + n + ', ' + lit(part) + '::jsonb) on conflict do nothing;');
        }
      }
    });
    out.push('commit;'); return out.join('\n') + '\n';
  }
  root.STRestore = { make: make };
})(typeof window === 'undefined' ? globalThis : window);
