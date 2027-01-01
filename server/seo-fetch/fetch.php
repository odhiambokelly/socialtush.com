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
 * GET fetch.php?url=<absolute url>&mode=page|status|ssl (and mode=domain|firstseen|acme&domain=<name>, see domain.php)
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
require_once __DIR__ . '/visitor.php';
$visitor = st_visitor($_SERVER);
if (!bump('ip|' . $visitor, LIMIT_PER_IP) || !bump('total', LIMIT_TOTAL)) {
    header('Retry-After: 600');
    reply(429, ['error' => 'rate_limited', 'message' => 'Too many checks in the last hour. Please try again later.']);
}

/* ---------- keyword suggestions (fixed host: Google autocomplete) ---------- */
if (($_GET['mode'] ?? '') === 'suggest') {
    $q = trim((string) ($_GET['q'] ?? ''));
    $hl = preg_match('~^[a-z]{2}(-[A-Za-z]{2})?$~', (string) ($_GET['hl'] ?? '')) ? $_GET['hl'] : 'en';
    $gl = preg_match('~^[a-z]{2}$~', (string) ($_GET['gl'] ?? '')) ? $_GET['gl'] : '';
    if ($q === '' || mb_strlen($q) > 120) reply(400, ['error' => 'invalid', 'message' => 'Enter a keyword (up to 120 characters).']);
    $engine = in_array($_GET['engine'] ?? 'google', ['google', 'youtube', 'ddg'], true) ? $_GET['engine'] : 'google';
    if ($engine === 'ddg') {
        $endpoint = 'https://duckduckgo.com/ac/?' . http_build_query(['q' => $q, 'type' => 'list', 'kl' => 'wt-wt']);
    } else {
        $params = ['client' => 'firefox', 'q' => $q, 'hl' => $hl, 'gl' => $gl, 'ie' => 'utf-8', 'oe' => 'utf-8'];
        if ($engine === 'youtube') $params['ds'] = 'yt';
        $endpoint = 'https://suggestqueries.google.com/complete/search?' . http_build_query($params);
    }
    $ch = curl_init($endpoint);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10, CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_FOLLOWLOCATION => false, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_USERAGENT => USER_AGENT]);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    $data = is_string($raw) ? json_decode($raw, true) : null;
    if ($status !== 200 || !is_array($data) || !isset($data[1]) || !is_array($data[1])) {
        reply(200, ['error' => 'upstream', 'message' => 'Search suggestions are not available right now (HTTP ' . $status . ').', 'q' => $q]);
    }
    $out = [];
    foreach ($data[1] as $s) if (is_string($s) && $s !== '' && mb_strlen($s) <= 200) $out[] = $s;
    reply(200, ['q' => $q, 'hl' => $hl, 'gl' => $gl, 'engine' => $engine, 'source' => $engine . '-autocomplete', 'suggestions' => array_slice($out, 0, 20)]);
}

/* ---------- Google Trends: real relative search interest (fixed host, cached 24 h) ----------
 * mode=trends&kw=<keyword>&geo=<CC or empty>   12-month interest, interest by country (or region), related searches
 * mode=trendscmp&kws=<a|b|c|d|e>&geo=<CC>       average interest of up to 5 keywords on one shared 0-100 scale
 * Values are Google's own index: 100 = the highest point for that request; they are not search counts. */
