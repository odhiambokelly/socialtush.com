// Runs one real server function (admin-api, portal or speedtest) for local tests. Only the two outside companies are replaced: emails go to the local mailbox, payments are refused.
const real = globalThis.fetch, mailbox = Deno.env.get('TEST_MAIL')!;
globalThis.fetch = (i: Request | URL | string, o?: RequestInit) => {
  const u = typeof i === 'string' ? i : i instanceof URL ? i.href : i.url;
  if (u.startsWith('https://htsend.com/')) { const b = JSON.parse(String(o?.body)); return b.to[0].startsWith('bounce') ? Promise.resolve(new Response('mailbox not found', { status: 422 })) : real(mailbox, { method: 'POST', body: JSON.stringify(b) }); }
  if (u.startsWith('https://jamesinvoicing.com/')) return Promise.resolve(new Response('{"valid":true,"merchant_id":"test","status":"active"}', { status: 200 }));
  return real(i, o);
};
await import(`../../supabase/functions/${Deno.env.get('TEST_FN')}/index.ts`);
