<?php
/**
 * SocialTush /seo page: link index and Google results. Free sources only; this file never calls a paid API.
 *
 * GET  data.php?mode=status                      what is available (no keys are ever returned)
 * GET  data.php?mode=links&domain=example.com    referring domains, link score, ranks   (Common Crawl web graph, local index)
 * GET  data.php?mode=scores&domains=a.com|b.com  link score and referring-domain count for up to 30 domains
 * GET  data.php?mode=serp&q=&gl=&hl=&device=&page=1..3[&peek=1]  Google organic results (SerpApi free plan)
 *
 * Google results cost one of the free monthly searches, so every answer is kept for 7 days and shared, each visitor
 * and each day has a cap, and the service stops while a few free searches are still left. peek=1 never spends one.
 */
declare(strict_types=1);

const ALLOWED_ORIGINS = ['https://socialtush.com', 'https://www.socialtush.com', 'http://localhost:8771', 'http://127.0.0.1:8771'];
const BLOCK = 128;
const PART = 1073741824;
const SERP_TTL = 604800;      // 7 days
const SERP_KEEP = 3;          // stop while this many free searches are left
const SERP_PER_VISITOR = 10;  // new searches per visitor per day
const SERP_PER_DAY = 40;      // new searches per day for everybody

header('Cache-Control: no-store, max-age=0');
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('X-Robots-Tag: noindex, nofollow');
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowed = in_array($origin, ALLOWED_ORIGINS, true);
if ($allowed) { header('Access-Control-Allow-Origin: ' . $origin); header('Vary: Origin'); }

function reply(int $code, array $data): void
{
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}
function fail(string $code, string $message, array $more = []): void { reply(200, ['error' => $code, 'message' => $message] + $more); }
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') { header('Access-Control-Allow-Methods: GET'); header('Access-Control-Max-Age: 86400'); http_response_code(204); exit; }
if (!$allowed) reply(403, ['error' => 'forbidden', 'message' => 'This service only answers the SocialTush SEO tools.']);
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') reply(405, ['error' => 'method', 'message' => 'Use GET.']);

$cfg = is_file(__DIR__ . '/config.php') ? (include __DIR__ . '/config.php') : [];
if (!is_array($cfg)) $cfg = [];
// outside the public web folder: <domain folder>/st-seo-data
define('DATA', getenv('ST_SEO_DATA') ?: dirname(__DIR__, 2) . '/st-seo-data');
$serpKey = (string) ($cfg['serpapi_key'] ?? (getenv('ST_SERP_KEY') ?: ''));
define('SERP_BASE', PHP_SAPI === 'cli-server' && getenv('ST_SERP_BASE') ? getenv('ST_SERP_BASE') : 'https://serpapi.com');

/* ---------- counters (hashed visitor, no addresses stored) ---------- */
function store(string $sub): string { $d = DATA . '/' . $sub; if (!is_dir($d)) @mkdir($d, 0700, true); return $d; }
/** Adds $add to a counter when the result stays within $limit. Returns false when it would not, or when it cannot be stored. */
function count_up(string $name, int $limit, int $add = 1): bool
{
    $fh = @fopen(store('count') . '/' . hash('sha256', 'st|' . $name), 'c+');
    if (!$fh) return false;
    flock($fh, LOCK_EX);
    $n = (int) stream_get_contents($fh);
    $ok = $n + $add <= $limit;
    if ($ok) { ftruncate($fh, 0); rewind($fh); fwrite($fh, (string) max(0, $n + $add)); }
    flock($fh, LOCK_UN); fclose($fh);
    return $ok;
}
if (random_int(1, 200) === 1) foreach (glob(store('count') . '/*') ?: [] as $f) if (filemtime($f) < time() - 3 * 86400) @unlink($f);
$visitor = hash('sha256', (string) ($_SERVER['REMOTE_ADDR'] ?? '') . '|' . trim(explode(',', (string) ($_SERVER['HTTP_X_FORWARDED_FOR'] ?? ''))[0]));