function st_cache(string $name, string $key, int $ttl, ?array $put = null): ?array
{
    $dir = sys_get_temp_dir() . '/st-seo-' . $name;
    if (!is_dir($dir)) @mkdir($dir, 0700, true);
    $f = $dir . '/' . hash('sha256', $key) . '.json';
    if ($put !== null) { @file_put_contents($f, json_encode($put)); return $put; }
    if (is_file($f) && filemtime($f) > time() - $ttl) { $c = json_decode((string) file_get_contents($f), true); if (is_array($c)) return $c; }
    return null;
}
function gt_get(string $url, ?int &$status = null): ?string
{
    $jar = sys_get_temp_dir() . '/st-seo-gt-cookies.txt';
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15, CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_COOKIEJAR => $jar, CURLOPT_COOKIEFILE => $jar,
        CURLOPT_USERAGENT => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
        CURLOPT_HTTPHEADER => ['Accept-Language: en-US,en;q=0.9']]);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    return is_string($raw) ? $raw : null;
}
function gt_json(string $path, array $q): ?array
{
    $raw = gt_get('https://trends.google.com/trends/api/' . $path . '?' . http_build_query($q), $st);
    if ($st === 429 || $st === 0 || $raw === null) {
        // first visit or expired cookie: open the Trends home page once to get a session cookie, then retry
        gt_get('https://trends.google.com/trends/?geo=US');
        usleep(400000);
        $raw = gt_get('https://trends.google.com/trends/api/' . $path . '?' . http_build_query($q), $st);
    }
    if ($st !== 200 || $raw === null) { $GLOBALS['gt_status'] = $st; return null; }
    $p = strpos($raw, '{');
    $j = $p === false ? null : json_decode(substr($raw, $p), true);
    return is_array($j) ? $j : null;
}
function gt_explore(array $kws, string $geo): ?array
{
    $items = [];
    foreach ($kws as $k) $items[] = ['keyword' => $k, 'geo' => $geo, 'time' => 'today 12-m'];
    $j = gt_json('explore', ['hl' => 'en-US', 'tz' => '0', 'req' => json_encode(['comparisonItem' => $items, 'category' => 0, 'property' => ''], JSON_UNESCAPED_UNICODE)]);
    if (!$j || !isset($j['widgets'])) return null;
    $w = [];
    foreach ($j['widgets'] as $x) if (isset($x['id'], $x['request'], $x['token'])) $w[$x['id']] = $x;
    return $w;
}
function gt_widget(array $w, string $ep): ?array
{
    // PHP decodes Google's empty "geo":{} (worldwide) as an empty list; Google rejects "geo":[] with HTTP 400
    $req = str_replace('"geo":[]', '"geo":{}', (string) json_encode($w['request'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    return gt_json('widgetdata/' . $ep, ['hl' => 'en-US', 'tz' => '0', 'req' => $req, 'token' => $w['token']]);
}
function gt_fail(): void
{
    $st = (int) ($GLOBALS['gt_status'] ?? 0);
    reply(200, ['error' => $st === 429 ? 'busy' : 'upstream', 'message' => $st === 429
        ? 'Google Trends is limiting requests right now. Please try again in a few minutes.'
        : 'Google Trends is not available right now (HTTP ' . $st . ').']);
}
if (in_array($_GET['mode'] ?? '', ['trends', 'trendscmp'], true)) {
    $geo = strtoupper((string) ($_GET['geo'] ?? ''));
    if (!preg_match('~^([A-Z]{2})?$~', $geo)) $geo = '';
    $cmp = $_GET['mode'] === 'trendscmp';
    $kws = [];
    foreach (explode('|', (string) ($_GET[$cmp ? 'kws' : 'kw'] ?? '')) as $k) { $k = trim(preg_replace('~\s+~u', ' ', $k)); if ($k !== '' && mb_strlen($k) <= 100) $kws[] = mb_strtolower($k); }
    $kws = array_values(array_unique($kws));
    if (!$kws || count($kws) > 5 || (!$cmp && count($kws) > 1)) reply(400, ['error' => 'invalid', 'message' => $cmp ? 'Send 1 to 5 keywords.' : 'Enter one keyword.']);
    $ck = $_GET['mode'] . '|' . $geo . '|' . implode('|', $kws);
    if ($c = st_cache('gt', $ck, 86400)) reply(200, $c + ['cached' => true]);
    if (!bump('gt|' . $visitor, $cmp ? 120 : 40)) reply(429, ['error' => 'rate_limited', 'message' => 'Too many Google Trends lookups in the last hour. Please try again later.']);
    $w = gt_explore($kws, $geo);
    if (!$w || !isset($w['TIMESERIES'])) gt_fail();
    $ts = gt_widget($w['TIMESERIES'], 'multiline');
    if (!$ts || !isset($ts['default']['timelineData'])) gt_fail();
    $points = $ts['default']['timelineData'];
    $source = ['name' => 'Google Trends', 'url' => 'https://trends.google.com/trends/explore?' . http_build_query(['q' => implode(',', $kws), 'geo' => $geo, 'date' => 'today 12-m'])];
    if ($cmp) {
        $avg = array_fill(0, count($kws), 0.0);
        foreach ($points as $p) foreach ($kws as $i => $_) $avg[$i] += (float) ($p['value'][$i] ?? 0);
        $n = max(1, count($points));
        $out = ['mode' => 'trendscmp', 'geo' => $geo, 'keywords' => $kws, 'average' => array_map(fn($v) => round($v / $n, 2), $avg), 'source' => $source];
        reply(200, st_cache('gt', $ck, 0, $out));
    }
    $timeline = [];
    foreach ($points as $p) $timeline[] = ['t' => (int) ($p['time'] ?? 0), 'label' => (string) ($p['formattedAxisTime'] ?? ''), 'v' => (int) ($p['value'][0] ?? 0)];
    $places = [];
    if (isset($w['GEO_MAP']) && ($g = gt_widget($w['GEO_MAP'], 'comparedgeo')) && isset($g['default']['geoMapData'])) {
        foreach ($g['default']['geoMapData'] as $r) if (!empty($r['hasData'][0]) && (int) ($r['value'][0] ?? 0) > 0) $places[] = ['code' => (string) ($r['geoCode'] ?? ''), 'name' => (string) ($r['geoName'] ?? ''), 'v' => (int) $r['value'][0]];
        usort($places, fn($a, $b) => $b['v'] <=> $a['v']);
    }
    $related = ['top' => [], 'rising' => []];
    foreach ($w as $id => $x) if (str_starts_with($id, 'RELATED_QUERIES')) {
        if ($r = gt_widget($x, 'relatedsearches')) foreach (($r['default']['rankedList'] ?? []) as $li => $list) foreach (($list['rankedKeyword'] ?? []) as $q)
            if (isset($q['query'])) $related[$li === 0 ? 'top' : 'rising'][] = ['q' => (string) $q['query'], 'v' => (int) ($q['value'] ?? 0), 'label' => (string) ($q['formattedValue'] ?? '')];
        break;
    }
    $vals = array_column($timeline, 'v');
    $half = intdiv(count($vals), 2);
    $first = $half ? array_sum(array_slice($vals, 0, $half)) / $half : 0;
    $last = $half ? array_sum(array_slice($vals, -$half)) / $half : 0;
    $out = ['mode' => 'trends', 'keyword' => $kws[0], 'geo' => $geo, 'placeType' => $geo === '' ? 'country' : 'region',
        'timeline' => $timeline, 'average' => $vals ? round(array_sum($vals) / count($vals), 1) : 0,
        'change' => $first > 0 ? round(($last - $first) / $first * 100) : null,
        'places' => array_slice($places, 0, 15), 'related' => ['top' => array_slice($related['top'], 0, 15), 'rising' => array_slice($related['rising'], 0, 15)], 'source' => $source];
    reply(200, st_cache('gt', $ck, 0, $out));
}

/* ---------- Cloudflare Radar: real domain popularity by country and site category (token in config.php, cached 24 h) ---------- */
if (($_GET['mode'] ?? '') === 'radar') {
    $d = preg_replace('~^www\.~', '', strtolower(trim((string) ($_GET['domain'] ?? ''))));
    if (!preg_match('~^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$~', $d) || strlen($d) > 253) reply(400, ['error' => 'invalid', 'message' => 'Enter a valid domain.']);
    $cfg = is_file(__DIR__ . '/config.php') ? (include __DIR__ . '/config.php') : [];
    $tok = is_array($cfg) ? (string) ($cfg['cf_radar_token'] ?? '') : '';
    if ($tok === '') reply(200, ['error' => 'not_configured', 'message' => 'Country ranks and site categories need a free Cloudflare Radar token, which has not been added yet.', 'domain' => $d]);
    if ($c = st_cache('radar', $d, 86400)) reply(200, $c + ['cached' => true]);
    if (!bump('radar|' . $visitor, 60)) reply(429, ['error' => 'rate_limited', 'message' => 'Too many domain lookups in the last hour. Please try again later.']);
    $ch = curl_init('https://api.cloudflare.com/client/v4/radar/ranking/domain/' . rawurlencode($d) . '?includeTopLocations=true&limit=10&format=json');
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 12, CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_USERAGENT => USER_AGENT, CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $tok]]);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    $j = is_string($raw) ? json_decode($raw, true) : null;
    $det = $j['result']['details_0'] ?? null;
    if ($status === 404 || ($status === 400 && is_array($j) && empty($j['success']))) {
        reply(200, st_cache('radar', $d, 0, ['domain' => $d, 'source' => 'cloudflare-radar', 'listed' => false, 'categories' => [], 'locations' => []]));
    }
    if ($status !== 200 || !is_array($det)) reply(200, ['error' => 'upstream', 'message' => 'Cloudflare Radar is not available right now (HTTP ' . $status . ').', 'domain' => $d]);
    $cats = []; foreach (($det['categories'] ?? []) as $c) if (isset($c['name'])) $cats[] = (string) $c['name'];
    $locs = []; foreach (($det['top_locations'] ?? []) as $l) if (isset($l['locationCode'], $l['rank'])) $locs[] = ['code' => (string) $l['locationCode'], 'name' => (string) ($l['locationName'] ?? $l['locationCode']), 'rank' => (int) $l['rank']];
    usort($locs, fn($a, $b) => $a['rank'] <=> $b['rank']);
    $out = ['domain' => $d, 'source' => 'cloudflare-radar', 'listed' => isset($det['rank']) || isset($det['bucket']) || $locs,
        'rank' => isset($det['rank']) ? (int) $det['rank'] : null, 'bucket' => isset($det['bucket']) ? (string) $det['bucket'] : null,
        'categories' => $cats, 'locations' => array_slice($locs, 0, 10), 'date' => $j['result']['meta']['dateRange'][0]['endTime'] ?? null];
    reply(200, st_cache('radar', $d, 0, $out));
}

