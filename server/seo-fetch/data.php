<?php
/**
 * SocialTush /seo page: link index and Google results. Free sources only; this file never calls a paid API.
 *
 * GET  data.php?mode=status                      what is available (no keys are ever returned)
 * GET  data.php?mode=links&domain=example.com    referring domains, link score, ranks   (Common Crawl web graph, local index)
 * GET  data.php?mode=scores&domains=a.com|b.com  link score and referring-domain count for up to 30 domains
 * GET  data.php?mode=serp&q=&gl=&hl=&device=&page=1..3[&peek=1][&fresh=1]  Google organic results (SerpApi free plan)
 * GET  data.php?mode=serphist&q=&gl=&hl=&device=  result pages saved for a keyword, newest first (never spends a search)
 *
 * Google results cost one of the free monthly searches, so every answer is kept for 7 days and shared (fresh=1: 1 day), each visitor
 * and each day has a cap, and the service stops while a few free searches are still left. peek=1 never spends one.
 */
declare(strict_types=1);

const ALLOWED_ORIGINS = ['https://socialtush.com', 'https://www.socialtush.com', 'http://localhost:8771', 'http://127.0.0.1:8771'];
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

require_once __DIR__ . '/graph.php';
if (random_int(1, 200) === 1) foreach (glob(store('count') . '/*') ?: [] as $f) if (filemtime($f) < time() - 3 * 86400) @unlink($f);
require_once __DIR__ . '/visitor.php';
$visitor = hash('sha256', st_visitor($_SERVER));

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
$graph = in_array($mode, ['status', 'links', 'scores', 'serp', 'serphist'], true) ? Graph::open() : null;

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

if ($mode === 'serp' || $mode === 'serphist') {
    $q = mb_strtolower(trim((string) preg_replace('~\s+~u', ' ', (string) ($_GET['q'] ?? ''))));
    if ($q === '' || mb_strlen($q) > 100) fail('invalid', 'Enter a keyword of up to 100 characters.');
    $gl = preg_match('~^[a-z]{2}$~', (string) ($_GET['gl'] ?? '')) ? $_GET['gl'] : 'us';
    $hl = preg_match('~^[a-z]{2}$~', (string) ($_GET['hl'] ?? '')) ? $_GET['hl'] : 'en';
    $device = ($_GET['device'] ?? '') === 'mobile' ? 'mobile' : 'desktop';
    $page = max(1, min(3, (int) ($_GET['page'] ?? 1)));
    $file = store('serp') . '/' . hash('sha256', "$q|$gl|$hl|$device|$page") . '.json';
    $hist = store('serp/hist') . '/' . basename($file, '.json');
    $keep = function (array $d) use ($hist): void {                       // one small copy per day, for the history of a keyword
        $day = substr((string) ($d['fetchedAt'] ?? ''), 0, 10); if (!preg_match('~^\d{4}-\d\d-\d\d$~', $day) || is_file("$hist/$day.json")) return;
        if (!is_dir($hist)) @mkdir($hist, 0700, true);
        @file_put_contents("$hist/$day.json", json_encode(['fetchedAt' => $d['fetchedAt'], 'features' => $d['features'] ?? [], 'organic' => array_map(fn($o) => ['pos' => $o['pos'], 'title' => $o['title'], 'link' => $o['link']], $d['organic'])], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE), LOCK_EX);
        foreach (array_slice(array_reverse(glob($hist . '/*.json') ?: []), 60) as $old) @unlink($old);
    };
    $ttl = !empty($_GET['fresh']) ? 86400 : SERP_TTL;
    $finish = function (array $d) use ($graph): void {
        foreach ($d['organic'] as &$o) {
            $h = host_of($o['link']); $f = $graph && $h ? $graph->resolve($h) : null; $x = $f ? $graph->node($f[1]) : null;
            $o += ['host' => $h, 'score' => $x['score'] ?? null, 'in' => $x['in'] ?? null];
        }
        reply(200, $d);
    };
    $saved = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;
    if (is_array($saved)) $keep($saved);
    if ($mode === 'serphist') {
        if (!count_up('hist|' . $visitor . '|' . gmdate('YmdH'), 300)) reply(429, ['error' => 'rate_limited', 'message' => 'Too many lookups in the last hour. Please try again later.']);
        $all = array_values(array_filter(array_map(fn($f) => json_decode((string) file_get_contents($f), true), array_reverse(glob($hist . '/*.json') ?: [])), 'is_array'));
        reply(200, ['q' => $q, 'gl' => $gl, 'hl' => $hl, 'device' => $device, 'history' => $all]);
    }
    if (is_array($saved) && filemtime($file) > time() - $ttl) $finish($saved + ['cached' => true]);
    if (!empty($_GET['peek'])) fail('not_saved', 'No saved result.');
    if ($serpKey === '') fail('not_configured', 'Google results are not connected yet.');
    $lock = fopen($file . '.lock', 'c'); flock($lock, LOCK_EX);           // two visitors asking the same thing spend one search
    clearstatcache(); $saved = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;
    if (is_array($saved) && filemtime($file) > time() - $ttl) $finish($saved + ['cached' => true]);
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
    $keep($d);
    @unlink(store('serp') . '/account.json');
    flock($lock, LOCK_UN); @unlink($file . '.lock');
    $finish($d);
}
reply(400, ['error' => 'invalid', 'message' => 'Unknown request.']);
