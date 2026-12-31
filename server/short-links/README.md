# Short links (socialtush.com/go/...)

`worker.js` runs as a Cloudflare Worker in front of the website, only on the path `/go/`. It uses its own D1 database and
needs no API keys. Free plan limits (Dec 2026): 100,000 requests a day, 100,000 database rows written a day, 5 GB stored.

## Set up once, in the Cloudflare dashboard
1. Storage & databases -> D1 -> Create database, name `short-links`.
2. Workers & Pages -> Create -> Worker, name `short-links` -> Deploy. Then Edit code, paste all of `worker.js`, Deploy.
3. The Worker -> Settings/Bindings -> Add -> D1 database. Variable name `DB`, database `short-links`.
4. The Worker -> Settings -> Domains & Routes -> Add -> Route. Zone `socialtush.com`, route `socialtush.com/go/*`.
   When asked what to do at the request limit, choose "Fail open": the rest of the website is never affected.

## Look after it
D1 -> short-links -> Console:
- Reported links: `SELECT slug, url, reports, clicks FROM links WHERE reports > 0 ORDER BY reports DESC;`
- Turn one off: `UPDATE links SET status='blocked' WHERE slug='name';`

Three reports from different people put a warning page in front of a link. Websites on Cloudflare's malware and phishing
list are refused, and links that end up on it later are turned off at the next daily check.
