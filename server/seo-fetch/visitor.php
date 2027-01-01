<?php
declare(strict_types=1);
/**
 * Who is asking, for the per-visitor limits in fetch.php and data.php.
 * Normally the connecting address. For our relay (server/seo-relay) it is the visitor address the relay sends, believed only
 * when the connection comes from Cloudflare and carries CF-Worker: socialtush.com, which Cloudflare sets itself and other
 * people's Workers cannot fake. X-Forwarded-For is ignored: anyone can write anything in it.
 */
const ST_CLOUDFLARE = [ // https://www.cloudflare.com/ips/
    '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20',
    '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
    '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32',
];
function st_in_range(string $ip, string $range): bool
{
    [$net, $bits] = explode('/', $range); $a = @inet_pton($ip); $b = inet_pton($net);
    if ($a === false || strlen($a) !== strlen($b)) return false;
    $bytes = intdiv((int) $bits, 8); $rest = (int) $bits % 8;
    if (strncmp($a, $b, $bytes) !== 0) return false;
    $mask = $rest ? (0xFF << (8 - $rest)) & 0xFF : 0;
    return $rest === 0 || (ord($a[$bytes]) & $mask) === (ord($b[$bytes]) & $mask);
}
function st_visitor(array $s): string
{
    $peer = (string) ($s['REMOTE_ADDR'] ?? ''); $sent = (string) ($s['HTTP_X_ST_VISITOR'] ?? '');
    if ($sent !== '' && ($s['HTTP_CF_WORKER'] ?? '') === 'socialtush.com' && filter_var($sent, FILTER_VALIDATE_IP))
        foreach (ST_CLOUDFLARE as $r) if (st_in_range($peer, $r)) return $sent;
    return $peer;
}