/* ---------- link index (Common Crawl domain graph) ---------- */
function u32(string $s, int $i): int { return unpack('V', $s, $i * 4)[1]; }
final class Graph
{
    public int $n; public int $blocks; public string $release;
    private $idx; private array $parts = []; private array $cache = [];
    public static function open(): ?Graph
    {
        $m = is_file(DATA . '/links/meta.json') ? json_decode((string) file_get_contents(DATA . '/links/meta.json'), true) : null;
        if (!is_array($m) || !is_file(DATA . '/links/graph.idx')) return null;
        $g = new Graph(); $g->n = (int) $m['domains']; $g->release = (string) $m['release']; $g->blocks = intdiv($g->n + BLOCK - 1, BLOCK);
        $g->idx = fopen(DATA . '/links/graph.idx', 'rb');
        return $g->idx ? $g : null;
    }
    private function block(int $j): array
    {
        if (isset($this->cache[$j])) return $this->cache[$j];
        fseek($this->idx, $j * 8);
        [, $a, $b] = unpack('P2', (string) fread($this->idx, 16)) + [0, 0, 0];
        $p = intdiv($a, PART); $at = $a % PART; $len = min($b - $a, PART - $at);
        $this->parts[$p] ??= fopen(DATA . sprintf('/links/graph-%02d.bin', $p), 'rb');
        fseek($this->parts[$p], $at);
        $buf = '';
        while (strlen($buf) < $len && !feof($this->parts[$p])) $buf .= fread($this->parts[$p], $len - strlen($buf));
        $raw = gzinflate($buf);
        if ($raw === false) throw new RuntimeException('index block ' . $j);
        $nl = u32($raw, 0);
        if (count($this->cache) > 400) $this->cache = [];
        return $this->cache[$j] = [explode("\n", substr($raw, 4, $nl)), substr($raw, 4 + $nl)];
    }
    public static function rev(string $d): string { return implode('.', array_reverse(explode('.', $d))); }
    public function find(string $domain): ?int
    {
        $k = self::rev($domain); $lo = 0; $hi = $this->blocks - 1;
        while ($lo < $hi) { $mid = intdiv($lo + $hi + 1, 2); if (strcmp($this->block($mid)[0][0], $k) <= 0) $lo = $mid; else $hi = $mid - 1; }
        $i = array_search($k, $this->block($lo)[0], true);
        return $i === false ? null : $lo * BLOCK + $i;
    }
    /** The graph lists registered domains (example.co.ke), so blog.example.co.ke is looked up as its parent. */
    public function resolve(string $host): ?array
    {
        $l = explode('.', $host);
        while (count($l) >= 2) {
            if (count($l) === 2 && strlen($l[1]) === 2 && preg_match('~^(co|com|org|net|ac|go|gov|or|ne|edu|sc|me|info|mobi)$~', $l[0])) return null;
            $d = implode('.', $l); $id = $this->find($d);
            if ($id !== null) return [$d, $id];
            array_shift($l);
        }
        return null;
    }
    public function node(int $id): array
    {
        [$names, $x] = $this->block(intdiv($id, BLOCK)); $i = $id % BLOCK; $c = fn(int $col) => u32($x, $col * BLOCK + $i);
        $r = $c(0);
        return ['domain' => self::rev($names[$i]), 'rank' => $r ?: null, 'pagerank' => $c(1) ?: null, 'hosts' => $c(2), 'in' => $c(3), 'out' => $c(4), 'score' => $this->score($r)];
    }
    public function refs(int $id): array
    {
        [, $x] = $this->block(intdiv($id, BLOCK)); $i = $id % BLOCK; $base = 5 * BLOCK * 4; $skip = 0;
        for ($k = 0; $k < $i; $k++) $skip += ord($x[$base + $k]);
        $n = ord($x[$base + $i]);
        return $n ? array_values(unpack('V' . $n, $x, $base + BLOCK + $skip * 4)) : [];
    }
    /** 0-100 on a log scale: 100 is the best-connected domain on the web, 0 the last one. */
    public function score(int $rank): ?int { return $rank > 0 ? (int) round(100 * (1 - log($rank) / log($this->n))) : null; }
}
function host_of(string $v): ?string
{
    $d = strtolower(trim($v));
    $d = preg_replace(['~^[a-z][a-z0-9+.-]*://~', '~[/?#].*$~s', '~^[^@]*@~', '~:\d+$~', '~\.$~'], '', $d);
    if (preg_match('~[^\x20-\x7e]~', $d)) $d = (string) idn_to_ascii($d, IDNA_DEFAULT, INTL_IDNA_VARIANT_UTS46);
    $d = preg_replace('~^www\.(?=[^.]+\.)~', '', $d);
    return strlen($d) <= 253 && preg_match('~^(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$~', $d) ? $d : null;
}

