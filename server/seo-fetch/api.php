<?php
/**
 * SocialTush SEO API: free, no key, read only. Answers only from our own link index and public domain records, so it costs nothing to run.
 *
 * REST  GET  api.php?tool=backlinks&domain=example.com
 *       GET  api.php?tool=scores&domains=a.com,b.com        (up to 30)
 *       GET  api.php?tool=domain&domain=example.com         (registration date, age, availability)
 * MCP   POST api.php   Model Context Protocol, streamable HTTP without sessions: initialize, ping, tools/list, tools/call
 *
 * Limit: 120 calls per visitor per hour and 6,000 per hour in total. Nothing is stored except anonymous counters.
 */
declare(strict_types=1);
const API_PER_VISITOR = 120;
const API_TOTAL = 6000;
define('DATA', getenv('ST_SEO_DATA') ?: dirname(__DIR__, 2) . '/st-seo-data');
require_once __DIR__ . '/graph.php';
require_once __DIR__ . '/net.php';
require_once __DIR__ . '/visitor.php';

foreach (['Cache-Control: no-store', 'Content-Type: application/json; charset=utf-8', 'X-Content-Type-Options: nosniff', 'X-Robots-Tag: noindex, nofollow', 'Access-Control-Allow-Origin: *'] as $x) header($x);
function out(int $code, ?array $d): void { http_response_code($code); if ($d !== null) echo json_encode($d, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE); exit; }
$method = $_SERVER['REQUEST_METHOD'] ?? '';
if ($method === 'OPTIONS') { header('Access-Control-Allow-Methods: GET, POST'); header('Access-Control-Allow-Headers: Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id'); header('Access-Control-Max-Age: 86400'); out(204, null); }

final class ApiError extends RuntimeException {}
function spend(): void
{
    $v = hash('sha256', st_visitor($_SERVER)); $h = gmdate('YmdH');
    if (!count_up("api|$v|$h", API_PER_VISITOR)) throw new ApiError('You have used the ' . API_PER_VISITOR . ' free calls for this hour. Please wait for the next hour.', 429);
    if (!count_up("api|all|$h", API_TOTAL)) throw new ApiError('The free API is busy. Please try again next hour.', 429);
}
function graph(): Graph { static $g = null; $g ??= Graph::open(); if (!$g) throw new ApiError('The link index is being updated. Please try again later.', 503); return $g; }
function need(mixed $v): string { $h = is_string($v) ? host_of($v) : null; if (!$h) throw new ApiError('Give a valid domain, for example example.com.', 400); return $h; }
function run(string $tool, array $a): array
{
    if (!in_array($tool, ['backlinks', 'scores', 'domain'], true)) throw new ApiError('Unknown tool. Use backlinks, scores or domain.', 400);
    if ($tool === 'scores') {
        $l = $a['domains'] ?? []; if (is_string($l)) $l = preg_split('~[,|\s]+~', $l, -1, PREG_SPLIT_NO_EMPTY);
        if (!is_array($l) || !$l || count($l) > 30) throw new ApiError('Give 1 to 30 domains.', 400);
        $hosts = array_map('need', array_values($l)); spend(); $g = graph(); $r = [];
        foreach ($hosts as $h) { $f = $g->resolve($h); $x = $f ? $g->node($f[1]) : null; $r[] = ['asked' => $h, 'found' => (bool) $x, 'domain' => $x['domain'] ?? null, 'link_score' => $x['score'] ?? null, 'linking_websites' => $x['in'] ?? null, 'authority_rank' => $x['rank'] ?? null]; }
        return ['source' => 'Common Crawl web graph', 'release' => $g->release, 'results' => $r];
    }
    $h = need($a['domain'] ?? null); spend();
    if ($tool === 'domain') { require_once __DIR__ . '/domain.php'; return st_domain_lookup($h); }
    $g = graph(); $f = $g->resolve($h); $base = ['source' => 'Common Crawl web graph', 'release' => $g->release, 'asked' => $h, 'found' => (bool) $f];
    if (!$f) return $base;
    $n = $g->node($f[1]);
    return $base + ['domain' => $n['domain'], 'link_score' => $n['score'], 'authority_rank' => $n['rank'], 'linking_websites' => $n['in'], 'links_to_websites' => $n['out'],
        'strongest_linking_websites' => array_map(function ($r) use ($g) { $x = $g->node($r); return ['domain' => $x['domain'], 'link_score' => $x['score'], 'linking_websites' => $x['in']]; }, $g->refs($f[1]))];
}

