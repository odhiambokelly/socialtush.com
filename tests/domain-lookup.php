<?php
/* php -d extension=intl tests/domain-lookup.php        offline checks of the registry text readers
   php -d extension=intl tests/domain-lookup.php live   also asks real registries
   (on Windows add: -d curl.cainfo=<path to ca-bundle.crt>) */
declare(strict_types=1);
foreach (['ip_is_public', 'check_url', 'resolve_location', 'st_cache'] as $f) {   // the real helpers, cut out of net.php and fetch.php
    $s ??= str_replace("\r", '', file_get_contents(__DIR__ . '/../server/seo-fetch/net.php') . file_get_contents(__DIR__ . '/../server/seo-fetch/fetch.php'));
    if (!preg_match('~^function ' . $f . '\(.*?^}~ms', $s, $m)) exit("helper $f missing\n");
    eval($m[0]);
}
const USER_AGENT = 'SocialTush-Test/1.0';
require __DIR__ . '/../server/seo-fetch/domain.php';
$n = 0; $bad = 0;
function is($name, $got, $want) { global $n, $bad; $n++; if ($got !== $want) { $bad++; echo "FAIL $name\n  got  ", json_encode($got), "\n  want ", json_encode($want), "\n"; } }

foreach (['https://www.Example.com/a?b' => 'www.example.com', 'user@shop.co.ke:8080' => 'shop.co.ke', 'example.com.' => 'example.com', 'münchen.de' => 'xn--mnchen-3ya.de', '8.8.8.8' => null, 'localhost' => null, '-a.com' => null,
    "a.com\r\nHELP" => 'a.com', 'a b.com' => null, 'ex_ample.com' => null, '' => null, 'a..com' => null, str_repeat('a', 64) . '.com' => null] as $i => $w) is("host $i", st_host((string) $i), $w);
$psl = "// c\ncom\nke\nco.ke\nuk\nco.uk\n*.ck\n!www.ck\nde\n// ===END ICANN DOMAINS===\ngithub.io\n";
is('split sub', st_split('www.x.co.ke', $psl), ['x.co.ke', 'co.ke', true]);
is('split suffix', st_split('co.ke', $psl), [null, 'co.ke', true]);
is('split wildcard', st_split('a.b.foo.ck', $psl), ['b.foo.ck', 'foo.ck', true]);
is('split exception', st_split('www.ck', $psl), ['www.ck', 'ck', true]);
is('split unknown', st_split('a.zzzz', $psl), ['a.zzzz', 'zzzz', false]);
foreach (['1995-08-14T04:00:00Z' => '1995-08-14T04:00:00Z', '2003-02-12T21:00:00.000+0300' => '2003-02-12T18:00:00Z', '2021-07-26T13:00:25+02:00' => '2021-07-26T11:00:25Z', '2000.01.02 12:30:00' => '2000-01-02T12:30:00Z', '19990824' => '1999-08-24T00:00:00Z',
    '14-Feb-2000' => '2000-02-14T00:00:00Z', '1999. 09. 15.' => '1999-09-15T00:00:00Z', '1999/02/03' => '1999-02-03T00:00:00Z', '05.11.2010' => '2010-11-05T00:00:00Z', 'before Aug-1996' => null, '03/04/2010' => null, '2020-13-40' => null, 'August 5, 2001' => '2001-08-05T00:00:00Z', 'n/a' => null, '2001-Aug-23.' => '2001-08-23T00:00:00Z'] as $i => $w) is("date $i", st_date((string) $i)['t'] ?? null, $w);
