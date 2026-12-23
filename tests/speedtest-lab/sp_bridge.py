# Local stand-in for the "speedtest" Edge Function: same actions -> real st_speed_* functions in database st_ui.
# Mirrors supabase/functions/speedtest/index.ts (key hashing, admin checks, settings validation).
import json, hashlib, re, psycopg2
DB = dict(host='/tmp/pg', port=5433, user='postgres', dbname='st_ui')
conn = None
ADMINS = {'00000000-0000-0000-0000-00000000000a': 'superadmin'}
NET = {'isp': 'Validation Lab ISP', 'org': 'Validation Lab', 'asn': 'AS64500', 'country_code': 'KE', 'country': 'Kenya',
       'region': 'Nairobi County', 'city': 'Nairobi', 'timezone': 'Africa/Nairobi', 'ip_version': 4, 'conn_type': 'Residential', 'vpn': False}
PACKET_LOSS = False


class E(Exception):
    def __init__(self, status, msg): super().__init__(msg); self.status = status; self.msg = msg


def db():
    global conn
    if conn is None or conn.closed:
        conn = psycopg2.connect(**DB); conn.autocommit = True
    return conn


def rpc(fn, **kw):
    sql = 'select public.%s(%s)' % (fn, ', '.join('%s => %%(%s)s' % (n, n) for n in kw))
    args = {k: (json.dumps(v) if isinstance(v, (dict, list)) else v) for k, v in kw.items()}
    try:
        with db().cursor() as c:
            c.execute(sql, args); return c.fetchone()[0]
    except psycopg2.Error as e:
        code = e.pgcode or ''; msg = (e.diag.message_primary if e.diag else str(e)) or str(e)
        st = {'P0429': 429, 'P0404': 404, 'P0409': 409, 'P0401': 401, '22023': 400}.get(code, 500)
        raise E(st, msg if st != 500 else 'Something went wrong. Please try again. [' + msg + ']')


def sha(s): return hashlib.sha256(s.encode()).hexdigest()


def key(v):
    if not isinstance(v, str) or not re.match(r'^[A-Za-z0-9_-]{32,64}$', v): raise E(400, 'Invalid request.')
    return v


def handle(action, b, me, ip='198.51.100.7'):
    role = ADMINS.get(me)
    if action.startswith('admin.'):
        if not me: raise E(401, 'Please log in.')
        if not role: raise E(403, 'You do not have access to this area.')
    if action == 'config':
        c = rpc('st_speed_cfg')
        servers = [s for s in c.get('servers', []) if s.get('enabled', True)]
        return dict(thresholds=c.get('thresholds'), headroom_pct=c.get('headroom_pct'), streams=c.get('streams'), retention_days=c.get('retention_days'),
                    data_saver_default=c.get('data_saver_default') is True, servers=servers, packet_loss=PACKET_LOSS)
    if action == 'begin':
        ip_hash = sha('day|' + ip)[:40]
        r = rpc('st_speed_begin', p_ip_hash=ip_hash, p_user=me if (me and b.get('save_history') is True) else None, p_key_hash=sha(key(b.get('key'))),
                p_data={'data_saver': b.get('data_saver') is True, 'server_id': str(b.get('server_id') or '')[:40], 'browser': str(b.get('browser') or '')[:40], 'device': b.get('device')},
                p_net=NET)
        r['saved_to_history'] = bool(me and b.get('save_history') is True); return r
    if action == 'finish': return rpc('st_speed_finish', p_id=b['id'], p_key_hash=sha(key(b.get('key'))), p_data=b.get('data') or {})
    if action == 'share': return rpc('st_speed_share', p_id=b['id'], p_key_hash=sha(key(b.get('key'))), p_isp=b.get('isp') is True, p_location=b.get('location') is True)
    if action == 'shared': return rpc('st_speed_shared', p_token=str(b.get('token') or '')[:20])
    if action == 'history':
        if not me: raise E(401, 'Please log in to see your history.')
        return rpc('st_speed_history', p_user=me)
    if action == 'history.delete':
        if not me: raise E(401, 'Please log in.')
        return rpc('st_speed_history_delete', p_user=me, p_id=b.get('id'))
    if action == 'turn': raise E(404, 'Packet loss measurement is not configured.')
    if action in ('admin.stats', 'admin.export'):
        return rpc('st_speed_stats' if action == 'admin.stats' else 'st_speed_export', p_from=b.get('from') or '2000-01-01', p_to=b.get('to') or '2100-01-01')
    if action == 'admin.settings.set':
        if role != 'superadmin': raise E(403, 'Only the superadmin can change speed test settings.')
        v = b.get('value') or {}
        t = v.get('thresholds')
        if t and not (float(t.get('medium_from_mbps', 0)) > 0 and float(t.get('fast_from_mbps', 0)) > float(t.get('medium_from_mbps', 0))):
            raise E(400, 'The FAST threshold must be higher than the MEDIUM threshold.')
        if v.get('retention_days') is not None and not (7 <= float(v['retention_days']) <= 3650): raise E(400, 'Retention must be between 7 and 3650 days.')
        return rpc('st_speed_settings_set', p_actor=me, p_value=v, p_ip='127.0.0.x', p_ua='playwright')
    if action == 'health': return {'probed': False, 'latest': []}
    raise E(400, 'Unknown action.')