if ($method === 'GET') {
    if (!isset($_GET['tool'])) { if (str_contains((string) ($_SERVER['HTTP_ACCEPT'] ?? ''), 'text/event-stream')) { header('Allow: GET, POST'); out(405, ['error' => 'This MCP server has no event stream. Send POST requests.']); } out(200, ['name' => 'SocialTush SEO API', 'docs' => 'https://socialtush.com/seo#api', 'tools' => ['backlinks', 'scores', 'domain']]); }
    try { out(200, run((string) $_GET['tool'], $_GET)); } catch (ApiError $e) { out($e->getCode(), ['error' => $e->getMessage()]); }
}
if ($method !== 'POST') { header('Allow: GET, POST'); out(405, ['error' => 'Use GET or POST.']); }

/* ---------- MCP ---------- */
$m = json_decode((string) file_get_contents('php://input', false, null, 0, 65536), true);
$id = is_array($m) && array_key_exists('id', $m) && (is_int($m['id']) || is_string($m['id'])) ? $m['id'] : null;
$err = fn(int $c, string $t) => ['jsonrpc' => '2.0', 'id' => $id, 'error' => ['code' => $c, 'message' => $t]];
if (!is_array($m)) out(400, $err(-32700, 'Send one JSON-RPC message.'));
if (array_is_list($m) || ($m['jsonrpc'] ?? '') !== '2.0' || !is_string($m['method'] ?? null)) out(400, $err(-32600, 'Not a valid JSON-RPC 2.0 request.'));
if ($id === null) out(202, null);                                          // a notification needs no answer
$p = is_array($m['params'] ?? null) ? $m['params'] : [];
$ok = fn(array|object $r) => out(200, ['jsonrpc' => '2.0', 'id' => $id, 'result' => $r]);
$one = ['type' => 'object', 'properties' => ['domain' => ['type' => 'string', 'description' => 'A domain such as example.com']], 'required' => ['domain']];
$hint = ['readOnlyHint' => true, 'openWorldHint' => true];
switch ($m['method']) {
    case 'initialize':
        $v = (string) ($p['protocolVersion'] ?? '');
        $ok(['protocolVersion' => in_array($v, ['2025-11-25', '2025-06-18', '2025-03-26'], true) ? $v : '2025-06-18', 'capabilities' => ['tools' => (object) []], 'serverInfo' => ['name' => 'socialtush-seo', 'title' => 'SocialTush SEO', 'version' => '1.0.0'],
            'instructions' => 'Free SEO facts about websites. Links come from the Common Crawl web graph: linking websites, not single links. The link score is 0 to 100 on a log scale.']);
    case 'ping': $ok((object) []);
    case 'tools/list':
        $ok(['tools' => [
            ['name' => 'backlinks', 'title' => 'Backlinks of a website', 'description' => 'Link score, authority rank and up to 100 of the strongest websites that link to a domain.', 'inputSchema' => $one, 'annotations' => $hint],
            ['name' => 'scores', 'title' => 'Compare link scores', 'description' => 'Link score and number of linking websites for up to 30 domains at once.', 'inputSchema' => ['type' => 'object', 'properties' => ['domains' => ['type' => 'array', 'items' => ['type' => 'string'], 'minItems' => 1, 'maxItems' => 30]], 'required' => ['domains']], 'annotations' => $hint],
            ['name' => 'domain', 'title' => 'Domain age and availability', 'description' => 'Registration date, age, expiry and availability of a domain, from the official registry.', 'inputSchema' => $one, 'annotations' => $hint]]]);
    case 'tools/call':
        try { $r = run((string) ($p['name'] ?? ''), is_array($p['arguments'] ?? null) ? $p['arguments'] : []); $ok(['content' => [['type' => 'text', 'text' => json_encode($r, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)]], 'structuredContent' => $r]); }
        catch (ApiError $e) { $ok(['content' => [['type' => 'text', 'text' => $e->getMessage()]], 'isError' => true]); }
    default: out(200, $err(-32601, 'Unknown method.'));
}
