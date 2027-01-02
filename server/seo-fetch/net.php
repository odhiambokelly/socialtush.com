<?php
/** Shared by fetch.php, domain.php and api.php: our name for other servers, the small file cache and the public-address check. */
declare(strict_types=1);
const USER_AGENT = 'Mozilla/5.0 (compatible; SocialTushSEOChecker/1.0; +https://socialtush.com/seo-checker)';

function st_cache(string $name, string $key, int $ttl, ?array $put = null): ?array
{
    $dir = sys_get_temp_dir() . '/st-seo-' . $name;
    if (!is_dir($dir)) @mkdir($dir, 0700, true);
    $f = $dir . '/' . hash('sha256', $key) . '.json';
    if ($put !== null) { @file_put_contents($f, json_encode($put)); return $put; }
    if (is_file($f) && filemtime($f) > time() - $ttl) { $c = json_decode((string) file_get_contents($f), true); if (is_array($c)) return $c; }
    return null;
}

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
