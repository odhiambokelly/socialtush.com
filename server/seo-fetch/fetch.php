<?php
/**
 * SocialTush SEO checker: page fetcher.
 * Fetches one public web page (or just its status) for https://socialtush.com/seo-checker and returns JSON.
 * Browsers cannot read other websites directly (CORS), so the checker's crawler asks this script.
 *
 * Safety:
 *  - Only answers the SocialTush site (CORS origin allow-list; other origins get 403).
 *  - Only http/https on ports 80/443, no user:password in URLs.
 *  - Every host is resolved and must be a public IP address (no private, loopback, link-local or reserved ranges);
 *    the connection is pinned to that checked IP, and every redirect hop is checked again.
 *  - Rate limits per visitor and overall; response bodies capped at 3 MB; 15 s timeout.
 *  - Nothing is stored except anonymous request counters for the rate limit.
 *
 * GET fetch.php?url=<absolute url>&mode=page|status
 *   page   = status, redirects, headers, timing and (for HTML, XML and text) the body
 *   status = status, redirects, headers and timing only (used to check links)
 */
declare(strict_types=1);

const ALLOWED_ORIGINS = ['https://socialtush.com', 'https://www.socialtush.com', 'http://localhost:8771', 'http://127.0.0.1:8771'];
const MAX_BODY = 3145728;          // 3 MB
const MAX_REDIRECTS = 8;
const LIMIT_PER_IP = 3000;         // requests per visitor per hour
const LIMIT_TOTAL = 40000;         // requests in total per hour
const USER_AGENT = 'Mozilla/5.0 (compatible; SocialTushSEOChecker/1.0; +https://socialtush.com/seo-checker)';

header('Cache-Control: no-store, max-age=0');
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('X-Robots-Tag: noindex, nofollow');

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowed = in_array($origin, ALLOWED_ORIGINS, true);
if ($allowed) {
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Vary: Origin');
}
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    header('Access-Control-Allow-Methods: GET');
    header('Access-Control-Max-Age: 86400');
    http_response_code(204);
    exit;
}

function reply(int $code, array $data): void
{
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

if (!$allowed) reply(403, ['error' => 'forbidden', 'message' => 'This service only answers the SocialTush SEO checker.']);
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') reply(405, ['error' => 'method', 'message' => 'Use GET.']);

/* ---------- rate limits (anonymous counters, hashed IP, one-hour windows) ---------- */
function bump(string $key, int $limit): bool
{
    $dir = sys_get_temp_dir() . '/st-seo-rl';
    if (!is_dir($dir)) @mkdir($dir, 0700, true);
    $file = $dir . '/' . hash('sha256', 'st-seo|' . $key) . '.json';
    $fh = @fopen($file, 'c+');
    if (!$fh) return true; // never block visitors because the counter cannot be written
    flock($fh, LOCK_EX);
    $now = time();
    $d = json_decode((string) stream_get_contents($fh), true);
    if (!is_array($d) || ($d['start'] ?? 0) < $now - 3600) $d = ['start' => $now, 'n' => 0];
    $d['n']++;
    ftruncate($fh, 0);
    rewind($fh);
    fwrite($fh, json_encode($d));
    flock($fh, LOCK_UN);
    fclose($fh);
    return $d['n'] <= $limit;
}
$visitor = (string) ($_SERVER['REMOTE_ADDR'] ?? '') . '|' . trim(explode(',', (string) ($_SERVER['HTTP_X_FORWARDED_FOR'] ?? ''))[0]);
if (!bump('ip|' . $visitor, LIMIT_PER_IP) || !bump('total', LIMIT_TOTAL)) {
    header('Retry-After: 600');
    reply(429, ['error' => 'rate_limited', 'message' => 'Too many checks in the last hour. Please try again later.']);
}

/* ---------- input ---------- */
$url = trim((string) ($_GET['url'] ?? ''));
$mode = ($_GET['mode'] ?? 'page') === 'status' ? 'status' : 'page';
if ($url === '' || strlen($url) > 2048) reply(400, ['error' => 'invalid', 'message' => 'Enter a web address.']);

/* ---------- address checks ---------- */
function ip_is_public(string $ip): bool
{
    if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) return false;
    if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
        $n = ip2long($ip);
        $blocked = [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
            ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
            ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]];
        foreach ($blocked as [$net, $bits]) {
            $mask = -1 << (32 - $bits);
            if (($n & $mask) === (ip2long($net) & $mask)) return false;
        }
        return true;
    }
    $bin = inet_pton($ip);
    if ($bin === false) return false;
    $hex = bin2hex($bin);
    // ::, ::1, IPv4-mapped/compatible, unique local fc00::/7, link-local fe80::/10, multicast ff00::/8, documentation 2001:db8::/32, 64:ff9b::/96 (NAT64)
    if (preg_match('/^(0{20}ffff|0{24})/', $hex)) return false;
    if (preg_match('/^(f[cd]|fe[89ab]|ff)/', $hex)) return false;
    if (str_starts_with($hex, '20010db8') || str_starts_with($hex, '0064ff9b')) return false;
    return true;
}

