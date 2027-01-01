# SEO relay (socialtush.com/st-data/...)

`worker.js` runs as a Cloudflare Worker in front of the website, only on the path `/st-data/`. The SEO tools ask the data
server directly; when a visitor's network cannot reach it (seen on a VPN), `serverFetch()` in `assets/js/seo-audit.js` uses
this relay instead. It is a fallback on purpose: one SEO audit makes thousands of requests, and the free plan allows
100,000 a day for the whole account, shared with the short links and the speed test server.

Visitor limits: the relay sends the visitor's address as `X-ST-Visitor`. `fetch.php` and `data.php` believe it only when
the request comes from a Cloudflare address and carries `CF-Worker: socialtush.com`, which Cloudflare sets itself.

## Set up once, in the Cloudflare dashboard
1. Workers & Pages -> Create -> Worker, name `seo-relay` -> Deploy. Then Edit code, paste all of `worker.js`, Deploy.
2. The Worker -> Settings -> Domains & Routes -> Add -> Route. Zone `socialtush.com`, route `socialtush.com/st-data/*`.
   Request limit: "Fail open". Turn the workers.dev address off.
