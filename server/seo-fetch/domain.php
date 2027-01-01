<?php
/**
 * SocialTush domain lookup, used by fetch.php?mode=domain, mode=firstseen and mode=acme (it prints nothing by itself).
 *
 * Asks the official registry of the domain's ending: RDAP first, then WHOIS (port 43). The servers come only from IANA's
 * lists and the short lists of official servers below, never from a registrar's or visitor's text. Three honest answers:
 *   registered | available | unknown   (a timeout, a limit or a text we do not understand is always "unknown")
 */
declare(strict_types=1);

const ST_RDAP_EXTRA = ['ch' => 'https://rdap.nic.ch/', 'li' => 'https://rdap.nic.li/'];   // official, but not on IANA's list
const ST_WHOIS_EXTRA = ['uk' => 'whois.nic.uk', 'co.uk' => 'whois.nic.uk', 'org.uk' => 'whois.nic.uk', 'me.uk' => 'whois.nic.uk', 'co.za' => 'whois.registry.net.za', 'net.za' => 'whois.registry.net.za', 'org.za' => 'whois.registry.net.za', 'web.za' => 'whois.registry.net.za'];
const ST_WHOIS_QUERY = ['whois.denic.de' => '-T dn,ace %s', 'whois.jprs.jp' => '%s/e', 'whois.verisign-grs.com' => 'domain %s', 'whois.punktum.dk' => '--show-handles %s'];

/** "https://www.Shop.co.ke/x" -> "www.shop.co.ke" (ASCII form), or null. */
function st_host(string $v): ?string
{
    $v = trim($v);
    if ($v === '' || strlen($v) > 300) return null;
    $v = preg_replace('~^[a-z][a-z0-9+.-]*://~i', '', $v);
    $v = preg_split('~[/?#\s]~', $v)[0];
    $v = rtrim(preg_replace('~:\d+$~', '', preg_replace('~^.*@~', '', $v)), '.');
    if (preg_match('~[^\x20-\x7e]~', $v)) { $a = idn_to_ascii($v, IDNA_DEFAULT, INTL_IDNA_VARIANT_UTS46); if ($a === false) return null; $v = $a; }
    $v = strtolower($v);
    if (strlen($v) > 253 || !str_contains($v, '.') || filter_var($v, FILTER_VALIDATE_IP)) return null;
    foreach (explode('.', $v) as $l) if (!preg_match('~^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$~D', $l)) return null;
    return preg_match('~\.([a-z]{2,63}|xn--[a-z0-9-]+)$~D', $v) ? $v : null;
}

/** Splits a host with the ICANN part of the Public Suffix List: [registrable domain or null, suffix, suffix is listed]. */
function st_split(string $host, string $psl): array
{
    $cut = strpos($psl, '===END ICANN DOMAINS===');
    if ($cut !== false) $psl = substr($psl, 0, $cut);
    $has = fn(string $rule) => (bool) preg_match('~^' . preg_quote($rule, '~') . '\s*$~m', $psl);
    $l = explode('.', $host); $n = count($l); $len = 1; $listed = false;
    $uni = fn(string $s) => str_contains($s, 'xn--') ? (idn_to_utf8($s, IDNA_DEFAULT, INTL_IDNA_VARIANT_UTS46) ?: $s) : $s;
    for ($i = 0; $i < $n; $i++) {
        $s = $uni(implode('.', array_slice($l, $i)));
        if ($has('!' . $s)) { $len = $n - $i - 1; $listed = true; break; }
        if ($has($s)) { $len = $n - $i; $listed = true; break; }
        if ($i + 1 < $n && $has('*.' . $uni(implode('.', array_slice($l, $i + 1))))) { $len = $n - $i; $listed = true; break; }
    }
    $suffix = implode('.', array_slice($l, $n - $len));
    return [$n > $len ? implode('.', array_slice($l, $n - $len - 1)) : null, $suffix, $listed];
}

