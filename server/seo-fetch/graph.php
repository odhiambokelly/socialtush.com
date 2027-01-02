<?php
/**
 * Shared by data.php (website) and api.php (public API): counters and the Common Crawl link index.
 * The including file defines DATA, the private data folder, first.
 */
declare(strict_types=1);
if (!defined('DATA')) { http_response_code(404); exit; }
const BLOCK = 128;
const PART = 1073741824;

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