/* ---------- SerpApi (free plan) ---------- */
function serp_http(string $path, array $q, int $timeout): array
{
    $ch = curl_init(SERP_BASE . $path . '?' . http_build_query($q));
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => $timeout, CURLOPT_CONNECTTIMEOUT => 8, CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_USERAGENT => 'SocialTushSEO/1.0'] + (SERP_BASE === 'https://serpapi.com' ? [CURLOPT_PROTOCOLS => CURLPROTO_HTTPS] : []));
    $raw = curl_exec($ch); $st = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE); curl_close($ch);
    return [$st, is_string($raw) ? json_decode($raw, true) : null];
}
/** Free searches left this month according to SerpApi itself (the account check is free), cached for 2 minutes. */
function serp_left(string $key, bool $fresh = false): ?int
{
    $f = store('serp') . '/account.json';
    if (!$fresh && is_file($f) && filemtime($f) > time() - 120) { $a = json_decode((string) file_get_contents($f), true); if (is_array($a) && array_key_exists('left', $a)) return $a['left']; }
    [$st, $j] = serp_http('/account.json', ['api_key' => $key], 12);
    $left = $st === 200 && isset($j['plan_searches_left']) ? (int) $j['plan_searches_left'] : null;
    @file_put_contents($f, json_encode(['left' => $left]), LOCK_EX);
    return $left;
}

$mode = (string) ($_GET['mode'] ?? '');
$graph = in_array($mode, ['status', 'links', 'scores', 'serp'], true) ? Graph::open() : null;

if ($mode === 'status') {
    $left = $serpKey !== '' ? serp_left($serpKey) : null;
    reply(200, ['links' => $graph ? ['release' => $graph->release, 'domains' => $graph->n] : null,
        'serp' => $serpKey === '' ? null : ['left' => $left, 'available' => $left !== null && $left > SERP_KEEP, 'perVisitor' => SERP_PER_VISITOR]]);
}

if ($mode === 'links' || $mode === 'scores') {
    if (!$graph) fail('not_ready', 'The link index is being updated. Please try again later.');
    if (!count_up('links|' . $visitor . '|' . gmdate('YmdH'), 600)) reply(429, ['error' => 'rate_limited', 'message' => 'Too many lookups in the last hour. Please try again later.']);
    if ($mode === 'scores') {
        $out = [];
        foreach (array_slice(explode('|', (string) ($_GET['domains'] ?? '')), 0, 30) as $v) {
            $h = host_of($v); if (!$h) continue;
            $f = $graph->resolve($h); $x = $f ? $graph->node($f[1]) : null;
            $out[$v] = $x ? ['domain' => $x['domain'], 'score' => $x['score'], 'in' => $x['in'], 'rank' => $x['rank']] : null;
        }
        reply(200, ['release' => $graph->release, 'domains' => (object) $out]);
    }
    $h = host_of((string) ($_GET['domain'] ?? ''));
    if (!$h) fail('invalid', 'Enter a valid domain, e.g. example.com.');
    $f = $graph->resolve($h);
    $base = ['asked' => $h, 'release' => $graph->release, 'total' => $graph->n, 'source' => 'Common Crawl web graph'];
    if (!$f) reply(200, $base + ['found' => false, 'domain' => $h]);
    $refs = [];
    foreach ($graph->refs($f[1]) as $r) { $x = $graph->node($r); $refs[] = ['domain' => $x['domain'], 'score' => $x['score'], 'rank' => $x['rank'], 'in' => $x['in'], 'out' => $x['out']]; }
    reply(200, $base + ['found' => true] + $graph->node($f[1]) + ['refs' => $refs]);
}