/** Registry date text -> ['t' => ISO 8601 UTC, 'exact' => time of day known], or null when it cannot be read for sure. */
function st_date(string $v): ?array
{
    $v = trim(preg_replace(['~\s*\(.*$~', '~\s+#.*$~'], '', $v));
    $u = new DateTimeZone('UTC');
    if (preg_match('~^(\d{4})(\d{2})(\d{2})$~', $v, $m) || preg_match('~^(\d{4})[-./]\s?(\d{1,2})[-./]\s?(\d{1,2})\.?$~', $v, $m)) [$y, $mo, $d] = [(int) $m[1], (int) $m[2], (int) $m[3]];
    elseif (preg_match('~^(\d{4})[-./](\d{2})[-./](\d{2})[T ]+(\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?$~i', $v, $m)) {
        if (!checkdate((int) $m[2], (int) $m[3], (int) $m[1])) return null;
        try { $x = new DateTime("$m[1]-$m[2]-$m[3] $m[4] " . (empty($m[5]) ? 'UTC' : strtoupper($m[5])), $u); } catch (Exception $e) { return null; }
        return ['t' => $x->setTimezone($u)->format('Y-m-d\TH:i:s\Z'), 'exact' => true];
    } elseif (preg_match('~^(?:[a-z]{3}\s+)?(\d{1,2})[-. ]+([a-z]{3})[a-z]*[-. ,]+(\d{4})$~i', $v, $m) || preg_match('~^()([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$~i', $v, $q)) {
        if (!empty($q)) $m = [0, $q[3], $q[2], $q[4]];
        $mo = array_search(strtolower($m[2]), ['', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], true); $y = (int) $m[3]; $d = (int) $m[1];
    } elseif (preg_match('~^(\d{4})-([a-z]{3})-(\d{1,2})\.?$~i', $v, $m)) {
        $y = (int) $m[1]; $d = (int) $m[3]; $mo = array_search(strtolower($m[2]), ['', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], true);
    } elseif (preg_match('~^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+\d{2}:\d{2}(:\d{2})?)?$~', $v, $m)) [$d, $mo, $y] = [(int) $m[1], (int) $m[2], (int) $m[3]];   // dotted dates are day first
    else return null;                                                                                                          // 03/04/2010 could be March or April: do not guess
    if (!$mo || !checkdate((int) $mo, $d, $y) || $y < 1983) return null;
    return ['t' => sprintf('%04d-%02d-%02dT00:00:00Z', $y, $mo, $d), 'exact' => false];
}