/** Returns [parts, ip] or an error array. */
function check_url(string $u): array
{
    $p = parse_url($u);
    if (!$p || empty($p['scheme']) || empty($p['host'])) return ['error' => 'invalid', 'message' => 'That is not a complete web address.'];
    $scheme = strtolower($p['scheme']);
    if ($scheme !== 'http' && $scheme !== 'https') return ['error' => 'invalid', 'message' => 'Only http and https addresses can be checked.'];
    if (isset($p['user']) || isset($p['pass'])) return ['error' => 'invalid', 'message' => 'Addresses with a user name or password are not checked.'];
    $port = $p['port'] ?? ($scheme === 'https' ? 443 : 80);
    if ($port !== 80 && $port !== 443) return ['error' => 'blocked', 'message' => 'Only the standard web ports (80 and 443) are checked.'];
    $host = strtolower(trim($p['host'], '[]'));
    if (filter_var($host, FILTER_VALIDATE_IP)) {
        $ips = [$host];
    } else {
        if (!preg_match('/^[a-z0-9.-]+$/', $host) || !str_contains($host, '.')) return ['error' => 'invalid', 'message' => 'That host name is not valid.'];
        $ips = [];
        $a = @dns_get_record($host, DNS_A);
        foreach ($a ?: [] as $r) if (!empty($r['ip'])) $ips[] = $r['ip'];
        if (!$ips) {
            $aaaa = @dns_get_record($host, DNS_AAAA);
            foreach ($aaaa ?: [] as $r) if (!empty($r['ipv6'])) $ips[] = $r['ipv6'];
        }
        if (!$ips) {
            $g = @gethostbynamel($host);
            if ($g) $ips = $g;
        }
        if (!$ips) return ['error' => 'dns', 'message' => 'The domain does not exist or has no address (DNS lookup failed).'];
    }
    foreach ($ips as $ip) if (!ip_is_public($ip)) return ['error' => 'blocked', 'message' => 'This address points to a private or reserved network and cannot be checked.'];
    return ['parts' => $p, 'scheme' => $scheme, 'host' => $host, 'port' => $port, 'ip' => $ips[0]];
}

function resolve_location(string $base, string $loc): string
{
    if (preg_match('~^[a-z][a-z0-9+.-]*:~i', $loc)) return $loc;
    $b = parse_url($base);
    $origin = $b['scheme'] . '://' . $b['host'] . (isset($b['port']) ? ':' . $b['port'] : '');
    if (str_starts_with($loc, '//')) return $b['scheme'] . ':' . $loc;
    if (str_starts_with($loc, '/')) return $origin . $loc;
    if (str_starts_with($loc, '?')) return $origin . ($b['path'] ?? '/') . $loc;
    $dir = preg_replace('~/[^/]*$~', '/', $b['path'] ?? '/');
    $path = $dir . $loc;
    $out = [];
    foreach (explode('/', $path) as $seg) {
        if ($seg === '..') array_pop($out);
        elseif ($seg !== '.') $out[] = $seg;
    }
    return $origin . implode('/', $out);
}

function is_texty(string $contentType): bool
{
    $type = strtolower(trim(explode(';', $contentType)[0]));
    return $type === '' || (bool) preg_match('~^(text/|application/(xhtml\+xml|xml|rss\+xml|atom\+xml|json|ld\+json))~', $type);
}

/* ---------- one request (no automatic redirects) ---------- */
function fetch_once(array $c, string $url, bool $wantBody, bool $skipChainCheck = false): array
{
    $headers = [];
    $body = '';
    $truncated = false;
    $ch = curl_init($url);
    $ipForResolve = str_contains($c['ip'], ':') ? '[' . $c['ip'] . ']' : $c['ip'];
    curl_setopt_array($ch, [
        CURLOPT_RESOLVE => [$c['host'] . ':' . $c['port'] . ':' . $ipForResolve],
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_RETURNTRANSFER => false,
        CURLOPT_CONNECTTIMEOUT => 7,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_USERAGENT => USER_AGENT,
        CURLOPT_ENCODING => '',
        CURLOPT_HTTPHEADER => ['Accept: text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5', 'Accept-Language: en'],
        CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        // Only used after a failure caused by a missing intermediate certificate; the host name is still checked.
        CURLOPT_SSL_VERIFYPEER => !$skipChainCheck,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$headers) {
            $len = strlen($line);
            if (preg_match('~^HTTP/~i', $line)) { $headers = []; return $len; }
            $pos = strpos($line, ':');
            if ($pos !== false) {
                $k = strtolower(trim(substr($line, 0, $pos)));
                $v = trim(substr($line, $pos + 1));
                $headers[$k] = isset($headers[$k]) ? $headers[$k] . ', ' . $v : $v;
            }
            return $len;
        },
        CURLOPT_WRITEFUNCTION => function ($ch, $chunk) use (&$body, &$truncated, &$headers, $wantBody) {
            if (!$wantBody) return 0;                       // status only: stop at the first byte of the body
            if ($body === '' && !is_texty($headers['content-type'] ?? '')) return 0;   // images, video, downloads: no body needed
            if (strlen($body) + strlen($chunk) > MAX_BODY) { $body .= substr($chunk, 0, MAX_BODY - strlen($body)); $truncated = true; return 0; }
            $body .= $chunk;
            return strlen($chunk);
        },
    ]);
    $t0 = microtime(true);
    curl_exec($ch);
    $errno = curl_errno($ch);
    $err = curl_error($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $ttfb = curl_getinfo($ch, CURLINFO_STARTTRANSFER_TIME);
    $total = microtime(true) - $t0;
    $httpVersion = curl_getinfo($ch, CURLINFO_HTTP_VERSION);
    curl_close($ch);
    // 23 = we stopped reading on purpose (status mode or size cap)
    if ($errno && $errno !== 23) {
        $kind = in_array($errno, [28], true) ? 'timeout' : (in_array($errno, [35, 51, 53, 54, 58, 59, 60, 64, 66, 77, 80, 82, 83, 90, 91], true) ? 'ssl' : (in_array($errno, [6], true) ? 'dns' : 'connect'));
        $msg = ['timeout' => 'The server did not answer within 15 seconds.', 'ssl' => 'The HTTPS certificate or secure connection is not valid: ' . $err, 'dns' => 'The domain could not be found.', 'connect' => 'Could not connect to the server: ' . $err][$kind];
        return ['error' => $kind, 'message' => $msg];
    }
    return ['status' => $status, 'headers' => $headers, 'body' => $body, 'truncated' => $truncated,
        'ttfb_ms' => (int) round($ttfb * 1000), 'ms' => (int) round($total * 1000), 'http' => $httpVersion];
}

