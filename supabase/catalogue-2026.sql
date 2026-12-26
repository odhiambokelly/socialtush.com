-- SocialTush fixed-price catalogue (26 Dec 2026): 25 products, direct "Buy now", verified email required.
-- Run in Supabase -> SQL Editor after portal-schema.sql / portal-logic.sql. Safe to run again.
-- Old quote-only services are archived (kept for history: existing requests and projects still point to them).

-- ---------------------------------------------------------------- categories
insert into public.service_categories (name, slug, sort) values
  ('Social media', 'social-media', 1), ('Design & branding', 'design-branding', 2), ('SEO & Google visibility', 'seo', 3),
  ('Websites & email', 'websites-email', 4), ('Content, ads & growth', 'content-ads', 5)
on conflict (slug) do update set name = excluded.name, sort = excluded.sort;
update public.service_categories set sort = 90 where slug = 'content-design';

-- ---------------------------------------------------------------- retire the old catalogue
update public.services set status = 'archived', updated_at = now()
where slug in ('social-media-ad-consultation', 'social-media-marketing', 'seo', 'backlink-building', 'live-website', 'custom-email-address', 'articles-content', 'logo-design')
  and status <> 'archived';

-- renamed products keep their row (and any orders): old slug -> new slug
update public.services s set slug = v.new_slug, updated_at = now()
from (values ('seo-growth-month', 'seo-growth-package'), ('website-care-monthly', 'website-care-plan'), ('growth-month', 'growth-package')) v(old_slug, new_slug)
where s.slug = v.old_slug and not exists (select 1 from public.services x where x.slug = v.new_slug);