/* ---------- archived URLs of a domain: Wayback Machine or Common Crawl (fixed hosts, cached 24 h) ----------
   These public archives list pages they crawled in the past. They still have URLs for sites whose
   firewall blocks our live crawler. We only read the archive indexes; we never bypass a site's protection. */
if (($_GET['mode'] ?? '') === 'archive') {
    $d = preg_replace('~^www\.~', '', strtolower(trim((string) ($_GET['domain'] ?? ''))));
    if (!preg_match('~^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$~', $d) || strlen($d) > 253) reply(400, ['error' => 'invalid', 'message' => 'Enter a valid domain.']);
    $src = ($_GET['source'] ?? 'wayback') === 'cc' ? 'cc' : 'wayback';
    $MAX = 20000;
    @set_time_limit(120);
    if ($c = st_cache('arch-' . $src, $d, 86400)) reply(200, $c + ['cached' => true]);
    if (!bump('archive|' . $visitor, 40)) reply(429, ['error' => 'rate_limited', 'message' => 'Too many archive lookups in the last hour. Please try again later.']);
    // keeps whatever arrived before a timeout, so a huge archive still gives a partial list
    $get = function (string $u, int $timeout) use (&$status, &$partial) {
        $buf = ''; $partial = false;
        $t0 = microtime(true);
        for ($try = 0; $try < 2; $try++) {
            $buf = '';
            $ch = curl_init($u);
            curl_setopt_array($ch, [CURLOPT_TIMEOUT => $timeout, CURLOPT_CONNECTTIMEOUT => 8, CURLOPT_FOLLOWLOCATION => false,
                CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_USERAGENT => USER_AGENT, CURLOPT_ENCODING => '',
                CURLOPT_WRITEFUNCTION => function ($ch, $chunk) use (&$buf) { $buf .= $chunk; return strlen($buf) > 8000000 ? 0 : strlen($chunk); }]);
            $ok = curl_exec($ch);
            $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
            curl_close($ch);
            if ($ok === false && $status === 200 && $buf !== '') { $partial = true; return $buf; }
            if ($ok !== false && $status < 500) return $buf;
            if ($try === 0 && microtime(true) - $t0 < 8) sleep(2); else break; // retry only quick failures
        }
        return $status === 200 ? $buf : null;
    };
    $rows = []; $status = 0; $partial = false;
    if ($src === 'wayback') {
        $raw = $get('https://web.archive.org/cdx/search/cdx?' . http_build_query(['url' => $d, 'matchType' => 'domain',
            'fl' => 'original,statuscode,mimetype,timestamp', 'collapse' => 'urlkey', 'limit' => $MAX + 1]), 40);
        if ($raw === null || ($status !== 200 && $raw === '')) reply(200, ['error' => 'upstream', 'message' => 'The Wayback Machine is not answering right now (HTTP ' . $status . '). Try again in a few minutes.', 'domain' => $d]);
        foreach (preg_split('~\r?\n~', $raw) as $line) {
            $r = explode(' ', trim($line));
            if (count($r) < 4 || !preg_match('~^https?://~i', $r[0])) continue; // skips a cut-off last line
            $rows[] = [$r[0], $r[1] === '-' ? '' : $r[1], $r[2], substr($r[3], 0, 8)];
        }
        $label = 'Wayback Machine (Internet Archive)';
    } else {
        $idx = st_cache('cc-index', 'latest', 86400);
        if (!$idx) {
            $ci = json_decode((string) $get('https://index.commoncrawl.org/collinfo.json', 15), true);
            if (!is_array($ci) || empty($ci[0]['cdx-api'])) reply(200, ['error' => 'upstream', 'message' => 'Common Crawl is not answering right now. Try again later.', 'domain' => $d]);
            $idx = st_cache('cc-index', 'latest', 0, ['api' => (string) $ci[0]['cdx-api'], 'id' => (string) $ci[0]['id']]);
        }
        if (!preg_match('~^https://index\.commoncrawl\.org/CC-MAIN-[0-9-]+-index$~', $idx['api'])) reply(200, ['error' => 'upstream', 'message' => 'Common Crawl index address looks wrong.', 'domain' => $d]);
        $raw = $get($idx['api'] . '?' . http_build_query(['url' => $d, 'matchType' => 'domain', 'output' => 'json', 'fl' => 'url,status,mime,timestamp', 'limit' => $MAX + 1]), 40);
        if ($status === 404 && $raw !== null && str_contains($raw, 'No Captures')) $raw = '';
        elseif ($status !== 200 || $raw === null) reply(200, ['error' => 'upstream', 'message' => 'Common Crawl is busy right now (HTTP ' . $status . '). Try again in a few minutes.', 'domain' => $d]);
        $seen = [];
        foreach (preg_split('~\r?\n~', (string) $raw) as $line) {
            $r = json_decode($line, true);
            if (!is_array($r) || empty($r['url']) || isset($seen[$r['url']])) continue;
            $seen[$r['url']] = 1;
            $rows[] = [(string) $r['url'], (string) ($r['status'] ?? ''), (string) ($r['mime'] ?? ''), substr((string) ($r['timestamp'] ?? ''), 0, 8)];
        }
        $label = 'Common Crawl (' . $idx['id'] . ')';
    }
    $trunc = count($rows) > $MAX;
    $trunc = $trunc || $partial;
    $out = ['domain' => $d, 'source' => $src, 'label' => $label, 'total' => min(count($rows), $MAX), 'truncated' => $trunc, 'urls' => array_slice($rows, 0, $MAX)];
    reply(200, st_cache('arch-' . $src, $d, 0, $out));
}