$w = fn($t) => st_whois_parse($t, 'x.test');
foreach (["Domain not found.\r\n>>> Last", "The queried object does not exist: DOMAIN NOT FOUND", "Domain: x\nStatus: free", "Domain: x\nScript: LATIN\nStatus: AVAILABLE", "[ JPRS ]\nNo match!!", "No Data Found\nURL", "Available\nNo information was found matching that query."] as $t) is('free ' . substr($t, 0, 30), $w($t)['state'], 'available');
foreach (["WHOIS LIMIT EXCEEDED - SEE WWW.PIR.ORG", "Number of allowed queries exceeded.", "Error: rate limit reached, try again later", "hello", "This name is reserved by the registry"] as $t) is('unknown ' . substr($t, 0, 30), $w($t)['state'], 'unknown');
$r = $w("Domain Name: safaricom.co.ke\r\nUpdated Date: 2025-10-16T06:36:04Z\r\nCreation Date: 2003-02-12T21:00:00Z\r\nRegistry Expiry Date: 2030-12-31T21:00:00Z\r\nRegistrar: Safaricom PLC\r\nDomain Status: ok https://icann.org/epp#ok\r\nName Server: ns1.safaricom.co.ke\r\n");
is('ke', [$r['state'], $r['created']['t'], $r['expires']['t'], $r['registrar'], $r['status'], $r['ns']], ['registered', '2003-02-12T21:00:00Z', '2030-12-31T21:00:00Z', 'Safaricom PLC', ['ok'], ['ns1.safaricom.co.ke']]);
$r = $w("Domain: spiegel.de\nNserver: pns101.cloudns.net\nStatus: connect\nChanged: 2021-07-26T13:00:25+02:00\n");
is('de', [$r['state'], $r['created'], $r['ns']], ['registered', null, ['pns101.cloudns.net']]);
$r = $w("Domain: europa.eu\nRegistrar:\n        Name: ClearMedia NV\nName servers:\n        ns2bru.europa.eu (147.67.250.3)\n");
is('eu', [$r['state'], $r['registrar'], $r['ns']], ['registered', 'ClearMedia NV', ['ns2bru.europa.eu']]);
$r = $w("[ JPRS database provides information ]\r\nDomain Information:\r\na. [Domain Name]                YAHOO.CO.JP\r\np. [Name Server]                ns01.yahoo.co.jp\r\n[State]                         Connected (2027/09/30)\r\n[Registered Date]               2019/09/27\r\n");
is('jp', [$r['state'], $r['created']['t'] ?? null, $r['ns']], ['registered', '2019-09-27T00:00:00Z', ['ns01.yahoo.co.jp']]);
$r = $w("    Registrar:\r\n        British Broadcasting Corporation [Tag = BBC]\r\n        URL: https://www.bbc.co.uk\r\n    Relevant dates:\r\n        Registered on: before Aug-1996\r\n        Expiry date:  13-Dec-2034\r\n");
is('uk', [$r['state'], $r['created'], $r['createdText'], $r['expires']['t'], $r['registrar']], ['registered', null, 'before Aug-1996', '2034-12-13T00:00:00Z', 'British Broadcasting Corporation']);
$r = $w("** Domain Name: google.com.tr\nDomain Status: Active\n** Registrar:\nNIC Handle\t\t: ogv40\nOrganization Name\t: ODTU\nCreated on..............: 2001-Aug-23.\nExpires on..............: 2027-Aug-22.\n");
is('tr', [$r['state'], $r['created']['t'] ?? null, $r['expires']['t'] ?? null], ['registered', '2001-08-23T00:00:00Z', '2027-08-22T00:00:00Z']);
is('rdap 404', st_rdap_parse(404, 'application/rdap+json', '', 'x.com')['state'], 'available');
is('rdap 404 html', st_rdap_parse(404, 'text/html', '<h1>nope', 'x.com')['state'], 'unknown');
foreach ([429, 500, 0, 403] as $c) is("rdap $c", st_rdap_parse($c, 'application/json', '{}', 'x.com')['state'], 'unknown');
is('acme junk', isset(st_acme_check('dns', 'example.com', "x'<", '')['error']), true);
echo "$n offline checks, $bad failed\n";

if (($argv[1] ?? '') === 'live') {
    $free = 'zzqxv-nope-' . random_int(10000, 99999);
    $t = ['example.com' => 'registered', 'www.safaricom.co.ke' => 'registered', 'github.io' => 'registered', 'spiegel.de' => 'registered', 'europa.eu' => 'registered', 'news24.co.za' => 'registered', 'bbc.co.uk' => 'registered', 'google.co.ug' => 'registered', 'google.rw' => 'registered', 'google.com.ng' => 'registered', 'google.com.gh' => 'registered', 'google.co.tz' => 'registered',
        'münchen.de' => 'registered', 'yahoo.co.jp' => 'registered', 'nic.fr' => 'registered', 'uol.com.br' => 'registered', 'yandex.ru' => 'registered', 'google.co.in' => 'registered', 'google.com.au' => 'registered', 'google.it' => 'registered'];
    foreach (['com', 'org', 'net', 'co.ke', 'ke', 'io', 'de', 'eu', 'co', 'me', 'us', 'co.za', 'co.uk', 'app', 'xyz', 'online', 'ai', 'com.ng', 'in', 'fr', 'ca', 'com.au', 'it', 'co.ug', 'rw'] as $e) $t["$free.$e"] = 'available';
    $jobs = [];
    foreach ($t as $d => $want) { $jobs[$d] = [proc_open([PHP_BINARY, '-d', 'extension=intl', '-d', 'curl.cainfo=' . ini_get('curl.cainfo'), __FILE__, 'one', $d], [1 => ['pipe', 'w']], $p), $p[1], $want]; if (count($jobs) % 15 === 0) usleep(2500000); }
    foreach ($jobs as $d => [$h, $o, $want]) { $r = json_decode(substr(strrchr("\n" . trim(stream_get_contents($o)), "\n"), 1), true); printf("%s %-26s %-10s %-5s %-34s created %-22s %s %s\n", ($r['state'] ?? '') === $want ? 'ok  ' : 'LOOK', $d, $r['state'] ?? json_encode($r), $r['source']['type'] ?? '-', $r['source']['server'] ?? '-', $r['created']['t'] ?? '-', $r['registrar'] ?? '', $r['why'] ?? ''); }
}
if (($argv[1] ?? '') === 'one') echo json_encode(st_domain_lookup($argv[2])), "\n";
exit($bad ? 1 : 0);
