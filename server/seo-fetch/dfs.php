<?php
/**
 * SocialTush SEO checker: DataForSEO proxy (search volume, competitors, rank check, backlinks).
 *
 * The API login/password stay in config.php on the server and are never sent to browsers.
 * Only five fixed DataForSEO endpoints can be called, with validated parameters.
 * Money safety: a daily budget for the whole site and per visitor, checked before every call
 * with a cost estimate and updated with the real cost DataForSEO reports; results are cached
 * (24 h, backlinks 72 h) so repeat lookups cost nothing.
 *
 * POST dfs.php  JSON body {action, ...}
 *   volume    {keywords[], location, language}          -> Labs keyword_overview (volume, CPC, competition, difficulty, intent)
 *   ranked    {domain, location, language}              -> Labs ranked_keywords (top 100 by volume)
 *   gap       {domain, competitor, location, language}  -> Labs domain_intersection (competitor ranks, you don't)
 *   serp      {keyword, domain, location, language, device} -> SERP organic live advanced, top 100
 *   backlinks {domain}                                  -> Backlinks summary + referring domains + anchors
 */
declare(strict_types=1);

const ALLOWED_ORIGINS = ['https://socialtush.com', 'https://www.socialtush.com', 'http://localhost:8771', 'http://127.0.0.1:8771'];
const API = 'https://api.dataforseo.com/v3/';
const LOCATIONS = ['Kenya', 'Uganda', 'Tanzania', 'Rwanda', 'Nigeria', 'Ghana', 'South Africa', 'Egypt', 'United States', 'United Kingdom',
    'Canada', 'Australia', 'India', 'Pakistan', 'United Arab Emirates', 'Germany', 'France', 'Spain', 'Brazil'];
const LANGUAGES = ['en', 'sw', 'fr', 'es', 'pt', 'de', 'ar', 'hi'];

header('Cache-Control: no-store, max-age=0');
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('X-Robots-Tag: noindex, nofollow');

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowed = in_array($origin, ALLOWED_ORIGINS, true);
if ($allowed) { header('Access-Control-Allow-Origin: ' . $origin); header('Vary: Origin'); }
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
    header('Access-Control-Allow-Methods: POST');
    header('Access-Control-Allow-Headers: Content-Type');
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
function fail(string $code, string $message): void { reply(200, ['error' => $code, 'message' => $message]); }

if (!$allowed) reply(403, ['error' => 'forbidden', 'message' => 'This service only answers the SocialTush SEO checker.']);
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') reply(405, ['error' => 'method', 'message' => 'Use POST.']);

$cfg = is_file(__DIR__ . '/config.php') ? (include __DIR__ . '/config.php') : [];
$login = is_array($cfg) ? (string) ($cfg['dfs_login'] ?? '') : '';
$password = is_array($cfg) ? (string) ($cfg['dfs_password'] ?? '') : '';
$budgetDay = is_array($cfg) ? (float) ($cfg['dfs_daily_budget_usd'] ?? 1.0) : 1.0;
$budgetVisitor = is_array($cfg) ? (float) ($cfg['dfs_visitor_budget_usd'] ?? 0.25) : 0.25;
// zero-cost check used by the page to decide whether to show the paid-data tools
if ((json_decode((string) file_get_contents('php://input', false, null, 0, 4096), true)['action'] ?? '') === 'status') reply(200, ['configured' => $login !== '' && $password !== '']);
if ($login === '' || $password === '') fail('not_configured', 'Search volume, competitor, ranking and backlink data need a DataForSEO account, which has not been connected yet.');

/* ---------- input ---------- */
$raw = file_get_contents('php://input', false, null, 0, 65536);
$in = json_decode((string) $raw, true);
if (!is_array($in)) fail('invalid', 'Bad request.');
$action = (string) ($in['action'] ?? '');

function domain_of($v): string
{
    $d = strtolower(trim((string) $v));
    $d = preg_replace('~^[a-z]+://~', '', $d);
    $d = preg_replace('~[/?#].*$~', '', $d);
    $d = preg_replace('~:\d+$~', '', $d);
    $d = preg_replace('~^www\.~', '', $d);
    if (strlen($d) > 253 || !preg_match('~^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$~', $d)) fail('invalid', 'Enter a valid domain, e.g. example.com.');
    return $d;
}
function keyword_of($v): string
{
    $k = mb_strtolower(trim(preg_replace('~\s+~u', ' ', (string) $v)));
    if ($k === '' || mb_strlen($k) > 80 || count(explode(' ', $k)) > 10) fail('invalid', 'Keywords must be 1–10 words and up to 80 characters.');
    return $k;
}
$location = in_array($in['location'] ?? 'Kenya', LOCATIONS, true) ? $in['location'] : 'Kenya';
$language = in_array($in['language'] ?? 'en', LANGUAGES, true) ? $in['language'] : 'en';

