# Local stand-in for the "portal" Edge Function: same action → st_portal_* mapping, run against the real
# local Postgres functions (database st_ui). Storage, JamesInvoicing and PDFs are simulated.
import json, base64, hashlib, uuid, psycopg2, psycopg2.extras
DB = dict(host='/tmp/pg', port=5433, user='postgres', dbname='st_ui')
conn = psycopg2.connect(**DB); conn.autocommit = True
ADMINS = {'00000000-0000-0000-0000-00000000000a'}
PDF = open('/tmp/ptest/receipt.pdf', 'rb').read()

class E(Exception):
    def __init__(self, status, msg): super().__init__(msg); self.status = status; self.msg = msg

def rpc(fn, **kw):
    names = list(kw.keys())
    sql = 'select public.%s(%s)' % (fn, ', '.join('%s => %%(%s)s' % (n, n) for n in names))
    args = {k: (json.dumps(v) if isinstance(v, (dict, list)) else v) for k, v in kw.items()}
    try:
        with conn.cursor() as c:
            c.execute(sql, args); r = c.fetchone()[0]
            return r
    except psycopg2.Error as e:
        code = e.pgcode or ''; msg = (e.diag.message_primary if e.diag else str(e)) or str(e)
        st = 404 if code == 'P0002' else 403 if code == '42501' else 409 if code == '23505' else 400 if code.startswith('22') or code in ('P0001', '23514', '23502') else 500
        if code == '23514': msg = 'Some details are too long or not valid. Please check the form.'
        raise E(st, msg)

def jcast(fnargs):  # jsonb params need explicit cast; psycopg2 sends text -> postgres resolves by name with unknown type ok
    return fnargs

def email_confirmed(uid):
    with conn.cursor() as c:
        c.execute('select email_confirmed_at is not null from auth.users where id = %s', (uid,)); r = c.fetchone(); return bool(r and r[0])

