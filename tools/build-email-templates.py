"""Build the SocialTush account email templates for Supabase Auth.

    python tools/build-email-templates.py

Writes email-templates/<name>.html and email-templates/templates.json (subjects + Management API
field names, used by tools/email-setup.py). Email-safe HTML: tables and inline styles only.
Supabase fills in the {{ ... }} variables when it sends each email.
"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'email-templates')

TEAL, TEAL_DARK, INK, BODY, MUTED, LINE, SOFT, MINT = '#0b7f7c', '#075e5c', '#14201f', '#3d4b4a', '#6a7877', '#e2ebe8', '#f4f8f7', '#e3f4f1'
FONT = "'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
LOGO = 'https://socialtush.com/assets/images/400_640c7883f383c.png'
HELLO = '{{ if .Data.full_name }}Hi {{ .Data.full_name }},{{ else }}Hi there,{{ end }}'


def p(text, extra=''):
    return f'<p style="margin:0 0 16px;font-size:16px;line-height:1.65;color:{BODY};{extra}">{text}</p>'


def button(label, href='{{ .ConfirmationURL }}'):
    return f'''<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr>
  <td align="center" bgcolor="{TEAL}" style="border-radius:999px;background:{TEAL};">
    <a href="{href}" target="_blank" style="display:inline-block;padding:15px 34px;font-family:{FONT};font-size:16px;font-weight:700;line-height:1;color:#ffffff;text-decoration:none;border-radius:999px;">{label}</a>
  </td></tr></table>'''


def fallback(href='{{ .ConfirmationURL }}'):
    return (f'<p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:{MUTED};">Button not working? Copy this link into your browser:</p>'
            f'<p style="margin:0 0 20px;font-size:12px;line-height:1.5;word-break:break-all;"><a href="{href}" style="color:{TEAL};">{href}</a></p>')


def note(text, tone='mint'):
    bg, border = (MINT, '#bfe3dc') if tone == 'mint' else ('#fff7e6', '#f3d9a4')
    return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 8px;"><tr>'
            f'<td style="background:{bg};border:1px solid {border};border-radius:12px;padding:14px 16px;font-size:14px;line-height:1.6;color:{BODY};">{text}</td></tr></table>')


def code_box():
    return (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 24px;"><tr>'
            f'<td style="background:{SOFT};border:1px solid {LINE};border-radius:14px;padding:16px 28px;font-family:Consolas,Menlo,monospace;'
            f'font-size:32px;font-weight:700;letter-spacing:8px;color:{INK};">{{{{ .Token }}}}</td></tr></table>')


def layout(title, preheader, icon, body_html):
    return f'''<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<title>{title}</title>
<style>@media (max-width:480px){{.st-px{{padding:28px 22px 10px !important}}.st-wrap{{padding:20px 8px !important}}}}</style>
</head>
<body style="margin:0;padding:0;background:{SOFT};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;">{preheader}&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{SOFT}" style="background:{SOFT};">
<tr><td class="st-wrap" align="center" style="padding:32px 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
    <tr><td align="left" style="padding:0 6px 18px;">
      <a href="https://socialtush.com" target="_blank" style="text-decoration:none;font-family:{FONT};font-size:19px;font-weight:800;color:{INK};">
        <img src="{LOGO}" width="36" height="36" alt="" style="display:inline-block;vertical-align:middle;border:0;width:36px;height:36px;border-radius:50%;margin-right:8px;">SocialTush</a>
    </td></tr>
    <tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid {LINE};border-radius:20px;overflow:hidden;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr><td style="height:5px;line-height:5px;font-size:0;background:{TEAL};border-radius:20px 20px 0 0;">&nbsp;</td></tr>
        <tr><td class="st-px" style="padding:34px 36px 14px;font-family:{FONT};">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;"><tr>
            <td align="center" valign="middle" width="52" height="52" bgcolor="{MINT}" style="width:52px;height:52px;background:{MINT};border-radius:50%;font-size:24px;line-height:52px;color:{TEAL};">{icon}</td>
          </tr></table>
          <h1 style="margin:0 0 18px;font-family:{FONT};font-size:24px;line-height:1.3;font-weight:800;color:{INK};">{title}</h1>
          {body_html}
        </td></tr>
      </table>
    </td></tr>
    <tr><td align="center" style="padding:22px 18px 0;font-family:{FONT};font-size:12px;line-height:1.7;color:{MUTED};">
      SocialTush &middot; Digital marketing for growing businesses &middot; Homa Bay, Kenya<br>
      <a href="mailto:support@socialtush.com" style="color:{MUTED};">support@socialtush.com</a> &middot; <a href="tel:+254727424569" style="color:{MUTED};">+254 727 424 569</a> &middot; <a href="https://socialtush.com" style="color:{MUTED};">socialtush.com</a><br>
      You received this email because of activity on your SocialTush account.
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>
'''


IGNORE = "If you didn't ask for this, you can safely ignore this email. Nothing will change."
NOT_YOU = ('<strong>Wasn\'t you?</strong> Reset your password straight away at '
           '<a href="https://socialtush.com/forgot-password.html" style="color:#0b7f7c;">socialtush.com/forgot-password</a> '
           'and tell us at <a href="mailto:support@socialtush.com" style="color:#0b7f7c;">support@socialtush.com</a>.')

TEMPLATES = [
    # file, api key, subject, title, preheader, icon, body
    ('confirm-signup', 'confirmation', 'Confirm your SocialTush account', 'Confirm your email address',
     'One click to activate your SocialTush account.', '&#9993;',
     p(HELLO) + p('Thanks for creating a SocialTush account. Please confirm that <strong>{{ .Email }}</strong> is your email address to activate it.')
     + button('Confirm my email') + fallback() + note('Once confirmed you can book consultations, start orders and track your requests from your account. ' + IGNORE)),
    ('reset-password', 'recovery', 'Reset your SocialTush password', 'Reset your password',
     'Choose a new password for your SocialTush account.', '&#128274;',
     p(HELLO) + p('We received a request to reset the password for the SocialTush account linked to <strong>{{ .Email }}</strong>. Click the button to choose a new one.')
     + button('Choose a new password') + fallback() + note("This link works once and expires soon. If you didn't ask to reset your password, ignore this email: your password stays the same.")),
    ('change-email', 'email_change', 'Confirm your new SocialTush email address', 'Confirm your new email address',
     'Confirm the new email address for your SocialTush account.', '&#8644;',
     p(HELLO) + p('You asked to change the email address on your SocialTush account from <strong>{{ .Email }}</strong> to <strong>{{ .NewEmail }}</strong>. Confirm the change below.')
     + button('Confirm new email') + fallback() + note("If you didn't ask for this change, ignore this email and your address stays the same.", 'warn')),
    ('magic-link', 'magic_link', 'Your SocialTush log-in link', 'Log in to SocialTush',
     'Your one-time link to log in to SocialTush.', '&#10148;',
     p(HELLO) + p('Click the button to log in to your SocialTush account. No password needed.')
     + button('Log me in') + fallback() + note('This link works once and expires soon. ' + IGNORE)),
    ('invite', 'invite', "You're invited to SocialTush", "You're invited to SocialTush",
     'Accept your invitation and set up your SocialTush account.', '&#9733;',
     p('Hi there,') + p('You have been invited to create an account on SocialTush, where you can book consultations, start orders and follow their progress.')
     + button('Accept invitation') + fallback() + note('If you were not expecting this invitation, you can ignore this email.')),
    ('reauthentication', 'reauthentication', 'Your SocialTush verification code: {{ .Token }}', 'Your verification code',
     'Use this code to confirm it is you.', '&#128273;',
     p(HELLO) + p('Enter this code to confirm it is you:') + code_box()
     + note("The code expires soon. Never share it with anyone: SocialTush staff will never ask for it. If you didn't request it, change your password.", 'warn')),
    ('password-changed', 'password_changed_notification', 'Your SocialTush password was changed', 'Your password was changed',
     'The password for your SocialTush account was just changed.', '&#10003;',
     p(HELLO) + p('This is a confirmation that the password for your SocialTush account <strong>{{ .Email }}</strong> was just changed.')
     + p('If you made this change, there is nothing else to do.') + note(NOT_YOU, 'warn')),
    ('email-changed', 'email_changed_notification', 'Your SocialTush email address was changed', 'Your email address was changed',
     'The email address on your SocialTush account was changed.', '&#9993;',
     p(HELLO) + p('The email address on your SocialTush account was changed from <strong>{{ .OldEmail }}</strong> to <strong>{{ .Email }}</strong>.')
     + p('If you made this change, there is nothing else to do.') + note(NOT_YOU, 'warn')),
]

NOTIFY = {'password_changed_notification': 'mailer_notifications_password_changed_enabled',
          'email_changed_notification': 'mailer_notifications_email_changed_enabled'}


def main():
    os.makedirs(OUT, exist_ok=True)
    manifest = []
    for name, key, subject, title, pre, icon, body in TEMPLATES:
        html = layout(title, pre, icon, body)
        with open(os.path.join(OUT, name + '.html'), 'w', encoding='utf-8', newline='\n') as f:
            f.write(html)
        manifest.append({'file': name + '.html', 'subject': subject,
                         'subject_field': 'mailer_subjects_' + key, 'content_field': 'mailer_templates_' + key + '_content',
                         'enable_field': NOTIFY.get(key)})
        print(f'{name + ".html":28s} {len(html):6d} bytes  {subject}')
    with open(os.path.join(OUT, 'templates.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(manifest, f, indent=2)


if __name__ == '__main__':
    main()