/* ---------- build the request (fixed endpoints only) ---------- */
$calls = []; // list of [path, task, estimated cost USD]
$ttl = 86400;
switch ($action) {
    case 'volume':
        $kws = array_values(array_unique(array_map('keyword_of', array_slice((array) ($in['keywords'] ?? []), 0, 300))));
        if (!$kws) fail('invalid', 'No keywords to look up.');
        $calls[] = ['dataforseo_labs/google/keyword_overview/live', ['keywords' => $kws, 'location_name' => $location, 'language_code' => $language], 0.012 + 0.00012 * count($kws)];
        break;
    case 'ranked':
        $calls[] = ['dataforseo_labs/google/ranked_keywords/live', ['target' => domain_of($in['domain'] ?? ''), 'location_name' => $location, 'language_code' => $language,
            'limit' => 100, 'item_types' => ['organic'], 'order_by' => ['keyword_data.keyword_info.search_volume,desc']], 0.024];
        break;
    case 'gap':
        $calls[] = ['dataforseo_labs/google/domain_intersection/live', ['target1' => domain_of($in['competitor'] ?? ''), 'target2' => domain_of($in['domain'] ?? ''),
            'intersections' => false, 'location_name' => $location, 'language_code' => $language, 'item_types' => ['organic'], 'limit' => 100,
            'order_by' => ['keyword_data.keyword_info.search_volume,desc']], 0.024];
        break;
    case 'serp':
        $calls[] = ['serp/google/organic/live/advanced', ['keyword' => keyword_of($in['keyword'] ?? ''), 'location_name' => $location, 'language_code' => $language,
            'device' => ($in['device'] ?? '') === 'mobile' ? 'mobile' : 'desktop', 'depth' => 100], 0.02];
        domain_of($in['domain'] ?? ''); // validated; matching happens in the browser
        break;
    case 'backlinks':
        $t = domain_of($in['domain'] ?? '');
        $calls[] = ['backlinks/summary/live', ['target' => $t, 'include_subdomains' => true, 'rank_scale' => 'one_hundred'], 0.025];
        $calls[] = ['backlinks/referring_domains/live', ['target' => $t, 'limit' => 50, 'order_by' => ['rank,desc'], 'rank_scale' => 'one_hundred'], 0.026];
        $calls[] = ['backlinks/anchors/live', ['target' => $t, 'limit' => 50, 'order_by' => ['backlinks,desc'], 'rank_scale' => 'one_hundred'], 0.026];
        $ttl = 3 * 86400;
        break;
    default:
        fail('invalid', 'Unknown action.');
}

/* ---------- cache ---------- */
$dir = sys_get_temp_dir() . '/st-seo-dfs';
if (!is_dir($dir)) @mkdir($dir, 0700, true);
$cacheFile = $dir . '/c-' . hash('sha256', json_encode($calls)) . '.json';
if (is_file($cacheFile) && filemtime($cacheFile) > time() - $ttl) {
    $c = json_decode((string) file_get_contents($cacheFile), true);
    if (is_array($c)) reply(200, $c + ['cached' => true, 'cost' => 0]);
}

/* ---------- budget (estimate before, real cost after) ---------- */
$visitor = hash('sha256', 'st-dfs|' . ($_SERVER['REMOTE_ADDR'] ?? '') . '|' . trim(explode(',', (string) ($_SERVER['HTTP_X_FORWARDED_FOR'] ?? ''))[0]));
$spendFile = $dir . '/spend-' . gmdate('Ymd') . '.json';
function spend(string $file, string $visitor, float $add, float $estimate, float $day, float $per): bool
{
    $fh = @fopen($file, 'c+');
    if (!$fh) return false;
    flock($fh, LOCK_EX);
    $d = json_decode((string) stream_get_contents($fh), true);
    if (!is_array($d)) $d = ['total' => 0.0, 'v' => []];
    $ok = true;
    if ($estimate > 0) {
        $ok = ($d['total'] + $estimate) <= $day && (($d['v'][$visitor] ?? 0) + $estimate) <= $per;
    } else {
        $d['total'] += $add;
        $d['v'][$visitor] = ($d['v'][$visitor] ?? 0) + $add;
        ftruncate($fh, 0); rewind($fh); fwrite($fh, json_encode($d));
    }
    flock($fh, LOCK_UN); fclose($fh);
    return $ok;
}
$estimate = array_sum(array_column($calls, 2));
if (!spend($spendFile, $visitor, 0, $estimate, $budgetDay, $budgetVisitor)) {
    fail('budget', 'Today\'s free allowance for paid SEO data has been used up. Please try again tomorrow.');
}

/* ---------- call DataForSEO ---------- */
$results = [];
$cost = 0.0;
foreach ($calls as [$path, $task]) {
    $ch = curl_init(API . $path);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_POSTFIELDS => json_encode([$task]),
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'], CURLOPT_USERPWD => $login . ':' . $password,
        CURLOPT_TIMEOUT => 60, CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS]);
    set_time_limit(120);
    $body = curl_exec($ch);
    $http = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    $d = is_string($body) ? json_decode($body, true) : null;
    $cost += (float) ($d['cost'] ?? 0);
    $task0 = $d['tasks'][0] ?? null;
    $code = (int) ($task0['status_code'] ?? ($d['status_code'] ?? 0));
    if (!is_array($d) || ($d['status_code'] ?? 0) !== 20000 || $code !== 20000) {
        spend($spendFile, $visitor, $cost, 0, $budgetDay, $budgetVisitor);
        $msg = (string) ($task0['status_message'] ?? ($d['status_message'] ?? 'No answer'));
        $friendly = in_array($code, [40200, 40210, 40203], true) ? 'The DataForSEO account balance is too low.' :
            (in_array($code, [40202, 40209], true) ? 'Too many requests right now. Please try again in a minute.' : 'DataForSEO could not answer (' . $code . ': ' . mb_substr($msg, 0, 200) . ').');
        fail('upstream', $friendly);
    }
    $results[$path] = $task0['result'] ?? [];
}
spend($spendFile, $visitor, $cost, 0, $budgetDay, $budgetVisitor);

$out = ['action' => $action, 'location' => $location, 'language' => $language, 'source' => 'DataForSEO', 'fetchedAt' => gmdate('c'), 'results' => $results];
@file_put_contents($cacheFile, json_encode($out, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
reply(200, $out + ['cost' => round($cost, 4)]);