def handle(action, b, me, files=None):
    is_admin = me in ADMINS
    C = dict(p_user=me); A = dict(p_actor=me, p_ip='127.0.0.1', p_ua='playwright')
    if action.startswith('admin.') and not is_admin: raise E(403, 'You do not have access to this area.')
    s = lambda k, n=500: (b.get(k) or '')[:n] if isinstance(b.get(k), str) else ''
    m = {
      'whoami': lambda: {'id': me, 'email': rpc('st_portal_profile', p_user=me)['email'], 'email_confirmed': email_confirmed(me), 'status': 'active', 'role': 'superadmin' if is_admin else None},
      'buy': lambda: rpc('st_portal_buy', **C, p_service=b['service_id'], p_data={'notes': (b.get('notes') or '')[:3000], 'website_url': (b.get('website_url') or '')[:300]}, p_ip='127.0.0.1', p_ua='pw'),
      'overview': lambda: rpc('st_portal_overview', **C),
      'services': lambda: rpc('st_portal_services', p_admin=False),
      'request.create': lambda: rpc('st_portal_request_create', **C, p_data=b.get('data') or {}, p_ip='127.0.0.1', p_ua='pw'),
      'requests': lambda: rpc('st_portal_requests', **C, p_status=s('status') or None, p_search=s('search') or None),
      'request.get': lambda: rpc('st_portal_request_get', **C, p_id=b['id']),
      'request.cancel': lambda: rpc('st_portal_request_cancel', **C, p_id=b['id']),
      'quotes': lambda: rpc('st_portal_quotes', **C, p_status=s('status') or None),
      'quote.get': lambda: rpc('st_portal_quote_get', **C, p_id=b['id']),
      'quote.respond': lambda: rpc('st_portal_quote_respond', **C, p_id=b['id'], p_decision=b['decision'], p_note=s('note') or None, p_ip='127.0.0.1', p_ua='pw'),
      'invoices': lambda: rpc('st_portal_invoices', **C, p_status=s('status') or None),
      'invoice.get': lambda: rpc('st_portal_invoice_get', **C, p_id=b['id']),
      'invoice.pay': lambda: pay(me, b['id']),
      'invoice.pdf': lambda: {'file_name': 'Invoice.pdf' if b.get('kind') != 'receipt' else 'Receipt.pdf', 'mime': 'application/pdf', 'base64': base64.b64encode(PDF).decode(), '_check': rpc('st_portal_invoice_get', p_user=None if is_admin else me, p_id=b['id'])['invoice']['number']},
      'projects': lambda: rpc('st_portal_projects', **C, p_status=s('status') or None),
      'project.get': lambda: rpc('st_portal_project_get', **C, p_id=b['id']),
      'project.approve': lambda: rpc('st_portal_project_approve', **C, p_id=b['id'], p_ip=None, p_ua=None),
      'revision.create': lambda: rpc('st_portal_revision_create', **C, p_project=b['project_id'], p_deliverable=b.get('deliverable_id') or None, p_details=s('details', 5000), p_ip=None, p_ua=None),
      'file.download': lambda: dict(rpc('st_portal_file_access', p_user=me, p_is_admin=is_admin, p_id=b['id'], p_ip='127.0.0.1', p_ua='pw'), url='data:application/pdf;base64,' + base64.b64encode(PDF).decode()),
      'payments': lambda: rpc('st_portal_payments', **C),
      'deliverables': lambda: rpc('st_portal_deliverables', **C),
      'revisions': lambda: rpc('st_portal_revisions', **C),
      'tickets': lambda: rpc('st_portal_tickets', **C, p_status=s('status') or None),
      'ticket.get': lambda: rpc('st_portal_ticket_get', **C, p_id=b['id']),
      'ticket.create': lambda: rpc('st_portal_ticket_create', **C, p_data=b.get('data') or {}, p_ip=None, p_ua=None),
      'ticket.reply': lambda: rpc('st_portal_ticket_reply', p_actor=me, p_role='client', p_id=b['id'], p_body=s('body', 5000), p_ip=None, p_ua=None),
      'ticket.close': lambda: rpc('st_portal_ticket_close', **C, p_id=b['id']),
      'notifications': lambda: rpc('st_portal_notifications', **C, p_mark_read=b.get('mark_read') is True),
      'affiliate.get': lambda: rpc('st_portal_affiliate_get', **C),
      'affiliate.join': lambda: rpc('st_portal_affiliate_join', **C, p_ip=None, p_ua=None),
      'referral.attach': lambda: rpc('st_portal_referral_attach', **C, p_code=s('code', 20), p_ip='127.0.0.1'),
      'payout.request': lambda: rpc('st_portal_payout_request', **C, p_details=s('details'), p_ip=None, p_ua=None),
      'profile.get': lambda: rpc('st_portal_profile', **C),
      'profile.update': lambda: rpc('st_portal_profile_update', **C, p_data=b.get('data') or {}, p_ip=None, p_ua=None),
      'security.password': lambda: password(b),
      'data.export': lambda: rpc('st_portal_export', **C, p_ip=None, p_ua=None),
      'data.delete_request': lambda: rpc('st_portal_deletion_request', **C, p_note=s('note') or None, p_ip=None, p_ua=None),
      'admin.services': lambda: rpc('st_portal_services', p_admin=True),
      'admin.service.save': lambda: rpc('st_portal_service_save', **A, p_data=b.get('data') or {}),
      'admin.service.status': lambda: rpc('st_portal_service_status', **A, p_id=b['id'], p_status=b['status']),
      'admin.requests': lambda: rpc('st_portal_requests', p_user=None, p_status=s('status') or None, p_search=s('search') or None),
      'admin.request.get': lambda: rpc('st_portal_request_get', p_user=None, p_id=b['id']),
      'admin.request.update': lambda: rpc('st_portal_request_update', **A, p_id=b['id'], p_status=b.get('status') or None, p_note=b.get('note') if isinstance(b.get('note'), str) else None),
      'admin.quotes': lambda: rpc('st_portal_quotes', p_user=None, p_status=s('status') or None),
      'admin.quote.get': lambda: rpc('st_portal_quote_get', p_user=None, p_id=b['id']),
      'admin.quote.save': lambda: rpc('st_portal_quote_save', **A, p_data=b.get('data') or {}),
      'admin.quote.action': lambda: rpc('st_portal_quote_action', **A, p_id=b['id'], p_action=b['op']),
      'admin.projects': lambda: rpc('st_portal_projects', p_user=None, p_status=s('status') or None),
      'admin.project.get': lambda: rpc('st_portal_project_get', p_user=None, p_id=b['id']),
      'admin.project.save': lambda: rpc('st_portal_project_save', **A, p_data=b.get('data') or {}),
      'admin.project.note': lambda: rpc('st_portal_project_note', **A, p_id=b['id'], p_body=s('body', 5000), p_internal=b.get('internal') is True),
      'admin.milestone.save': lambda: rpc('st_portal_milestone_save', **A, p_data=b.get('data') or {}),
      'admin.milestone.delete': lambda: rpc('st_portal_milestone_delete', **A, p_id=b['id']),
      'admin.deliverable.create': lambda: rpc('st_portal_deliverable_create', **A, p_project=b['project_id'], p_title=s('title', 140), p_description=s('description', 2000) or None),
      'admin.revision.update': lambda: rpc('st_portal_revision_update', **A, p_id=b['id'], p_status=b['status'], p_response=s('response', 3000) or None),
      'admin.invoices': lambda: rpc('st_portal_invoices', p_user=None, p_status=s('status') or None),
      'admin.invoice.get': lambda: rpc('st_portal_invoice_get', p_user=None, p_id=b['id']),
      'admin.invoice.save': lambda: rpc('st_portal_invoice_save', **A, p_data=b.get('data') or {}),
      'admin.invoice.issue': lambda: rpc('st_portal_invoice_action', **A, p_id=b['id'], p_action='issue', p_reason=None),
      'admin.invoice.action': lambda: rpc('st_portal_invoice_action', **A, p_id=b['id'], p_action=b['op'], p_reason=s('reason')),
      'admin.payment.record': lambda: rpc('st_portal_payment_record', **A, p_invoice=b['invoice_id'], p_data={'amount': b.get('amount'), 'method': b.get('method'), 'reference': s('reference', 80), 'paid_at': b.get('paid_at'), 'note': s('note', 200)}),
      'admin.credit_note': lambda: rpc('st_portal_credit_note', **A, p_invoice=b['invoice_id'], p_amount=float(b.get('amount') or 0), p_reason=s('reason')),
      'admin.refund': lambda: refund(b, A),
      'admin.tickets': lambda: rpc('st_portal_tickets', p_user=None, p_status=s('status') or None),
      'admin.ticket.get': lambda: rpc('st_portal_ticket_get', p_user=None, p_id=b['id']),
      'admin.ticket.reply': lambda: rpc('st_portal_ticket_reply', p_actor=me, p_role='admin', p_id=b['id'], p_body=s('body', 5000), p_ip=None, p_ua=None),
      'admin.ticket.update': lambda: rpc('st_portal_ticket_update', **A, p_id=b['id'], p_status=b.get('status') or None, p_priority=b.get('priority') or None),
      'admin.affiliates': lambda: rpc('st_portal_affiliates_admin'),
      'admin.affiliate.action': lambda: rpc('st_portal_affiliate_admin', **A, p_kind=b['kind'], p_id=b['id'], p_status=s('status', 20), p_reason=s('reason') or None, p_reference=s('reference', 80) or None),
      'admin.data_requests': lambda: rpc('st_portal_data_requests'),
      'admin.data_request.close': lambda: rpc('st_portal_data_request_close', **A, p_id=b['id'], p_status=b['status'], p_note=s('note') or None),
      'admin.stats': lambda: rpc('st_portal_stats', p_from=b.get('from'), p_to=b.get('to')),
      'admin.report': lambda: rpc('st_portal_report', p_kind=b['kind'], p_from=b.get('from'), p_to=b.get('to')),
      'documents': lambda: rpc('st_docs_client', **C),
      'document.download': lambda: dict(rpc('st_doc_access', p_user=me, p_is_admin=is_admin, p_type=b['type'], p_id=b['id'], p_ip='127.0.0.1'), url='data:application/pdf;base64,' + base64.b64encode(PDF).decode()),
      'admin.documents': lambda: rpc('st_docs_admin', p_kind=b['kind'], p_search=s('search', 80) or None, p_from=b.get('from'), p_to=b.get('to')),
      'admin.document.history': lambda: rpc('st_doc_history', p_type=b['type'], p_id=b['id']),
      'admin.receipt.regenerate': lambda: render('receipt', b['id'], me, 'regenerated'),
      'admin.receipt.replace': lambda: (lambda r: (render('receipt', r['id'], me, 'generated'), r)[1])(rpc('st_receipt_replace', **A, p_id=b['id'], p_reason=s('reason'))),
      'admin.completion.prefill': lambda: rpc('st_completion_prefill', p_project=b['project_id']),
      'admin.completion.get': lambda: rpc('st_completion_get', p_id=b['id']),
      'admin.completion.save': lambda: rpc('st_completion_save', **A, p_data=b.get('data') or {}),
      'admin.completion.action': lambda: completion_action(b, A, me),
    }
    if action == 'file.upload': return upload(files, me, is_admin)
    if action not in m: raise E(400, 'Unknown action.')
    if action in SUPER_ONLY and me not in SUPERS: raise E(403, 'Only the superadmin can do this.')
    out = m[action]()
    process_docs()
    return out