/* ---------- follow redirects, checking every hop ---------- */
$redirects = [];
$tls = [];
$current = $url;
$startedAt = microtime(true);
for ($hop = 0; ; $hop++) {
    $c = check_url($current);
    if (isset($c['error'])) reply(200, $c + ['url' => $url, 'failedUrl' => $current, 'redirects' => $redirects]);
    $r = fetch_once($c, $current, $mode === 'page');
    if (($r['error'] ?? '') === 'ssl' && preg_match('~unable to get local issuer|unable to verify the first certificate~i', $r['message'])) {
        // Incomplete certificate chain: browsers usually repair this themselves, many other clients fail.
        // Report it, and continue so the rest of the site can still be audited.
        $tls[] = ['url' => $current, 'problem' => 'incomplete_chain', 'message' => $r['message']];
        $r = fetch_once($c, $current, $mode === 'page', true);
    }
    if (isset($r['error'])) reply(200, $r + ['url' => $url, 'failedUrl' => $current, 'redirects' => $redirects, 'tls' => $tls]);
    $loc = $r['headers']['location'] ?? null;
    if ($r['status'] >= 300 && $r['status'] < 400 && $loc) {
        $next = resolve_location($current, $loc);
        $redirects[] = ['url' => $current, 'status' => $r['status'], 'location' => $next];
        if ($hop + 1 >= MAX_REDIRECTS) reply(200, ['error' => 'redirect_loop', 'message' => 'Too many redirects (more than ' . MAX_REDIRECTS . ').', 'url' => $url, 'redirects' => $redirects]);
        foreach ($redirects as $prev) if ($prev['url'] === $next) reply(200, ['error' => 'redirect_loop', 'message' => 'The page redirects in a loop.', 'url' => $url, 'redirects' => $redirects]);
        $current = $next;
        continue;
    }
    break;
}

$type = strtolower(trim(explode(';', $r['headers']['content-type'] ?? '')[0]));
$texty = is_texty($type);
$body = ($mode === 'page' && $texty) ? $r['body'] : null;
if ($body !== null && !mb_check_encoding($body, 'UTF-8')) {
    // Convert legacy encodings (declared in the header or a meta tag) to UTF-8 so the checker can read the text.
    $cs = null;
    if (preg_match('~charset=["\']?([\w-]+)~i', $r['headers']['content-type'] ?? '', $m)) $cs = $m[1];
    elseif (preg_match('~<meta[^>]+charset=["\']?([\w-]+)~i', substr($body, 0, 4096), $m)) $cs = $m[1];
    $conv = $cs ? @mb_convert_encoding($body, 'UTF-8', $cs) : false;
    $body = $conv !== false ? $conv : mb_convert_encoding($body, 'UTF-8', 'Windows-1252');
}

reply(200, [
    'url' => $url,
    'finalUrl' => $current,
    'status' => $r['status'],
    'redirects' => $redirects,
    'headers' => $r['headers'],
    'contentType' => $type,
    'ttfb_ms' => $r['ttfb_ms'],
    'ms' => (int) round((microtime(true) - $startedAt) * 1000),
    'size' => ($mode === 'page' && $texty) ? strlen($r['body']) : (isset($r['headers']['content-length']) ? (int) $r['headers']['content-length'] : null),
    'truncated' => $r['truncated'],
    'http' => $r['http'],
    'tls' => $tls,
    'body' => $body,
]);