/** Reads a WHOIS answer about $domain. */
function st_whois_parse(string $raw, string $domain): array
{
    $t = preg_replace('~^(?:[a-z]\. ?)?\[([A-Z][A-Za-z ]+)\][ \t]+(\S.*)$~m', '$1: $2', str_replace("\r", '', $raw));   // Japan writes [Registered Date]  2019/09/27
    $t = preg_replace('~^[ \t]*[%#\[].*$~m', '', $t);
    if (preg_match('~(quota|limit|too many|rate|try again|access denied|blacklist|not authori[sz]ed|temporarily)[^\n]{0,60}(exceed|reached|later|queries|requests|denied|limit|unavailable|$)~i', substr($raw, 0, 600)) && !preg_match('~creation date|created|registrar:~i', $t)) return ['state' => 'unknown', 'why' => 'limit'];
    $field = function (string $names) use ($t): ?string {
        return preg_match('~^[ \t]*(?:' . $names . ')[ \t]*\.*[ \t]*:[ \t]*(?:\n[ \t]+)?(\S[^\n]*)~im', $t, $m) ? trim($m[1]) : null;
    };
    $created = $field('creation date|created(?: on| date)?|domain (?:create|registration) date|registered(?: on)?|registration (?:date|time)|domain registered|record created|activated|activation|creation|registered date|\[?(?:registered|created) on\]?');
    $expires = $field('registry expiry date|registrar registration expiration date|expir(?:y|ation|es|e)(?: date| on)?|domain expiration date|paid-till|renewal date|expire-date|free-date|validity|expiration time');
    $updated = $field('updated date|last[- ]?(?:updated?|modified)(?: on| date)?|changed|modified|domain last updated date');
    preg_match_all('~^[ \t]*(?:name ?servers?|nservers?|nserver|dns|ns\d?|domain servers?|host ?name)[ \t]*\d*[ \t]*\.*:[ \t]*([a-z0-9-]+(?:\.[a-z0-9-]+)+)~im', $t, $ns);
    if (!$ns[1] && preg_match('~name ?servers?[^\n]*:\s*\n((?:[ \t]+\S[^\n]*\n?)+)~i', $t, $m)) preg_match_all('~^[ \t]+([a-z0-9-]+(?:\.[a-z0-9-]+)+)~im', $m[1], $ns);
    $registrar = $field('registrar(?: name| organization)?|sponsoring registrar|registrar handle');
    if (!$registrar && preg_match('~^[ \t]*registrar:?[ \t]*\n[ \t]+(?:name|organi[sz]ation)?:?[ \t]*(\S[^\n]*)~im', $t, $m)) $registrar = trim($m[1]);
    if ($registrar !== null) $registrar = trim(preg_replace('~\s*\[Tag = .*$~', '', $registrar));
    if ($registrar !== null && preg_match('~^(name|url|website|organi[sz]ation):\s*(.*)$~i', $registrar, $m)) $registrar = $m[2] ?: null;
    preg_match_all('~^[ \t]*(?:domain )?(?:status|state|eppstatus)[ \t]*:[ \t]*([^\n]+)~im', $t, $st);
    $status = array_values(array_unique(array_map(fn($s) => trim(preg_replace('~\s*\(?https?://\S*~', '', $s)), $st[1])));
    $free = preg_match('~^[ \t]*(?:domain )?status[ \t]*:[ \t]*(free|available|not registered|no object found)\b~im', $t)
        || preg_match('~^[^\n]{0,80}\b(no match|not found|no data found|no entries found|no object found|nothing found|no such domain|does not exist|no information (?:was found|available)|is (?:free|available for)|not registered|not been registered|no matching record|no_se_encontro|domain unknown|not find matchingrecord|no records? (?:found|matching))\b~im', $t)
        || preg_match('~^\s*available\s*$~im', $t);
    $reserved = preg_match('~\b(reserved (?:name|domain|by|word)|is reserved|cannot be registered|not available for registration|prohibited|blocked by)\b~i', substr($t, 0, 700));
    $taken = $created !== null || $ns[1] || $registrar !== null || preg_grep('~^(active|ok|connect|registered|client|server|not available|published)~i', $status);
    if ($taken) {
        return ['state' => 'registered', 'created' => $created ? st_date($created) : null, 'createdText' => $created && !st_date($created) ? mb_substr($created, 0, 40) : null, 'expires' => $expires ? st_date($expires) : null, 'updated' => $updated ? st_date($updated) : null,
            'registrar' => $registrar ? mb_substr($registrar, 0, 120) : null, 'status' => array_slice($status, 0, 12), 'ns' => array_slice(array_values(array_unique(array_map(fn($x) => strtolower(rtrim($x, '.')), $ns[1]))), 0, 12)];
    }
    if ($reserved) return ['state' => 'unknown', 'why' => 'reserved'];
    if ($free) return ['state' => 'available'];
    return ['state' => 'unknown', 'why' => 'text'];
}

/** Reads an RDAP answer. */
function st_rdap_parse(int $code, string $type, string $body, string $domain): array
{
    $j = json_decode($body, true);
    if ($code === 404) return str_contains(strtolower($type), 'json') || (is_array($j) && (int) ($j['errorCode'] ?? 0) === 404) ? ['state' => 'available'] : ['state' => 'unknown', 'why' => 'upstream'];
    if ($code === 429) return ['state' => 'unknown', 'why' => 'limit'];
    if ($code !== 200 || !is_array($j) || ($j['objectClassName'] ?? '') !== 'domain') return ['state' => 'unknown', 'why' => 'upstream'];
    if (isset($j['ldhName']) && strtolower(rtrim((string) $j['ldhName'], '.')) !== $domain) return ['state' => 'unknown', 'why' => 'upstream'];
    $ev = [];
    foreach (($j['events'] ?? []) as $e) if (isset($e['eventAction'], $e['eventDate'])) $ev[strtolower((string) $e['eventAction'])] ??= st_date((string) $e['eventDate']);
    $registrar = null;
    foreach (($j['entities'] ?? []) as $e) if (in_array('registrar', (array) ($e['roles'] ?? []), true)) {
        foreach (($e['vcardArray'][1] ?? []) as $p) if (($p[0] ?? '') === 'fn' && is_string($p[3] ?? null)) $registrar = mb_substr($p[3], 0, 120);
        $registrar ??= isset($e['handle']) ? (string) $e['handle'] : null;
    }
    $ns = [];
    foreach (($j['nameservers'] ?? []) as $n) if (!empty($n['ldhName'])) $ns[] = strtolower(rtrim((string) $n['ldhName'], '.'));
    return ['state' => 'registered', 'created' => $ev['registration'] ?? null, 'expires' => $ev['expiration'] ?? null, 'updated' => $ev['last changed'] ?? null, 'registrar' => $registrar,
        'status' => array_slice(array_values(array_filter((array) ($j['status'] ?? []), 'is_string')), 0, 12), 'ns' => array_slice($ns, 0, 12), 'dnssec' => isset($j['secureDNS']['delegationSigned']) ? (bool) $j['secureDNS']['delegationSigned'] : null];
}