SUPER_ONLY = {'admin.receipt.replace', 'admin.completion.action'}
SUPERS = ADMINS
RENDERED = []
def render(t, i, actor, act):
    rpc('st_doc_render_data', p_type=t, p_id=i)   # same data the real PDF is built from; raises if missing
    out = rpc('st_doc_saved', p_type=t, p_id=i, p_path='documents/%ss/%s.pdf' % ('receipt' if t == 'receipt' else 'completion', uuid.uuid4()), p_sha=hashlib.sha256(PDF).hexdigest(), p_actor=actor, p_action=act)
    RENDERED.append((t, i, act)); return out
def process_docs():
    p = rpc('st_docs_pending')
    for i in p['receipts']: render('receipt', i, None, 'generated')
    for i in p['completions']: render('completion', i, None, 'generated')
def completion_action(b, A, me):
    if b['op'] == 'regenerate': return render('completion', b['id'], me, 'regenerated')
    out = rpc('st_completion_action', **A, p_id=b['id'], p_action=b['op'], p_reason=(b.get('reason') or None))
    if b['op'] == 'issue': render('completion', b['id'], me, 'generated')
    return out

def pay(me, inv):
    prep = rpc('st_portal_checkout_prepare', p_user=me, p_id=inv)
    if prep.get('open'): u = prep['open']['pay_url']
    else:
        u = 'https://jamesinvoicing.com/pay/INV-LOCAL%s' % uuid.uuid4().hex[:6].upper()
        rpc('st_portal_checkout_save', p_user=me, p_id=inv, p_order_id=prep['order_id'], p_amount=prep['amount'], p_provider={'invoice_id': 'ji-' + uuid.uuid4().hex[:8], 'invoice_number': 'INV-LOCAL', 'pay_url': u, 'expires_at': '2030-01-01T00:00:00Z'})
    return {'pay_url': u, 'card_url': u + '?method=card', 'amount': prep['amount']}