/* ---------- website popularity: Tranco list rank (fixed host, cached 24 h) ---------- */
if (($_GET['mode'] ?? '') === 'tranco') {
    $d = strtolower(trim((string) ($_GET['domain'] ?? '')));
    $d = preg_replace('~^www\.~', '', $d);
    if (!preg_match('~^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$~', $d) || strlen($d) > 253) reply(400, ['error' => 'invalid', 'message' => 'Enter a valid domain.']);
    $dir = sys_get_temp_dir() . '/st-seo-tranco';
    if (!is_dir($dir)) @mkdir($dir, 0700, true);
    $cf = $dir . '/' . hash('sha256', $d) . '.json';
    if (is_file($cf) && filemtime($cf) > time() - 86400) { $c = json_decode((string) file_get_contents($cf), true); if (is_array($c)) reply(200, $c + ['cached' => true]); }
    $ch = curl_init('https://tranco-list.eu/api/ranks/domain/' . rawurlencode($d));
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 12, CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_USERAGENT => USER_AGENT]);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    $j = is_string($raw) ? json_decode($raw, true) : null;
    if ($status !== 200 || !is_array($j) || !isset($j['ranks']) || !is_array($j['ranks'])) reply(200, ['error' => 'upstream', 'message' => 'The Tranco ranking service is not available right now (HTTP ' . $status . ').', 'domain' => $d]);
    $ranks = [];
    foreach ($j['ranks'] as $r) if (isset($r['date'], $r['rank']) && is_int($r['rank'])) $ranks[] = ['date' => (string) $r['date'], 'rank' => $r['rank']];
    usort($ranks, fn($a, $b) => strcmp($b['date'], $a['date']));
    $out = ['domain' => $d, 'source' => 'tranco', 'listed' => (bool) $ranks, 'rank' => $ranks[0]['rank'] ?? null, 'date' => $ranks[0]['date'] ?? null,
        'history' => array_slice($ranks, 0, 30)];
    @file_put_contents($cf, json_encode($out));
    reply(200, $out);
}

