"""SocialTush email setup: test your SMTP server and connect it to Supabase.

    python tools/email-setup.py

Everything you type stays on this computer. Passwords and tokens are read without being shown,
are kept only in memory while the script runs, and are never written to a file.

  1  Send a test email through your SMTP server (checks host, port, login and delivery)
  2  Save the SMTP settings and the branded email templates in Supabase
     (needs a Supabase personal access token: https://supabase.com/dashboard/account/tokens)
  3  Ask Supabase to send a real password-reset email (tests the whole chain)
"""
import getpass, json, os, re, smtplib, ssl, sys, urllib.error, urllib.request
from email.message import EmailMessage
from email.utils import formataddr, make_msgid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TPL = os.path.join(ROOT, 'email-templates')
PROJECT_REF = 'uqkwygjmhpegfwaxejut'
SUPABASE_URL = f'https://{PROJECT_REF}.supabase.co'
SITE = 'https://socialtush.com'
smtp = {}  # kept in memory only

G, R, Y, B, X = '\033[92m', '\033[91m', '\033[93m', '\033[1m', '\033[0m'
if os.name == 'nt':
    os.system('')  # enable colours in Windows terminals


def ask(label, default=None, secret=False):
    shown = f' [{default}]' if default else ''
    while True:
        v = (getpass.getpass(f'{label}{shown}: ') if secret else input(f'{label}{shown}: ')).strip()
        if not v and default is not None:
            return default
        if v:
            return v


def valid_email(v):
    return re.fullmatch(r'[^@\s]+@[^@\s]+\.[A-Za-z]{2,}', v or '') is not None


def sample(html):
    html = re.sub(r'\{\{ if \.Data\.full_name \}\}.*?\{\{ end \}\}', 'Hi there,', html)
    return (html.replace('{{ .Email }}', 'you@example.com').replace('{{ .NewEmail }}', 'new@example.com')
            .replace('{{ .OldEmail }}', 'old@example.com').replace('{{ .Token }}', '123456')
            .replace('{{ .ConfirmationURL }}', SITE + '/reset-password.html'))


def collect_smtp():
    print(f'\n{B}Your SMTP server details{X} (from your email provider, e.g. HTsend, Zoho, Google Workspace)')
    smtp['host'] = ask('SMTP host (e.g. smtp.htsend.com)', smtp.get('host'))
    smtp['port'] = int(ask('Port: 465 (SSL) or 587 (STARTTLS)', str(smtp.get('port', 587))))
    smtp['user'] = ask('SMTP username', smtp.get('user'))
    smtp['password'] = ask('SMTP password (typing is hidden)', secret=True)
    while True:
        smtp['from'] = ask('Send from address', smtp.get('from', 'noreply@socialtush.com'))
        if valid_email(smtp['from']):
            break
        print(f'{R}That is not a valid email address.{X}')
    smtp['name'] = ask('Sender name', smtp.get('name', 'SocialTush'))


def send_test():
    if not smtp.get('password'):
        collect_smtp()
    while True:
        to = ask('Send the test email to (your own inbox)')
        if valid_email(to):
            break
        print(f'{R}That is not a valid email address.{X}')
    msg = EmailMessage()
    msg['Subject'] = 'SocialTush SMTP test: it works'
    msg['From'] = formataddr((smtp['name'], smtp['from']))
    msg['To'] = to
    msg['Message-ID'] = make_msgid(domain=smtp['from'].split('@')[1])
    msg.set_content('This is a test from the SocialTush email setup. If you can read this, your SMTP server works.')
    try:
        msg.add_alternative(sample(open(os.path.join(TPL, 'reset-password.html'), encoding='utf-8').read()), subtype='html')
    except OSError:
        pass
    ctx = ssl.create_default_context()
    print(f'\nConnecting to {smtp["host"]}:{smtp["port"]} …')
    try:
        if smtp['port'] == 465:
            s = smtplib.SMTP_SSL(smtp['host'], 465, timeout=20, context=ctx)
        else:
            s = smtplib.SMTP(smtp['host'], smtp['port'], timeout=20)
            s.ehlo()
            if s.has_extn('starttls'):
                s.starttls(context=ctx)
                s.ehlo()
            else:
                print(f'{Y}Warning: this server does not offer encryption (STARTTLS) on port {smtp["port"]}.{X}')
        s.login(smtp['user'], smtp['password'])
        print(f'{G}✓ Logged in{X}')
        s.send_message(msg)
        s.quit()
        print(f'{G}✓ Test email accepted by the server for {to}.{X}')
        print('  Check that inbox (and the spam folder). In the email, "Show original" / "View source" should show')
        print('  SPF: PASS, DKIM: PASS and DMARC: PASS for good delivery.')
    except smtplib.SMTPAuthenticationError as e:
        print(f'{R}✗ Login refused: {e.smtp_code} {e.smtp_error.decode(errors="ignore")}{X}\n  Check the username and password (some providers need an "app password").')
    except smtplib.SMTPSenderRefused as e:
        print(f'{R}✗ The server refused the sender address {smtp["from"]}: {e.smtp_error.decode(errors="ignore")}{X}\n  Use an address your provider allows you to send from.')
    except (OSError, smtplib.SMTPException) as e:
        print(f'{R}✗ Could not send: {e}{X}\n  Check the host and port. Port 465 uses SSL, 587 uses STARTTLS.')