/* ---------- network ---------- */
function st_get(string $url, int $timeout, string $accept = '*/*', int $max = 1500000): array
{
    $body = ''; $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_TIMEOUT => $timeout, CURLOPT_CONNECTTIMEOUT => 4, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 3, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
        CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_USERAGENT => 'SocialTush-Domain-Lookup/1.0', CURLOPT_HTTPHEADER => ['Accept: ' . $accept],
        CURLOPT_WRITEFUNCTION => function ($c, $x) use (&$body, $max) { $body .= $x; return strlen($body) > $max ? 0 : strlen($x); }]);
    curl_exec($ch);
    $r = [(int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE), (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE), $body];
    curl_close($ch);
    return $r;
}
/** A public list kept on disk for a week; the old copy is used while the source is down. */
function st_list(string $name, string $url, string $must): ?string
{
    $f = sys_get_temp_dir() . '/st-seo-' . $name;
    if (is_file($f) && filemtime($f) > time() - 7 * 86400) return (string) file_get_contents($f);
    [$code, , $b] = st_get($url, 8);
    if ($code === 200 && str_contains($b, $must)) { $tmp = $f . '.' . getmypid(); if (@file_put_contents($tmp, $b)) @rename($tmp, $f); return $b; }
    return is_file($f) ? (string) file_get_contents($f) : null;
}
function st_whois(string $server, string $query): ?string
{
    $ips = @gethostbynamel($server) ?: [];
    if (!$ips || !ip_is_public($ips[0])) return null;
    $s = @stream_socket_client('tcp://' . $ips[0] . ':43', $e, $m, 5);
    if (!$s) return null;
    stream_set_timeout($s, 6); $end = microtime(true) + 8; $r = '';
    fwrite($s, $query . "\r\n");
    while (!feof($s) && strlen($r) < 60000 && microtime(true) < $end) { $x = fread($s, 8192); if ($x === false || ($x === '' && stream_get_meta_data($s)['timed_out'])) break; $r .= $x; }
    fclose($s);
    if ($r === '') return null;
    return mb_check_encoding($r, 'UTF-8') ? $r : mb_convert_encoding($r, 'UTF-8', 'ISO-8859-1');
}
function st_whois_server(string $tld, string $suffix): ?string
{
    if (isset(ST_WHOIS_EXTRA[$suffix])) return ST_WHOIS_EXTRA[$suffix];
    $c = st_cache('whoissrv', $tld, 7 * 86400);
    if ($c === null) {
        $r = st_whois('whois.iana.org', $tld);
        if ($r === null) return null;
        $c = st_cache('whoissrv', $tld, 0, ['s' => preg_match('~^whois:\s*([a-z0-9.-]+\.[a-z]{2,})\s*$~im', $r, $m) ? strtolower($m[1]) : '']);
    }
    return $c['s'] ?: null;
}