if ($mode === 'serp') {
    $q = mb_strtolower(trim((string) preg_replace('~\s+~u', ' ', (string) ($_GET['q'] ?? ''))));
    if ($q === '' || mb_strlen($q) > 100) fail('invalid', 'Enter a keyword of up to 100 characters.');
    $gl = preg_match('~^[a-z]{2}$~', (string) ($_GET['gl'] ?? '')) ? $_GET['gl'] : 'us';
    $hl = preg_match('~^[a-z]{2}$~', (string) ($_GET['hl'] ?? '')) ? $_GET['hl'] : 'en';
    $device = ($_GET['device'] ?? '') === 'mobile' ? 'mobile' : 'desktop';
    $page = max(1, min(3, (int) ($_GET['page'] ?? 1)));
    $file = store('serp') . '/' . hash('sha256', "$q|$gl|$hl|$device|$page") . '.json';
    $finish = function (array $d) use ($graph): void {
        foreach ($d['organic'] as &$o) {
            $h = host_of($o['link']); $f = $graph && $h ? $graph->resolve($h) : null; $x = $f ? $graph->node($f[1]) : null;
            $o += ['host' => $h, 'score' => $x['score'] ?? null, 'in' => $x['in'] ?? null];
        }
        reply(200, $d);
    };
    $saved = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;
    if (is_array($saved) && filemtime($file) > time() - SERP_TTL) $finish($saved + ['cached' => true]);
    if (!empty($_GET['peek'])) fail('not_saved', 'No saved result.');
    if ($serpKey === '') fail('not_configured', 'Google results are not connected yet.');
    $lock = fopen($file . '.lock', 'c'); flock($lock, LOCK_EX);           // two visitors asking the same thing spend one search
    clearstatcache(); $saved = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;
    if (is_array($saved) && filemtime($file) > time() - SERP_TTL) $finish($saved + ['cached' => true]);
    $left = serp_left($serpKey, true);
    if ($left === null) fail('upstream', 'The Google results service is not answering right now. Please try again later.');
    if ($left <= SERP_KEEP) fail('quota', 'This month\'s free Google searches are used up. They renew every month; saved results still open.');
    $day = gmdate('Ymd');
    if (!count_up("serp|$visitor|$day", SERP_PER_VISITOR)) fail('visitor_limit', 'You have used your ' . SERP_PER_VISITOR . ' new Google searches for today. Saved results still open.');
    if (!count_up("serp|all|$day", SERP_PER_DAY)) { count_up("serp|$visitor|$day", PHP_INT_MAX, -1); fail('day_limit', 'Today\'s shared free Google searches are used up. Please try again tomorrow.'); }
    [$st, $j] = serp_http('/search.json', ['engine' => 'google', 'q' => $q, 'gl' => $gl, 'hl' => $hl, 'device' => $device, 'google_domain' => 'google.com', 'start' => ($page - 1) * 10, 'api_key' => $serpKey], 60);
    $none = is_array($j) && str_contains((string) ($j['error'] ?? ''), "hasn't returned any results");
    if ($st !== 200 || !is_array($j) || (isset($j['error']) && !$none)) {
        count_up("serp|$visitor|$day", PHP_INT_MAX, -1); count_up("serp|all|$day", PHP_INT_MAX, -1);
        fail('upstream', $st === 429 ? 'Too many Google searches this hour. Please try again in an hour.' : 'Google results could not be loaded right now (HTTP ' . $st . ').');
    }
    $organic = [];
    foreach (($j['organic_results'] ?? []) as $o) if (!empty($o['link']) && preg_match('~^https?://~i', (string) $o['link']))
        $organic[] = ['pos' => ($page - 1) * 10 + (int) ($o['position'] ?? count($organic) + 1), 'title' => (string) ($o['title'] ?? ''), 'link' => (string) $o['link'], 'snippet' => mb_substr((string) ($o['snippet'] ?? ''), 0, 300)];
    $features = [];
    foreach (['ads' => 'Ads', 'ai_overview' => 'AI overview', 'answer_box' => 'Answer box', 'knowledge_graph' => 'Knowledge panel', 'local_results' => 'Map results', 'related_questions' => 'People also ask',
        'shopping_results' => 'Shopping', 'inline_videos' => 'Videos', 'inline_images' => 'Images', 'top_stories' => 'Top stories', 'discussions_and_forums' => 'Forums'] as $k => $label) if (!empty($j[$k])) $features[] = $label;
    $d = ['q' => $q, 'gl' => $gl, 'hl' => $hl, 'device' => $device, 'page' => $page, 'organic' => $organic, 'features' => $features,
        'results' => isset($j['search_information']['total_results']) ? (int) $j['search_information']['total_results'] : null,
        'questions' => array_slice(array_values(array_filter(array_map(fn($x) => (string) ($x['question'] ?? ''), $j['related_questions'] ?? []))), 0, 8),
        'related' => array_slice(array_values(array_filter(array_map(fn($x) => (string) ($x['query'] ?? ''), $j['related_searches'] ?? []))), 0, 10),
        'source' => 'Google, through SerpApi', 'fetchedAt' => gmdate('c')];
    file_put_contents($file, json_encode($d, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE), LOCK_EX);
    @unlink(store('serp') . '/account.json');
    flock($lock, LOCK_UN); @unlink($file . '.lock');
    $finish($d);
}
reply(400, ['error' => 'invalid', 'message' => 'Unknown request.']);