-- ---------------------------------------------------------------- the 25 products (price = what the client pays, nothing added at checkout)
insert into public.services (category_id, name, slug, summary, description, price_type, price, delivery_days, status, sort)
select c.id, v.name, v.slug, v.summary, v.description, 'fixed', v.price, null, 'published', v.sort
from (values
  ('social-media', 'Social profile makeover', 'social-profile-makeover', 15,
   'A complete makeover of one social media profile so it looks professional and converts visitors.',
   E'One platform of your choice\nNew profile and cover images in your brand colours\nRewritten bio with a clear call to action\nHighlights or featured section set up\nLink-in-bio page set up', 101),
  ('social-media', 'Strategy consultation', 'strategy-consultation', 15,
   'A video or WhatsApp call with our team about your social media, website or ads, plus a written action list.',
   E'Call on Google Meet, Zoom or WhatsApp\nReview of your current social media, website or ads\nAnswers to your questions\nWritten action list sent after the call', 102),
  ('social-media', 'Post design pack', 'post-design-pack', 25,
   'Ten branded social media post designs with captions, ready to publish.',
   E'10 post designs in your brand style\nA caption and hashtags for every post\nSized for Facebook, Instagram and LinkedIn\nEditable source files included', 103),
  ('social-media', 'WhatsApp Business setup', 'whatsapp-business-setup', 25,
   'Your WhatsApp Business account set up properly so customers can browse, ask and buy.',
   E'Business profile with logo, hours and address\nProduct or service catalogue\nGreeting and away messages\nQuick replies for common questions\nLabels to organise chats', 104),
  ('social-media', 'Social media setup', 'social-media-setup', 35,
   'Up to three social media accounts created or fixed and branded consistently.',
   E'Up to 3 platforms: Facebook, Instagram, TikTok or LinkedIn\nAccounts created or repaired and verified where possible\nProfile and cover images, bios and contact details\nWhatsApp and website buttons connected', 105),
  ('social-media', 'Social management Lite', 'social-management-lite', 70,
   'Done-for-you posting on two platforms: 12 posts designed, written and scheduled for you.',
   E'12 posts on 2 platforms\nPost designs, captions and hashtags\nScheduled at the best times\nPerformance report', 106),
  ('design-branding', 'Business card and email signature', 'business-card-email-signature', 17,
   'A print-ready business card and a professional, clickable email signature.',
   E'Two-sided business card, print-ready PDF\nEmail signature with logo, links and social icons\nWorks in Gmail, Outlook and phone mail apps', 201),
  ('design-branding', 'Logo design', 'logo-design-pack', 40,
   'A custom logo with three concepts to choose from and two rounds of revisions.',
   E'3 original logo concepts\n2 rounds of revisions on your favourite\nFiles in PNG, SVG and PDF\nVersions for light and dark backgrounds', 202),
  ('design-branding', 'Brand starter kit', 'brand-starter-kit', 70,
   'Everything a new business needs to look consistent online and in print.',
   E'Custom logo\nColour palette and font pairing\nProfile and cover images for 3 social platforms\nBusiness card design', 203),
  ('design-branding', 'Full brand identity', 'full-brand-identity', 90,
   'A complete brand identity with guidelines and ready-made templates.',
   E'Everything in the Brand starter kit\nBrand guide PDF (logo use, colours, fonts)\nLetterhead and invoice template\n10 social media post templates', 204),
  ('seo', 'SEO health audit', 'seo-health-audit', 35,
   'A full SEO audit of your website with a clear, prioritised list of what to fix.',
   E'50+ checks: technical SEO, speed, content and links\nMobile and Core Web Vitals review\nPrioritised fix list in plain language\nPDF report', 301),
  ('seo', 'Google Business Profile setup', 'google-business-profile-setup', 56,
   'Get found on Google Maps and local search with a complete, optimised business profile.',
   E'Google Business Profile created or verified\nCategories, services, hours and description optimised\nPhotos uploaded and 5 posts published\nListings on 10 local business directories', 302),
  ('seo', 'On-page SEO fix pack', 'on-page-seo-fix-pack', 82,
   'Keyword research and hands-on optimisation of five important pages on your website.',
   E'Research on 20 keywords for your business\n5 pages optimised: titles, meta descriptions, headings\nSchema markup and internal links\nImage alt text and URL clean-up', 303),
  ('seo', 'SEO growth package', 'seo-growth-package', 124,
   'SEO work that grows your Google rankings and traffic: backlinks, articles and fixes.',
   E'10 quality backlinks from relevant websites\n2 SEO-optimised articles\nTechnical and on-page fixes\nRanking and traffic report', 304),
  ('websites-email', 'Professional email setup', 'professional-email-setup', 42,
   'Email addresses on your own domain, set up so your messages reach the inbox.',
   E'Up to 5 addresses like name@yourbusiness.com\nSPF, DKIM and DMARC records configured\nSet up on your phone and computer\nEmail hosting and domain paid separately', 401),
  ('websites-email', 'Website speed and security tune-up', 'website-speed-security-tune-up', 45,
   'Make your website load faster and harder to hack, with before-and-after proof.',
   E'Caching and image compression\nRemoval of what slows the site down\nSecurity hardening and updates\nBefore-and-after speed report', 402),
  ('websites-email', 'One-page landing page', 'one-page-landing-page', 60,
   'A mobile-friendly landing page that turns visitors into WhatsApp chats, calls and enquiries.',
   E'One-page website in your brand style\nWhatsApp button and contact form\nMobile-friendly and fast\n1 round of revisions\nHosting and domain paid separately', 403),
  ('websites-email', 'Website care plan', 'website-care-plan', 60,
   'Website maintenance so your site stays updated, backed up and online.',
   E'Software, theme and plugin updates\nBackups and uptime monitoring\nSecurity checks\nUp to 5 small content edits', 404),
  ('websites-email', 'Business website', 'business-website', 95,
   'A professional website for your business with up to five pages.',
   E'Up to 5 pages (for example Home, About, Services, Gallery, Contact)\nContact form and Google Map\nBasic SEO set up\nSSL certificate set up\nHosting and domain paid separately', 405),
  ('websites-email', 'Online store starter', 'online-store-starter', 140,
   'An online shop ready to take orders, with M-Pesa or card payments connected.',
   E'Shop set up with up to 20 products\nM-Pesa or card checkout connected\nDelivery options and order emails\nPayment provider fees, hosting and domain paid separately', 406),
  ('content-ads', 'SEO article pack', 'seo-article-pack', 45,
   'Two well-researched articles written to rank on Google and bring visitors to your site.',
   E'2 articles of about 1,000 words each\nKeyword research for each article\nHeadings, meta description and internal links\nReady to publish', 501),
  ('content-ads', 'Facebook and Instagram ad setup', 'facebook-instagram-ad-setup', 60,
   'One Facebook and Instagram ad campaign set up properly, ready to bring customers.',
   E'Campaign and audience targeting\n3 ad designs with copy\nMeta pixel or conversion tracking installed\nAd spend paid separately to Meta', 502),
  ('content-ads', 'Short video pack', 'short-video-pack', 75,
   'Four edited short videos for Reels, TikTok or YouTube Shorts from your own clips.',
   E'4 edited vertical videos\nCaptions, music and transitions\nCover images for each video\nYou send the raw clips', 503),
  ('content-ads', 'Google Ads launch', 'google-ads-launch', 125,
   'A Google Search ads campaign built, tracked and optimised after launch.',
   E'Keyword research and campaign structure\nAds written and extensions set up\nConversion tracking installed\nOptimisation after launch\nAd spend paid separately to Google', 504),
  ('content-ads', 'Done-for-you growth package', 'growth-package', 220,
   'Complete marketing done for you: social media, ads and content together.',
   E'3 social platforms managed (20 posts)\nAds management on Meta or Google\n2 SEO articles\nGrowth report\nAd spend paid separately', 505)
) as v(cat, name, slug, price, summary, description, sort)
join public.service_categories c on c.slug = v.cat
on conflict (slug) do update set category_id = excluded.category_id, name = excluded.name, summary = excluded.summary, description = excluded.description,
  price_type = 'fixed', price = excluded.price, delivery_days = null, status = 'published', sort = excluded.sort, updated_at = now();