function st_domain_lookup(string $input): array
{
    $host = st_host($input);
    if (!$host) return ['error' => 'invalid', 'message' => 'Enter a domain name such as example.com.'];
    $psl = st_list('psl.txt', 'https://publicsuffix.org/list/public_suffix_list.dat', '===END ICANN DOMAINS===');
    $boot = json_decode((string) st_list('rdap.json', 'https://data.iana.org/rdap/dns.json', '"services"'), true);
    if ($psl === null || !is_array($boot)) return ['error' => 'upstream', 'message' => 'The list of domain endings could not be loaded. Please try again in a minute.'];
    [$domain, $suffix, $listed] = st_split($host, $psl);
    $tld = substr((string) strrchr('.' . $suffix, '.'), 1);
    if (!$domain) return ['error' => 'invalid', 'message' => '.' . $suffix . ' is a domain ending, not a domain. Put a name in front of it, for example yourname.' . $suffix . '.'];
    if (!$listed) return ['error' => 'invalid', 'message' => '.' . $tld . ' is not a domain ending that exists.'];
    $uni = str_contains($domain, 'xn--') ? (idn_to_utf8($domain, IDNA_DEFAULT, INTL_IDNA_VARIANT_UTS46) ?: $domain) : $domain;
    $base = ['domain' => $domain, 'name' => $uni, 'host' => $host, 'suffix' => $suffix];
    if ($c = st_cache('domain', $domain, 21600)) if ($c['state'] === 'registered' || $c['at'] > time() - 300) return array_merge($c, $base, ['cached' => true]);

    $res = ['state' => 'unknown', 'why' => 'no_registry']; $source = null;
    $rdap = ST_RDAP_EXTRA[$tld] ?? null;
    if (!$rdap) foreach ($boot['services'] as [$tlds, $urls]) if (in_array($tld, $tlds, true)) { $rdap = $urls[0]; foreach ($urls as $u) if (str_starts_with($u, 'https://')) { $rdap = $u; break; } break; }
    if ($rdap) {
        [$code, $type, $body] = st_get(rtrim($rdap, '/') . '/domain/' . $domain, 9, 'application/rdap+json, application/json;q=0.9');
        if (isset(ST_RDAP_EXTRA[$tld]) && $code === 404 && $body === '') $type = 'json';   // Switzerland sends an empty 404 for a free name
        $res = st_rdap_parse($code, $type, $body, $domain);
        $source = ['type' => 'RDAP', 'server' => (string) parse_url($rdap, PHP_URL_HOST)];
    }
    $limited = ($res['why'] ?? '') === 'limit';
    if ($res['state'] === 'unknown' || ($res['state'] === 'registered' && empty($res['created']))) {
        $srv = st_whois_server($tld, $suffix);
        $raw = $srv ? st_whois($srv, sprintf(ST_WHOIS_QUERY[$srv] ?? '%s', $domain)) : null;
        if ($raw !== null) {
            $w = st_whois_parse($raw, $domain);
            if ($res['state'] === 'unknown') { $res = $w; $source = ['type' => 'WHOIS', 'server' => $srv]; }
            elseif ($w['state'] === 'registered') foreach (['created', 'createdText', 'expires', 'updated', 'registrar'] as $k) if (empty($res[$k]) && !empty($w[$k])) $res[$k] = $w[$k];
        } elseif ($srv && $res['state'] === 'unknown') $res['why'] = 'upstream';
    }
    // A name with working name servers is in use, whatever the registry text seemed to say.
    if ($res['state'] !== 'registered' || empty($res['ns'])) {
        $ns = array_column(@dns_get_record($domain, DNS_NS) ?: [], 'target');
        if ($ns && $res['state'] === 'registered') { $res['ns'] = array_slice(array_map('strtolower', $ns), 0, 12); $ns = []; }
        if ($ns) { $res = ['state' => 'registered', 'created' => null, 'expires' => null, 'updated' => null, 'registrar' => null, 'status' => [], 'ns' => array_slice(array_map('strtolower', $ns), 0, 12)]; $source = ['type' => 'DNS', 'server' => 'its live name servers']; }
    }
    if ($rdap && str_starts_with($rdap, 'https://') && ($limited || ($res['state'] === 'unknown' && $source['type'] === 'RDAP'))) $res['ask'] = rtrim($rdap, '/') . '/domain/' . $domain;
    $out = $res + ['source' => $source, 'at' => time()];
    if ($out['state'] !== 'unknown') st_cache('domain', $domain, 0, $out);
    return array_merge($out, $base);
}