/* ---------- input ---------- */
$url = trim((string) ($_GET['url'] ?? ''));
$psi = ($_GET['mode'] ?? '') === 'psi';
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

/* ---------- Core Web Vitals: Google PageSpeed Insights (key kept in config.php, never sent to browsers) ---------- */
/* ---------- domain age, availability and certificate proof (domain.php) ---------- */
if (in_array($_GET['mode'] ?? '', ['domain', 'firstseen', 'acme'], true)) {
    require_once __DIR__ . '/domain.php';
    $d = (string) ($_GET['domain'] ?? '');
    if (!bump('domain|' . $visitor, 200)) reply(429, ['error' => 'rate_limited', 'message' => 'Too many domain checks in the last hour. Please try again later.']);
    if ($_GET['mode'] === 'domain') reply(200, st_domain_lookup($d));
    if ($_GET['mode'] === 'firstseen') { $h = st_host($d); reply(200, $h ? st_first_seen($h) : ['error' => 'invalid']); }
    reply(200, st_acme_check(($_GET['kind'] ?? '') === 'http' ? 'http' : 'dns', $d, (string) ($_GET['value'] ?? ''), (string) ($_GET['token'] ?? '')));
}

/* ---------- certificate details (SSL checker) ---------- */
if (($_GET['mode'] ?? '') === 'ssl') {
    $host = strtolower((string) (parse_url(preg_match('~^https?://~i', $url) ? $url : 'https://' . $url, PHP_URL_HOST) ?? ''));
    $c = check_url('https://' . $host . '/');
    if (isset($c['error'])) reply(200, $c + ['host' => $host]);
    if (!bump('ssl|' . $visitor, 120)) reply(429, ['error' => 'rate_limited', 'message' => 'Too many certificate checks in the last hour. Please try again later.']);
    $ip = $c['ip'];
    $target = 'ssl://' . (str_contains($ip, ':') ? '[' . $ip . ']' : $ip) . ':443'; // connect to the checked IP, never re-resolve
    $open = function (bool $verify) use ($target, $host) {
        $ctx = stream_context_create(['ssl' => ['peer_name' => $host, 'SNI_enabled' => true, 'verify_peer' => $verify, 'verify_peer_name' => $verify,
            'allow_self_signed' => !$verify, 'capture_peer_cert' => true, 'capture_peer_cert_chain' => true]]);
        $err = ''; $eno = 0;
        set_error_handler(function ($n, $m) use (&$err) { if (!$err || preg_match('~certificate|verify|match|expired|self.signed~i', $m)) $err = $m; return true; });
        $t0 = microtime(true);
        $s = stream_socket_client($target, $eno, $estr, 10, STREAM_CLIENT_CONNECT, $ctx);
        restore_error_handler();
        if (!$s) return ['error' => $err ?: $estr ?: 'connection failed'];
        $meta = stream_get_meta_data($s);
        $params = stream_context_get_params($s);
        fclose($s);
        return ['ms' => (int) round((microtime(true) - $t0) * 1000), 'crypto' => $meta['crypto'] ?? [], 'cert' => $params['options']['ssl']['peer_certificate'] ?? null,
            'chain' => $params['options']['ssl']['peer_certificate_chain'] ?? []];
    };
    $trusted = $open(true);
    $raw = isset($trusted['error']) ? $open(false) : $trusted;
    if (isset($raw['error'])) reply(200, ['error' => 'connect', 'message' => 'No HTTPS connection could be made on port 443: ' . preg_replace('~^stream_socket_client\(\): ~', '', mb_substr($raw['error'], 0, 200)), 'host' => $host]);
    $x = $raw['cert'] ? openssl_x509_parse($raw['cert']) : null;
    if (!$x) reply(200, ['error' => 'upstream', 'message' => 'The server did not send a readable certificate.', 'host' => $host]);
    $san = [];
    foreach (explode(',', (string) ($x['extensions']['subjectAltName'] ?? '')) as $e) if (preg_match('~^\s*DNS:(.+)$~', $e, $m)) $san[] = strtolower(trim($m[1]));
    $matches = false;
    foreach ($san ?: [strtolower((string) ($x['subject']['CN'] ?? ''))] as $n) {
        if ($n === $host || (str_starts_with($n, '*.') && substr_count($host, '.') === substr_count($n, '.') && str_ends_with($host, substr($n, 1)))) { $matches = true; break; }
    }
    $chain = [];
    foreach ($raw['chain'] as $cc) { $p = openssl_x509_parse($cc); if ($p) $chain[] = ['subject' => $p['subject']['CN'] ?? ($p['subject']['O'] ?? ''), 'issuer' => $p['issuer']['CN'] ?? ($p['issuer']['O'] ?? ''), 'validTo' => gmdate('c', (int) $p['validTo_time_t'])]; }
    $pk = openssl_pkey_get_public($raw['cert']);
    $pub = $pk ? (openssl_pkey_get_details($pk) ?: []) : [];
    $keyType = [OPENSSL_KEYTYPE_RSA => 'RSA', OPENSSL_KEYTYPE_EC => 'EC'][$pub['type'] ?? -1] ?? 'other';
    reply(200, [
        'host' => $host, 'ip' => $ip, 'trusted' => !isset($trusted['error']), 'trustError' => isset($trusted['error']) ? preg_replace(['~^stream_socket_client\(\): ~', '~^SSL operation failed with code \d+\. OpenSSL Error messages:\s*~'], '', mb_substr($trusted['error'], 0, 300)) : null,
        'hostnameMatches' => $matches, 'subject' => $x['subject']['CN'] ?? null, 'san' => array_slice($san, 0, 100), 'sanCount' => count($san),
        'issuer' => trim(($x['issuer']['O'] ?? '') . ' ' . (isset($x['issuer']['CN']) ? '(' . $x['issuer']['CN'] . ')' : '')),
        'validFrom' => gmdate('c', (int) $x['validFrom_time_t']), 'validTo' => gmdate('c', (int) $x['validTo_time_t']),
        'daysLeft' => (int) floor(((int) $x['validTo_time_t'] - time()) / 86400), 'signature' => $x['signatureTypeSN'] ?? null,
        'key' => $keyType . (isset($pub['bits']) ? ' ' . $pub['bits'] . '-bit' : ''), 'serial' => $x['serialNumberHex'] ?? null,
        'protocol' => $raw['crypto']['protocol'] ?? null, 'cipher' => $raw['crypto']['cipher_name'] ?? null, 'handshakeMs' => $raw['ms'], 'chain' => $chain,
    ]);
}