def password(b):
    nw = b.get('new_password') or ''
    if len(nw) < 8: raise E(400, 'Use at least 8 characters with letters and numbers.')
    if b.get('current_password') != 'CurrentPass1': raise E(401, 'Your current password is not correct.')
    return {'changed': True}
def refund(b, A):
    if b.get('password') != 'AdminPass1': raise E(401, 'That password is not correct.')
    return rpc('st_portal_refund', **A, p_payment=b['payment_id'], p_data={'amount': b.get('amount'), 'method': b.get('method'), 'reference': b.get('reference'), 'reason': b.get('reason')})
def sniff(data):
    if data[:5] == b'%PDF-': return 'application/pdf', 'pdf'
    if data[:8] == b'\x89PNG\r\n\x1a\n': return 'image/png', 'png'
    if data[:3] == b'\xff\xd8\xff': return 'image/jpeg', 'jpg'
    return None, None
def upload(f, me, is_admin):
    data, fields = f['data'], f['fields']
    if not data and fields.get('_filename') == 'brief.pdf': data = open('/tmp/ptest/brief.pdf', 'rb').read()   # Playwright does not expose FormData file bytes to route handlers
    if len(data) > 5 * 1024 * 1024: raise E(413, 'Files can be up to 5 MB.')
    mime, ext = sniff(data)
    if not mime: print('   [upload debug] first bytes', data[:24], len(data), fields, flush=True)
    if not mime: raise E(415, 'Only PDF documents and images (PNG, JPG, WEBP, GIF) can be uploaded.')
    as_admin = fields.get('as') == 'admin' and is_admin
    scope = fields.get('scope')
    rec = rpc('st_portal_file_add', p_actor=me, p_is_admin=as_admin, p_data={'scope': scope, 'request_id': fields.get('request_id'), 'ticket_id': fields.get('ticket_id'), 'message_id': fields.get('message_id'),
        'deliverable_id': fields.get('deliverable_id'), 'revision_id': fields.get('revision_id'), 'storage_path': '%s/%s.%s' % (scope, uuid.uuid4(), ext), 'file_name': fields.get('_filename', 'file.' + ext),
        'mime': mime, 'size_bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
    if as_admin and scope == 'deliverable':
        rpc('st_portal_deliverable_announce', p_actor=me, p_deliverable=rec['deliverable_id'], p_request_approval=fields.get('request_approval') == 'true')
    return rec

# ---- public payment links (mirrors publicCheckout in the Edge Function; the "email" is kept in SENT for the test to read)
import secrets, re
SENT = {}
def code_hash(i, code): return hashlib.sha256(('st-checkout:local:%s:%s' % (i, code)).encode()).hexdigest()
def public(b, ip='127.0.0.1'):
    if b.get('action') == 'checkout.start':
        slug = (b.get('service') or '')[:80]; name = re.sub(r'\s+', ' ', (b.get('name') or '').strip())[:100]; email = (b.get('email') or '').strip().lower()[:254]
        if len(name) < 2: raise E(400, 'Please enter your full name.')
        if not re.match(r"^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$", email): raise E(400, 'Please enter a valid email address.')
        i = str(uuid.uuid4())
        if (b.get('website') or '').strip(): return {'id': i, 'sent': True}
        code = '%06d' % secrets.randbelow(1000000)
        r = rpc('st_checkout_start', p_id=i, p_slug=slug, p_name=name, p_email=email, p_code_hash=code_hash(i, code), p_ip=ip, p_ua='pw')
        SENT[email] = {'code': code, 'service': r['service'], 'price': r['price']}
        return {'id': i, 'sent': True}
    i = b.get('id') or ''; code = re.sub(r'\D', '', b.get('code') or '')
    if len(code) != 6: raise E(400, 'Enter the 6-digit code from the email.')
    v = rpc('st_checkout_verify', p_id=i, p_code_hash=code_hash(i, code))
    if not v['ok']:
        msgs = {'wrong': 'That code is not right. %s tries left.' % v.get('attempts_left'), 'locked': 'Too many wrong codes. Please send a new code.', 'used': 'This code was already used. Please send a new code.'}
        raise E(400, msgs.get(v['reason'], 'This code has expired. Please send a new code.'))
    if v['user_status'] != 'active': raise E(403, 'This email cannot place orders. Please contact support@socialtush.com.')
    user = v['user_id']; new = not user
    with conn.cursor() as c:
        if new:
            user = str(uuid.uuid4())
            c.execute("insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values (%s, %s, now(), %s)", (user, v['email'], json.dumps({'full_name': v['full_name']})))
            c.execute("update public.profiles set status = 'active' where id = %s", (user,))
        elif not v['confirmed']:
            c.execute('update auth.users set email_confirmed_at = now() where id = %s', (user,))
    inv, number = v.get('invoice_id'), v.get('invoice_number')
    if not inv:
        o = rpc('st_portal_buy', p_user=user, p_service=v['service_id'], p_data={}, p_ip=ip, p_ua='pw')
        inv, number = o['invoice_id'], o['invoice_number']
        rpc('st_checkout_done', p_id=i, p_user=user, p_invoice=inv)
    p = pay(user, inv)
    return {'invoice_number': number, 'amount': p['amount'], 'pay_url': p['pay_url'], 'card_url': p['card_url'], 'new_account': new, '_user': user}