/** First copy of the home page in the Internet Archive, for registries that publish no creation date. */
function st_first_seen(string $domain): array
{
    if ($c = st_cache('firstseen', $domain, 30 * 86400)) return $c;
    [$code, , $b] = st_get('https://web.archive.org/cdx/search/cdx?limit=1&fl=timestamp&filter=statuscode:200&url=' . rawurlencode($domain), 20);
    if ($code !== 200) return ['error' => 'upstream'];
    $t = preg_match('~^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)~', trim($b), $m) ? "$m[1]-$m[2]-$m[3]T$m[4]:$m[5]:$m[6]Z" : null;
    return st_cache('firstseen', $domain, 0, ['first' => $t]);
}

/** Is the proof for a free certificate visible from outside? kind=dns (TXT record) or kind=http (small file). */
function st_acme_check(string $kind, string $domain, string $want, string $token): array
{
    $host = st_host($domain);
    if (!$host || !preg_match('~^[A-Za-z0-9_-]{20,200}(\.[A-Za-z0-9_-]{43})?$~D', $want)) return ['error' => 'invalid', 'message' => 'That check is not complete.'];
    if ($kind === 'dns') {
        $seen = []; $ok = 0; $asked = 0;
        foreach (['https://dns.google/resolve?type=TXT&name=', 'https://cloudflare-dns.com/dns-query?type=TXT&name='] as $u) {
            [$code, , $b] = st_get($u . rawurlencode('_acme-challenge.' . $host), 6, 'application/dns-json');
            $j = json_decode($b, true);
            if ($code !== 200 || !is_array($j)) continue;
            $asked++; $hit = false;
            foreach (($j['Answer'] ?? []) as $a) if ((int) ($a['type'] ?? 0) === 16) { $v = str_replace(['" "', '"'], '', (string) $a['data']); $seen[$v] = 1; if ($v === $want) $hit = true; }
            if ($hit) $ok++;
        }
        if (!$asked) return ['error' => 'upstream', 'message' => 'The DNS check is not answering right now.'];
        return ['found' => $ok === $asked, 'partly' => $ok > 0 && $ok < $asked, 'seen' => array_map(fn($x) => mb_substr((string) $x, 0, 120), array_slice(array_keys($seen), 0, 5))];
    }
    if (!preg_match('~^[A-Za-z0-9_-]{20,128}$~D', $token)) return ['error' => 'invalid', 'message' => 'That check is not complete.'];
    $url = 'http://' . $host . '/.well-known/acme-challenge/' . $token;
    for ($i = 0; $i < 6; $i++) {
        $c = check_url($url);
        if (isset($c['error'])) return ['found' => false, 'why' => $c['message']];
        $body = ''; $loc = ''; $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RESOLVE => [$c['host'] . ':' . $c['port'] . ':' . (str_contains($c['ip'], ':') ? '[' . $c['ip'] . ']' : $c['ip'])], CURLOPT_TIMEOUT => 10, CURLOPT_CONNECTTIMEOUT => 6, CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS, CURLOPT_USERAGENT => USER_AGENT, CURLOPT_SSL_VERIFYPEER => false, CURLOPT_SSL_VERIFYHOST => 0,   // Let's Encrypt also follows redirects to sites whose certificate is not valid yet
            CURLOPT_HEADERFUNCTION => function ($x, $line) use (&$loc) { if (preg_match('~^location:\s*(\S+)~i', $line, $m)) $loc = $m[1]; return strlen($line); },
            CURLOPT_WRITEFUNCTION => function ($x, $d) use (&$body) { $body .= $d; return strlen($body) > 2000 ? 0 : strlen($d); }]);
        curl_exec($ch); $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE); curl_close($ch);
        if ($code >= 300 && $code < 400 && $loc) { $url = resolve_location($url, $loc); continue; }
        if ($code === 0) return ['found' => false, 'why' => 'The website did not answer on port 80.'];
        if ($code !== 200) return ['found' => false, 'why' => 'The website answered HTTP ' . $code . ' for that file.'];
        return trim($body) === $want ? ['found' => true] : ['found' => false, 'why' => 'A file is there, but its text is different.'];
    }
    return ['found' => false, 'why' => 'Too many redirects.'];
}