if ($psi) {
    $strategy = ($_GET['strategy'] ?? 'mobile') === 'desktop' ? 'desktop' : 'mobile';
    $c = check_url($url);
    if (isset($c['error'])) reply(200, $c + ['url' => $url]);
    $cfg = is_file(__DIR__ . '/config.php') ? (include __DIR__ . '/config.php') : [];
    $key = is_array($cfg) ? (string) ($cfg['psi_key'] ?? '') : '';
    $cacheDir = sys_get_temp_dir() . '/st-seo-psi';
    if (!is_dir($cacheDir)) @mkdir($cacheDir, 0700, true);
    $cacheFile = $cacheDir . '/v2-' . hash('sha256', $strategy . '|' . $url) . '.json';
    if (is_file($cacheFile) && filemtime($cacheFile) > time() - 6 * 3600) {
        $cached = json_decode((string) file_get_contents($cacheFile), true);
        if (is_array($cached)) reply(200, $cached + ['cached' => true]);
    }
    if (!bump('psi|' . $visitor, 60)) reply(429, ['error' => 'rate_limited', 'message' => 'Too many performance checks in the last hour. Please try again later.']);
    // With a key: the project's own quota. Without one (or if Google rejects the key): Google's shared keyless quota.
    $runPsi = function (string $k) use ($url, $strategy) {
        $q = http_build_query(['url' => $url, 'strategy' => $strategy] + ($k !== '' ? ['key' => $k] : [])) . '&category=performance&category=seo&category=accessibility&category=best-practices';
        $ch = curl_init('https://www.googleapis.com/pagespeedonline/v5/runPagespeed?' . $q);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 90, CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS]);
        set_time_limit(150);
        $raw = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        return [$status, is_string($raw) ? json_decode($raw, true) : null];
    };
    [$status, $d] = $runPsi($key);
    $keyNote = $key === '' ? 'keyless' : 'key';
    if ($key !== '' && in_array($status, [400, 403], true) && preg_match('~API key|API_KEY|has not been used|is disabled|blocked~i', (string) ($d['error']['message'] ?? ''))) {
        [$status, $d] = $runPsi('');
        $keyNote = 'key_rejected';
    }
    if ($status !== 200 || !is_array($d) || !isset($d['lighthouseResult'])) {
        $gmsg = is_array($d) && isset($d['error']['message']) ? (string) $d['error']['message'] : '';
        if ($key !== '') $gmsg = str_replace($key, '***', $gmsg);
        if ($keyNote === 'key_rejected') $msg = ['setup', 'Speed tests are not working on our side right now: Google rejected the site\'s PageSpeed API key. The site owner needs to replace it.'];
        elseif ($status === 429) $msg = ['busy', 'Google\'s free PageSpeed service is busy right now. Wait a minute and press Test again.'];
        elseif (preg_match('~FAILED_DOCUMENT_REQUEST|ERRORED_DOCUMENT_REQUEST|NO_FCP|NOT_HTML|DNS~', $gmsg)) $msg = ['page', 'Google could not load this page in its test browser. Check that it opens publicly without a login, then try again.'];
        elseif ($status === 0 || $status >= 500) $msg = ['busy', 'Google\'s PageSpeed service did not answer in time. Please try again in a minute.'];
        else $msg = ['upstream', 'Google PageSpeed Insights could not test this page (code ' . $status . ').'];
        reply(200, ['error' => $msg[0], 'message' => $msg[1], 'url' => $url, 'keyStatus' => $keyNote]);
    }
    $lh = $d['lighthouseResult'];
    $audit = fn(string $id) => $lh['audits'][$id] ?? [];
    $lab = [];
    foreach (['largest-contentful-paint' => 'LCP', 'cumulative-layout-shift' => 'CLS', 'total-blocking-time' => 'TBT',
              'first-contentful-paint' => 'FCP', 'speed-index' => 'SI', 'server-response-time' => 'TTFB'] as $id => $k) {
        $a = $audit($id);
        if ($a) $lab[$k] = ['value' => $a['numericValue'] ?? null, 'display' => $a['displayValue'] ?? '', 'score' => $a['score'] ?? null];
    }
    $field = function ($le) {
        if (!is_array($le) || empty($le['metrics'])) return null;
        $m = [];
        foreach (['LARGEST_CONTENTFUL_PAINT_MS' => 'LCP', 'INTERACTION_TO_NEXT_PAINT' => 'INP', 'CUMULATIVE_LAYOUT_SHIFT_SCORE' => 'CLS',
                  'FIRST_CONTENTFUL_PAINT_MS' => 'FCP', 'EXPERIMENTAL_TIME_TO_FIRST_BYTE' => 'TTFB'] as $id => $k) {
            if (isset($le['metrics'][$id])) $m[$k] = ['p75' => $le['metrics'][$id]['percentile'] ?? null, 'category' => $le['metrics'][$id]['category'] ?? null];
        }
        return ['overall' => $le['overall_category'] ?? null, 'metrics' => $m, 'originFallback' => !empty($le['origin_fallback'])];
    };
    $opps = [];
    foreach ($lh['audits'] as $id => $a) {
        $sav = $a['details']['overallSavingsMs'] ?? ($a['metricSavings']['LCP'] ?? 0);
        if (($a['details']['type'] ?? '') === 'opportunity' && $sav > 0 && ($a['score'] ?? 1) < 0.9) {
            $opps[] = ['id' => $id, 'title' => $a['title'] ?? $id, 'display' => $a['displayValue'] ?? '', 'savingsMs' => (int) $sav];
        }
    }
    usort($opps, fn($x, $y) => $y['savingsMs'] <=> $x['savingsMs']);
    $cats = [];
    foreach ($lh['categories'] ?? [] as $id => $cat) $cats[$id] = isset($cat['score']) ? (int) round($cat['score'] * 100) : null;
    $failed = [];
    foreach (['seo', 'accessibility', 'best-practices'] as $cid) {
        foreach ($lh['categories'][$cid]['auditRefs'] ?? [] as $ref) {
            $a = $lh['audits'][$ref['id']] ?? null;
            if (!$a || !isset($a['score']) || !in_array($a['scoreDisplayMode'] ?? '', ['binary', 'numeric'], true) || $a['score'] >= 1) continue;
            $failed[] = ['category' => $cid, 'id' => $ref['id'], 'title' => (string) ($a['title'] ?? $ref['id']), 'items' => count($a['details']['items'] ?? [])];
        }
    }
    $shot = (string) ($lh['audits']['final-screenshot']['details']['data'] ?? '');
    if (!str_starts_with($shot, 'data:image/') || strlen($shot) > 400000) $shot = null;
    $viewportOk = isset($lh['audits']['viewport']['score']) ? $lh['audits']['viewport']['score'] >= 1 : null;
    $out = ['url' => $url, 'finalUrl' => $lh['finalDisplayedUrl'] ?? ($lh['finalUrl'] ?? $url), 'strategy' => $strategy,
        'fetchTime' => $lh['fetchTime'] ?? null, 'lighthouse' => $lh['lighthouseVersion'] ?? null, 'scores' => $cats, 'lab' => $lab,
        'fieldPage' => $field($d['loadingExperience'] ?? null), 'fieldOrigin' => $field($d['originLoadingExperience'] ?? null),
        'opportunities' => array_slice($opps, 0, 10), 'source' => 'pagespeed-insights', 'keyStatus' => $keyNote,
        'failedAudits' => array_slice($failed, 0, 40), 'screenshot' => $shot, 'viewportOk' => $viewportOk];
    @file_put_contents($cacheFile, json_encode($out, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
    reply(200, $out);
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
