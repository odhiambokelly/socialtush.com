# SocialTush Internet Speed Test

Page: **https://socialtush.com/speed-test** (also `/speed-test/`, which redirects). Free, no account needed.
Linked from the "Free tools" menu and the footer of every page, and listed in `sitemap.xml`.

## 1. Engine

**[@cloudflare/speedtest](https://github.com/cloudflare/speedtest) v1.17.0 (MIT)**, bundled into
`assets/js/speedtest-engine.js` (13.5 KB gzipped, rebuild with `tools/build-speedtest-engine.sh`). It runs natively
inside the page with SocialTush branding. There is no iframe and no third-party page.

How the engines compared:

| | Cloudflare engine + Cloudflare network | LibreSpeed (self-hosted) |
|---|---|---|
| Test servers | 300+ cities incl. Nairobi (NBO) and Mombasa (MBA), chosen by anycast routing | One server on the Hostinger VPS (Europe/Asia), far from Kenyan users |
| Bandwidth cost | None for SocialTush. Traffic goes browser ↔ Cloudflare | Every test uses VPS bandwidth (up to 1 GB per gigabit test) |
| Measures | Download, upload, idle latency, jitter, latency under load (down and up), packet loss (with TURN credentials) | Download, upload, ping, jitter |
| Hosting fit | Works with the static GitHub Pages site | Needs PHP or Go on a server |

GitHub Pages cannot receive uploads, and a Supabase Edge Function would bill egress for every test. The Cloudflare
engine is therefore the only option that is accurate for Kenyan users and adds no infrastructure.
`speed.cloudflare.com` allows browser requests from socialtush.com; this was checked on the live domain on 23 Dec 2026.

## 2. Measurement server configuration

* Servers are configured in Control Centre → Speed test → Settings, stored in `platform_settings.speedtest_config.servers`.
  The default is Cloudflare (`/__down`, `/__up`, `/meta`, `/locations`). Up to 5 servers can be listed, each using the
  same API.
* **Selection:** the page sends 3 reachability requests to every enabled server. It uses the healthy server with the
  lowest median response time and skips unavailable ones; the method is shown in the result. With Cloudflare, anycast
  routing selects the nearest data centre. The page reads its code (for example NBO) from `/meta` and its city and
  coordinates from `/locations`.
* **Health monitoring:** the `st-speed-health` cron job runs every 10 minutes and calls `speedtest` `{action:"health"}`.
  The function probes each server, at most once per 5 minutes, and stores the result in `speedtest_health`. Browsers
  that cannot reach any server record a `server_unreachable` failure. Both are shown in Control Centre.
* **No server reachable:** the page shows a clear error and stores nothing as a result. No numbers are shown.
* **Test plan:** first a short sizing probe (up to 4 MB down, read for at most 2 s and measured after TCP ramp-up; 1 MB up with a 3 s limit). It only
  chooses file sizes and is never displayed. Then latency (1 + 20 requests), all downloads, all uploads, packet loss if
  available, and a final latency set. Latency is also measured during download and upload. Larger files stop as soon as
  one request takes longer than 1 s.
  * **Data saver:** caps files at 10 MB, about 50 MB per test. (At the owner's request the page shows no data-usage
    warning under GO; data use is explained in the FAQ and the Data saver tooltip.)
  * **Full test:** usually 50–200 MB; more than 1 GB on gigabit lines.
* **Results:** bandwidth is the 90th percentile of samples (engine default); latency is the median.

## 3. ISP detection

* **Displayed:** the page calls the existing `ip-check` Edge Function, the same sources as the IP checker:
  proxycheck.io, ipapi.is, the Tor exit list and blackbox.ipinfo.app. It shows ISP, organisation, ASN, IP version,
  connection type and the VPN/proxy verdict.
  * If `ip-check` fails, the provider comes from the test server's own view (Cloudflare `/meta` asOrganization and ASN).
  * If neither identifies it, the page shows **"Provider unavailable"**. Nothing is hard-coded per country.
* **Stored (statistics):** the `speedtest` function looks up the request IP server-side (ipapi.is, plus proxycheck.io
  when `PROXYCHECK_API_KEY` is set). It stores ISP, ASN, country, region, city and the VPN flag; values from the browser
  are not trusted.
* **Live check (23 Dec 2026):** the user's connection was identified as SpaceX Services (Starlink, AS14593), Nairobi,
  Wireless, Cloudflare NBO.

## 4. Location detection

IP geolocation from the same sources gives country (with flag), region or county, city, time zone, and the device time
zone for comparison. It is labelled "Estimated from the IP address … not your street address".

**Use my device location** is optional and needs browser permission. It only improves the distance to the server and
shows a place name (reverse lookup via BigDataCloud). It is never sent to SocialTush or stored. A test never requires it.

## 5–8. Validation (see section 9 for the exact counts)

Run on 23 Dec 2026 with the real page in Chromium 158, against a local lab server with the same API as Cloudflare
(`tests/speedtest-lab/sp_server.py`).

**Download / upload / latency:** the line was shaped by the lab server (exact pacing), each condition run twice:

| Line (down / up / RTT) | Download error | Upload error | Ping error |
|---|---|---|---|
| 1 / 0.5 Mbps / 80 ms | +1.7, +1.8% | +0.4, +0.4% | +0.9, +1.0 ms |
| 2 / 1 / 60 | +1.6, +1.8% | +0.5, +0.5% | +0.8, +1.0 ms |
| 5 / 2 / 50 | +1.3, +1.4% | +0.4, +0.5% | +0.8, +1.0 ms |
| 10 / 5 / 40 | −0.1, −0.2% | +0.4, +0.4% | +0.8, +0.9 ms |
| 25 / 10 / 30 | −0.8, −0.9% | +0.4, +0.4% | +0.8, +1.0 ms |
| 50 / 20 / 20 | −2.2, −2.2% | +0.4, +0.4% | +0.9, +0.9 ms |
| 100 / 40 / 15 | −1.9, −2.0% | +0.4, +0.4% | +0.7, +0.9 ms |
| 300 / 100 / 10 | −3.0, −3.7% | +0.5, +0.5% | +0.7, +0.8 ms |
| 500 / 200 / 8 | −7.2, −2.6% | +0.4, +0.4% | +0.8, +0.8 ms |

* **Error summary:** mean absolute download error 1.7% up to 300 Mbps (worst −3.7%); upload 0.4%; ping +0.7 to
  +1.0 ms. The extra millisecond is the lab's own loopback and processing time.
* **500 Mbps:** the variation reflects the single-threaded Python lab server near its limit.
* **Chromium network emulation (cross-check):** downloads read 4–15% low, uploads 0.3–3.7% low, ping within 0.4 ms.
  The gap is Chrome's emulation overhead, confirmed against the exact shaper at the same rates.
* **Jitter:** a path with 20 ms + 0–80 ms random delay was measured as high or moderate jitter. The stability section
  explained it and gaming was not rated green.
* **High latency:** a 300 ms path measured 300–330 ms; an 80 Mbps line with that latency was not rated "Excellent",
  and gaming was red.

## 7. Packet loss

Browsers cannot measure packet loss with normal HTTP requests. The engine measures it over WebRTC through a TURN server,
and Cloudflare's own TURN credential service refuses requests from other websites. The page shows
**"Unavailable"** (never 0%) and explains why.

To enable it, create a Cloudflare Realtime TURN key (free tier) and add the Supabase secrets `CF_TURN_KEY_ID` and
`CF_TURN_KEY_API_TOKEN`. The `turn` action then issues 10-minute credentials, and the page adds the packet-loss step
automatically. This path is implemented but untested until a key exists.

## 8. Streaming classification methodology (`assets/js/speedtest-core.js`)

* **Speed category:** LOW < 5 Mbps ≤ MEDIUM < 25 Mbps ≤ FAST. Thresholds are configurable and labelled as SocialTush
  categories, not ISP classifications. The database recomputes the category with the current thresholds and does not
  trust the browser.
* **Overall quality:** combines speed with idle latency (good ≤ 50 ms, fair ≤ 100 ms), jitter (≤ 10 / ≤ 30 ms), packet
  loss (≤ 0.5% / ≤ 2%) and bufferbloat (latency increase under load ≤ 30 / ≤ 100 ms). A fast connection with poor
  responsiveness is at most "Fair".
* **Video cards:** 480p 1–2.5, 720p 3–5, 1080p 5–8, 1440p 9–16, 2160p/4K 15–25, 4320p/8K 50–80 Mbps per stream. Green at or above the upper figure,
  yellow between the two, red below the lower one; measured packet loss downgrades green to yellow.
* **Other cards:**
  * IPTV needs the HD bitrate plus 2 Mbps and low jitter and loss.
  * Video calls need 4 down, 3 up, ping ≤ 150 ms and acceptable jitter.
  * Gaming is judged on ping, jitter, loss and bufferbloat, not bandwidth.
  * Downloads (25 Mbps) and backups (10 Mbps up) show real transfer times for 10 GB.
* **"Can it stream?" row:** at the top of every result, 480p → 1440p → 4K → 8K, each marked ✓ (suitable),
  ~ (borderline) or ✗, with a sentence such as "This connection can stream up to 4K (2160p) comfortably".
* **Simultaneous streams:** floor(70% × measured download ÷ recommended bitrate). The 70% is configurable. The result
  is labelled an estimate.
* **Never a guarantee:** a unit test fails if any card contains the word.

## 9. Security testing results

* **Privacy:**
  * No IP address is stored. The rate-limit key is an HMAC of (IP, UTC day) using a server secret; it changes daily and
    is erased after 48 hours.
  * Results are kept for 180 days (configurable), then deleted by the `st-speed-maintain` job.
* **Tables and functions:** both tables have RLS on with no anon or authenticated grants. All 15 `st_speed_*` functions
  are executable by `service_role` only (verified on production: 0 public grants).
* **Function:** CORS is allowed for socialtush.com only. Requests are POST only and limited to 64 KB (larger ones get
  413 without being buffered). Admin actions check `admin_roles`, and settings changes are superadmin-only and audited.
* **Rate limits:** 20 tests per network per hour and 60 per day (configurable), plus a 40 requests per minute burst limit.
* **Writing results:** only the browser that started a test holds its 48-character random key. The database stores the
  SHA-256 of the key, so results cannot be overwritten or changed by anyone else.
* **Live probes (23 Dec 2026), all refused correctly:**
  * no token or a forged token on admin actions → 401
  * history without login → 401
  * unknown share token → 404
  * wrong test key → 404
  * malformed JSON or bad key format → 400
  * unknown action → 400
  * 70 KB body → 413
  * TURN without a key → 404
* **Shared links:** never include the IP. Provider and location appear only if the visitor ticks the boxes. Admin
  statistics fold ISP and country groups with fewer than 3 tests into "Other", and the CSV export has day-level dates
  only.
* **Bandwidth abuse:** SocialTush serves no test data, so there is no public bandwidth endpoint to abuse. The page
  allows one test at a time per browser (Web Locks across tabs).

## 10. Automated tests and counts

| Suite | File | Result |
|---|---|---|
| Analysis unit tests (units, boundaries, configurable thresholds, quality, 14 cards, devices, stability, diagnostics, ~110 values from 0.1 to 2,000 Mbps for consistency) | `tests/speedtest-core.test.mjs` | 15/15 |
| Database tests (flow, validation, server-side category, share privacy, history isolation, delete, rate limit, retention, abandoned tests, stats folding, export privacy, settings + audit, permissions) | `tests/speedtest-lab/t_speed.sql` | 25/25 checks |
| Browser suite (full test with value agreement, share, copy, PDF, image, cancel, server down, failover, mid-test failure, offline, parallel tabs, history, rate limit, provider honesty, VPN, jitter, high latency, data saver, multi-gigabit, 5 screen sizes, theme, admin statistics, export, settings) | `tests/speedtest-lab/sp_ui.py` | see delivery note |
| Accuracy programme (each line is a full real test) | `tests/speedtest-lab/sp_accuracy.sh` | 25 runs + 4 re-runs after tuning |

The fastest local run (unshaped loopback) measured about 2.5 Gbps and displayed "Gbps" correctly.

## 11. Remaining limitations

* **Packet loss:** needs a Cloudflare TURN key (section 7).
* **One measurement network:** if speed.cloudflare.com is blocked (some corporate firewalls or ad blockers) or down,
  the page shows an error. A second server using the same API can be added in Settings.
* **Not tested here:**
  * Firefox and Safari (the test machine can only run Chromium).
  * IPv6 (the test container has no IPv6 networking).
  * Real mobile, Wi-Fi and Ethernet hardware; their effects were reproduced with shaped bandwidth, latency and jitter.
* **Accuracy:** reported for lines up to 300 Mbps (±3.7%). Results above that depend on the visitor's device and
  browser, the same as other browser-based tests.
* **Slow links:** very slow lines (≤ 2 Mbps) take about 30–45 seconds, because each sample needs time to fill the line.