def api(method, path, token, body=None):
    req = urllib.request.Request('https://api.supabase.com' + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json',
                                          'User-Agent': 'socialtush-email-setup'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b'{}')
        except ValueError:
            return e.code, {}


def apply_supabase():
    if not smtp.get('password'):
        print('First enter your SMTP details (tip: run option 1 first to be sure they work).')
        collect_smtp()
    print(f'\n{B}Supabase personal access token{X}: create one at https://supabase.com/dashboard/account/tokens')
    print('(you can delete it there as soon as this is done)')
    token = ask('Access token (typing is hidden)', secret=True)
    st, cur = api('GET', f'/v1/projects/{PROJECT_REF}/config/auth', token)
    if st != 200:
        print(f'{R}✗ Supabase refused the token (HTTP {st}): {cur.get("message", "")}{X}')
        return
    body = {
        'external_email_enabled': True, 'mailer_autoconfirm': False, 'mailer_secure_email_change_enabled': True,
        'smtp_admin_email': smtp['from'], 'smtp_sender_name': smtp['name'], 'smtp_host': smtp['host'],
        'smtp_port': str(smtp['port']), 'smtp_user': smtp['user'], 'smtp_pass': smtp['password'],
        'rate_limit_email_sent': max(30, int(cur.get('rate_limit_email_sent') or 0)),
    }
    for t in json.load(open(os.path.join(TPL, 'templates.json'), encoding='utf-8')):
        body[t['subject_field']] = t['subject']
        body[t['content_field']] = open(os.path.join(TPL, t['file']), encoding='utf-8').read()
        if t.get('enable_field'):
            body[t['enable_field']] = True
    st, res = api('PATCH', f'/v1/projects/{PROJECT_REF}/config/auth', token, body)
    if st not in (200, 201):
        print(f'{R}✗ Saving failed (HTTP {st}): {res.get("message", res)}{X}')
        return
    st, now = api('GET', f'/v1/projects/{PROJECT_REF}/config/auth', token)
    print(f'{G}✓ Saved in Supabase.{X}')
    for k in ('smtp_host', 'smtp_port', 'smtp_user', 'smtp_admin_email', 'smtp_sender_name', 'rate_limit_email_sent'):
        print(f'  {k:24s} {now.get(k)}')
    done = [t['file'] for t in json.load(open(os.path.join(TPL, 'templates.json'), encoding='utf-8')) if now.get(t['content_field'], '').startswith('<!DOCTYPE')]
    print(f'  templates installed      {len(done)} of 8')
    site, allow = now.get('site_url') or '', now.get('uri_allow_list') or ''
    print(f'  site_url                 {site}')
    if 'socialtush.com' not in site + allow:
        print(f'{Y}  ! Set Authentication → URL Configuration → Site URL to {SITE} so email links open your website.{X}')


def supabase_reset():
    cfg = open(os.path.join(ROOT, 'assets', 'js', 'auth-config.js'), encoding='utf-8').read()
    key = re.search(r"supabaseAnonKey:\s*'([^']+)'", cfg).group(1)
    while True:
        to = ask('Email of an existing SocialTush account to send a password-reset email to')
        if valid_email(to):
            break
    req = urllib.request.Request(f'{SUPABASE_URL}/auth/v1/recover?redirect_to={SITE}/reset-password.html', method='POST',
                                 data=json.dumps({'email': to}).encode(), headers={'apikey': key, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            print(f'{G}✓ Supabase accepted the request (HTTP {r.status}).{X} The reset email should arrive in a minute.')
            print('  It should come from your own address with the new SocialTush design. (Supabase does not say')
            print('  whether the account exists, so nothing arrives for an address without an account.)')
    except urllib.error.HTTPError as e:
        msg = e.read().decode(errors='ignore')
        print(f'{R}✗ HTTP {e.code}: {msg[:300]}{X}')
        if e.code == 429:
            print('  Email rate limit reached: wait, or raise it with option 2.')


def main():
    print(f'{B}SocialTush email setup{X}  (project {PROJECT_REF})')
    while True:
        print(f'\n  1  Test my SMTP server\n  2  Save SMTP + email templates in Supabase\n  3  Send a real password-reset email via Supabase\n  q  Quit')
        c = input('Choose: ').strip().lower()
        if c == '1':
            send_test()
        elif c == '2':
            apply_supabase()
        elif c == '3':
            supabase_reset()
        elif c in ('q', 'quit', 'exit'):
            smtp.clear()
            print('Done. Nothing was saved on this computer.')
            return


if __name__ == '__main__':
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        smtp.clear()
        print('\nStopped. Nothing was saved on this computer.')
        sys.exit(0)
