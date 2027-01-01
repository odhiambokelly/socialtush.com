# Speed test server (socialtush.com/st-speed/...)

`worker.js` runs as a Cloudflare Worker in front of the website, only on the path `/st-speed/`. The speed test page uses it
when `speed.cloudflare.com` refuses a test, before falling back to the Supabase function `speedtest-server`. It stores
nothing and needs no database and no API keys.

Free plan limit (checked Jan 2027): 100,000 requests a day for the whole account, shared with the short links Worker. One
test that uses this server makes roughly 60 to 100 requests.

## Set up once, in the Cloudflare dashboard
1. Workers & Pages -> Create -> Worker, name `speed-server` -> Deploy. Then Edit code, paste all of `worker.js`, Deploy.
2. The Worker -> Settings -> Domains & Routes -> Add -> Route. Zone `socialtush.com`, route `socialtush.com/st-speed/*`.
   Request limit: "Fail open". Turn the workers.dev address off.