-- the paid consultation booking page uses this price; it now matches the catalogue ($15)
insert into public.platform_settings (key, value, is_public) values ('consultation_price', '15'::jsonb, true)
on conflict (key) do update set value = '15'::jsonb, updated_at = now();

-- ---------------------------------------------------------------- catalogue view: hide categories with nothing to buy
create or replace function public.st_portal_services(p_admin boolean)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'categories', (select coalesce(json_agg(c order by c.sort, c.name), '[]') from public.service_categories c
                   where p_admin or exists (select 1 from public.services s where s.category_id = c.id and s.status = 'published')),
    'services', (select coalesce(json_agg(json_build_object('id', s.id, 'category_id', s.category_id, 'category', c.name, 'name', s.name, 'slug', s.slug,
        'summary', s.summary, 'description', s.description, 'price_type', s.price_type, 'price', s.price, 'currency', s.currency,
        'delivery_days', s.delivery_days, 'status', s.status, 'sort', s.sort, 'updated_at', s.updated_at,
        'requests', case when p_admin then (select count(*) from public.service_requests r where r.service_id = s.id) end) order by c.sort, s.sort, s.name), '[]')
      from public.services s join public.service_categories c on c.id = s.category_id
      where p_admin or s.status = 'published'));
$$;

-- ---------------------------------------------------------------- Buy now (fixed-price products)
-- Creates the order (request + approved quotation at the catalogue price) and issues the invoice in one transaction.
-- Payment, the automatic project, receipts and emails then follow the existing flow (st_portal_apply_payment).
create or replace function public.st_portal_buy(p_user uuid, p_service uuid, p_data jsonb, p_ip text, p_ua text)
returns json language plpgsql security definer set search_path = public as $$
declare s public.services; v_cat text; r public.service_requests; q public.quotations; i public.invoices; v_conf timestamptz; v_notes text; v_site text; v_existing uuid; v_existing_no text;
begin
  perform public.st_portal_active(p_user);
  select email_confirmed_at into v_conf from auth.users where id = p_user;
  if v_conf is null then
    raise exception 'Please confirm your email address before buying. Open the confirmation link we emailed you when you signed up, then try again.' using errcode = '22023';
  end if;
  select * into s from public.services where id = p_service and status = 'published';
  if not found then raise exception 'That service is not available.' using errcode = '22023'; end if;
  if s.price_type <> 'fixed' or s.price is null or s.price <= 0 then raise exception 'This service is priced on request. Please send a request instead.' using errcode = '22023'; end if;
  -- an unpaid order for the same product from the last 7 days is reused instead of creating duplicates
  select i2.id, i2.number into v_existing, v_existing_no from public.invoices i2
    join public.quotations q2 on q2.id = i2.quotation_id join public.service_requests r2 on r2.id = q2.request_id
    where i2.user_id = p_user and r2.service_id = s.id and i2.status = 'issued' and i2.amount_paid = 0 and i2.created_at > now() - interval '7 days'
    order by i2.created_at desc limit 1;
  if v_existing is not null then
    return json_build_object('invoice_id', v_existing, 'invoice_number', v_existing_no, 'existing', true);
  end if;
  if (select count(*) from public.service_requests where user_id = p_user and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'You have placed many orders in the last hour. Please wait a little.' using errcode = '22023';
  end if;
  v_notes := nullif(trim(coalesce(p_data ->> 'notes', '')), '');
  if v_notes is not null and char_length(v_notes) > 3000 then raise exception 'Your notes are too long (3000 characters at most).' using errcode = '22023'; end if;
  v_site := nullif(trim(coalesce(p_data ->> 'website_url', '')), '');
  if v_site is not null and (v_site !~* '^https?://[^\s]+$' or char_length(v_site) > 300) then raise exception 'The website or page link must start with http:// or https://.' using errcode = '22023'; end if;
  select name into v_cat from public.service_categories where id = s.category_id;

  insert into public.service_requests (ref, user_id, service_id, category, service_name, requirements, website_url, social_urls, status)
  values (public.st_portal_ref('SR'), p_user, s.id, v_cat, left(s.name, 100),
          coalesce(case when char_length(v_notes) >= 10 then v_notes end, 'Order for ' || s.name || ' from the catalogue at $' || to_char(s.price, 'FM999999990.00') || '.' || coalesce(' Notes: ' || v_notes, '')),
          v_site, '{}', 'approved')
  returning * into r;
  insert into public.quotations (ref, request_id, user_id, status, title, scope, deliverables, items, subtotal, discount, total, currency, expires_at, sent_at, created_by)
  values (public.st_portal_ref('QT'), r.id, p_user, 'sent', s.name, coalesce(s.summary, s.name) || E'\n\nFixed catalogue price.', s.description,
          jsonb_build_array(jsonb_build_object('description', s.name, 'qty', 1, 'unit_price', s.price, 'amount', s.price)), s.price, 0, s.price, 'USD',
          (now() at time zone 'Africa/Nairobi')::date + 7, now(), null)
  returning * into q;
  update public.quotations set status = 'approved', responded_at = now(), updated_at = now(),
    accepted_snapshot = jsonb_build_object('ref', q.ref, 'version', q.version, 'title', q.title, 'scope', q.scope, 'deliverables', q.deliverables, 'items', q.items,
      'subtotal', q.subtotal, 'discount', q.discount, 'total', q.total, 'currency', q.currency, 'accepted_at', now(), 'accepted_by', p_user, 'source', 'catalogue', 'service_slug', s.slug)
  where id = q.id returning * into q;
  i := public.st_portal_invoice_for_quote(q, null);       -- also notifies and emails the client
  perform public.st_portal_notify_admins('request', 'New order ' || r.ref || ': ' || s.name || ' ($' || to_char(s.price, 'FM999999990.00') || ')',
    'A client ordered ' || s.name || ' from the catalogue. Invoice ' || i.number || ' was issued; work starts once it is paid.' || coalesce(E'\n\nClient notes: ' || left(v_notes, 600), ''),
    '/admin/#/requests/' || r.id);
  perform public.st_audit(p_user, 'order.create', 'request', r.id::text, null,
    jsonb_build_object('ref', r.ref, 'service', s.slug, 'price', s.price, 'quotation', q.ref, 'invoice', i.number), p_ip, p_ua);
  return json_build_object('invoice_id', i.id, 'invoice_number', i.number, 'total', i.total, 'request_ref', r.ref, 'existing', false);
end $$;

revoke all on function public.st_portal_buy(uuid, uuid, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.st_portal_buy(uuid, uuid, jsonb, text, text) to service_role;
revoke all on function public.st_portal_services(boolean) from public, anon, authenticated;
grant execute on function public.st_portal_services(boolean) to service_role;
