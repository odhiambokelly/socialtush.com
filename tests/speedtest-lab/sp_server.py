"""Controlled measurement server for validating the SocialTush speed test (localhost only).
Implements the same API as speed.cloudflare.com: GET /__down?bytes=N, POST /__up, GET /meta, GET /locations.
Control endpoint: GET /__ctl?mode=ok|down|fail_mid|slow_start&jitter_ms=J&delay_ms=D&loss_resets=P
  mode=down       -> every request returns 503 (server unavailable)
  mode=fail_mid   -> large downloads (>= 1 MB) are cut off after half the bytes (connection failure mid-test)
  jitter_ms / delay_ms -> extra server delay on small (latency) requests: delay + uniform(0, jitter); reported in
                     Server-Timing as 0 so the engine sees it as network latency (simulates a jittery path)
Usage: python3 sp_server.py PORT
"""
import sys, time, random, json, threading
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

STATE = {'mode': 'ok', 'jitter_ms': 0.0, 'delay_ms': 0.0, 'rate_down_mbps': 0.0, 'rate_up_mbps': 0.0, 'down_requests': 0, 'up_requests': 0, 'bytes_down': 0, 'bytes_up': 0}
LOCK = threading.Lock()
CHUNK = b'\x00' * 65536


class H(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *a):
        pass

    def cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', '*')
        self.send_header('Access-Control-Expose-Headers', '*')
        self.send_header('Timing-Allow-Origin', '*')
        self.send_header('Cache-Control', 'no-store')

    def do_OPTIONS(self):
        self.send_response(204); self.cors(); self.send_header('Content-Length', '0'); self.end_headers()

    def simple(self, code, body, ctype='application/json'):
        b = body if isinstance(body, bytes) else body.encode()
        self.send_response(code); self.cors(); self.send_header('Content-Type', ctype); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)

    def small_delay(self):
        if STATE['delay_ms'] or STATE['jitter_ms']:
            time.sleep((STATE['delay_ms'] + random.uniform(0, STATE['jitter_ms'])) / 1000.0)

    def do_GET(self):
        u = urlparse(self.path); q = parse_qs(u.query)
        if u.path == '/__ctl':
            with LOCK:
                for k in ('mode',):
                    if k in q: STATE[k] = q[k][0]
                for k in ('jitter_ms', 'delay_ms', 'rate_down_mbps', 'rate_up_mbps'):
                    if k in q: STATE[k] = float(q[k][0])
                if 'reset' in q:
                    STATE.update(down_requests=0, up_requests=0, bytes_down=0, bytes_up=0)
            return self.simple(200, json.dumps(STATE))
        if STATE['mode'] == 'down':
            return self.simple(503, '{"error":"unavailable"}')
        if u.path == '/meta':
            return self.simple(200, json.dumps({'colo': 'LAB', 'clientIp': '127.0.0.1', 'asn': 0, 'asOrganization': None, 'country': None, 'city': None}))
        if u.path == '/locations':
            return self.simple(200, json.dumps([{'iata': 'LAB', 'city': 'Validation lab (localhost)', 'cca2': 'KE', 'lat': -1.29, 'lon': 36.82, 'region': 'Africa'}]))
        if u.path == '/__down':
            n = max(0, min(int(q.get('bytes', ['0'])[0] or 0), 300_000_000))
            if n == 0:
                self.small_delay()
            with LOCK:
                STATE['down_requests'] += 1
            cut = STATE['mode'] == 'fail_mid' and n >= 1_000_000
            self.send_response(200); self.cors(); self.send_header('Content-Type', 'application/octet-stream')
            self.send_header('Content-Length', str(n)); self.send_header('Server-Timing', 'dur=0'); self.end_headers()
            left = n // 2 if cut else n
            rate = STATE['rate_down_mbps'] * 1e6 / 8; t0 = time.perf_counter(); sent = 0
            try:
                while left > 0:
                    k = min(left, 16384 if rate else len(CHUNK)); self.wfile.write(CHUNK[:k]); left -= k; sent += k
                    if rate:   # pace to the configured line rate (server-side shaping, independent of the browser)
                        ahead = sent / rate - (time.perf_counter() - t0)
                        if ahead > 0: time.sleep(ahead)
                with LOCK:
                    STATE['bytes_down'] += (n // 2 if cut else n)
                if cut:
                    self.close_connection = True
                    self.connection.shutdown(2)
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass
            return
        self.simple(404, '{}')

    def do_POST(self):
        u = urlparse(self.path)
        if STATE['mode'] == 'down':
            n = int(self.headers.get('Content-Length') or 0)
            if n: self.rfile.read(n)
            return self.simple(503, '{"error":"unavailable"}')
        if u.path == '/__up':
            n = int(self.headers.get('Content-Length') or 0)
            left = n; rate = STATE['rate_up_mbps'] * 1e6 / 8; t0 = time.perf_counter(); got = 0
            while left > 0:
                d = self.rfile.read(min(left, 16384 if rate else 1 << 20))
                if not d: break
                left -= len(d); got += len(d)
                if rate:
                    ahead = got / rate - (time.perf_counter() - t0)
                    if ahead > 0: time.sleep(ahead)
            with LOCK:
                STATE['up_requests'] += 1; STATE['bytes_up'] += n
            self.send_response(200); self.cors(); self.send_header('Content-Type', 'text/plain'); self.send_header('Server-Timing', 'dur=0')
            self.send_header('Content-Length', '2'); self.end_headers(); self.wfile.write(b'ok')
            return
        self.simple(404, '{}')


if __name__ == '__main__':
    import socket
    port = int(sys.argv[1]); host = sys.argv[2] if len(sys.argv) > 2 else '127.0.0.1'
    class V6(ThreadingHTTPServer): address_family = socket.AF_INET6
    srv = (V6 if ':' in host else ThreadingHTTPServer)((host, port), H)
    srv.daemon_threads = True
    print('speed lab server on', port, flush=True)
    srv.serve_forever()
