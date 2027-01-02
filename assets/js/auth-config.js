/*
 * SocialTush account settings.
 *
 * Paste your Supabase project's values here (Supabase dashboard -> Project Settings -> API).
 * Both values are PUBLIC by design: the anon key only allows what your Supabase
 * Auth settings allow. NEVER put the "service_role" key in this file.
 *
 * See AUTH-SETUP.md for the full setup, including your own SMTP and the email templates.
 */
window.SOCIALTUSH_AUTH = {
  supabaseUrl: 'https://uqkwygjmhpegfwaxejut.supabase.co',      // e.g. 'https://abcdefghijklmnop.supabase.co'
  supabaseAnonKey: 'sb_publishable_QN28d3adIiM23rMtf_Gsfw_JuovjB75'   // publishable (public) key: safe in browser code
};
// "Keep me logged in" was not ticked: forget the sign-in once the browser has been closed (the cookie ends with it)
try {
  if (localStorage.getItem('st-session-only') && !/(^|; )st_live=1/.test(document.cookie)) {
    Object.keys(localStorage).forEach(function (k) { if (/^sb-.*-auth-token/.test(k)) localStorage.removeItem(k); });
    localStorage.removeItem('st-session-only');
  }
} catch (e) { /* storage is off */ }
