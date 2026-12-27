/* SocialTush AI Ad Studio: rule-based ad validator. Deterministic checks, no AI.
 * Returns three separate states: technically validated, policy risk reviewed, ready for human review.
 * It never claims platform approval: only Meta, TikTok, Google etc. can approve an ad. */
(function (root) {
  'use strict';
  function norm(s) { return String(s || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' '); }
  function len(s) { return Array.from(String(s || '')).length; }

  // Numbers, prices, percentages and durations that appear in ad text.
  function figures(s) {
    var out = [], re = /(?:[$€£₦]|\b(?:kes|ksh|usd|eur|gbp|ngn|zar|ugx|tzs|inr|rs)\.?\s?)?\d[\d,.]*\s?(?:%|percent|k\b|m\b)?/gi, m;
    while ((m = re.exec(String(s || '')))) { var raw = m[0].trim(); var digits = raw.replace(/[^\d]/g, ''); if (digits) out.push({ raw: raw, digits: digits.replace(/^0+(?=\d)/, '') }); }
    return out;
  }
  function factDigits(facts) {
    var set = {}; figures(facts).forEach(function (f) { set[f.digits] = 1; var d = f.digits.replace(/0+$/, ''); if (d) set[d] = 1; });
    return set;
  }
  function urlProblems(text) {
    var probs = [], re = /\b((?:https?:\/\/|www\.)[^\s<>"')\]]+|[a-z0-9-]+\.(?:com|net|org|co\.ke|co|io|app|ke|uk|shop|store)(?:\/[^\s<>"')\]]*)?)/gi, m;
    while ((m = re.exec(String(text || '')))) {
      var u = m[1].replace(/[.,!?;:]+$/, '');
      var full = /^https?:\/\//i.test(u) ? u : 'https://' + u.replace(/^www\./i, 'www.');
      try { var p = new URL(full); if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(p.hostname) || /\.\./.test(p.hostname)) probs.push(u); if (/^http:\/\//i.test(u)) probs.push(u + ' (not https)'); } catch (e) { probs.push(u); }
    }
    return probs;
  }
  function hasCta(text, ctas) {
    var t = norm(text);
    if ((ctas || []).some(function (c) { return t.indexOf(norm(c)) >= 0; })) return true;
    return /\b(shop|buy|order|book|call|contact|visit|sign up|register|join|download|install|learn more|get|claim|reserve|try|message|whatsapp|dm|reply|enquire|inquire|subscribe|apply|start|discover|explore|tap|click)\b/i.test(t) ||
      /\b(compra|pide|reserva|llama|visita|contáctanos|descarga|achète|commande|réserve|appelle|visite|compre|peça|reserve|ligue|nunua|piga simu|tembelea|agiza)\b/i.test(t);
  }

  function validate(ad, ctx, rules) {
    rules = rules || root.ST_AD_RULES;
    var P = rules.platforms[ad.platform];
    var tech = [], policy = [], info = [];
    if (!P) return { ok: false, error: 'Unknown platform' };
    var facts = String(ctx.facts || ''), allText = Object.keys(ad.fields || {}).map(function (k) { return ad.fields[k] || ''; }).join('\n');
    var allWithTags = allText + ' ' + (ad.hashtags || []).join(' ');

    // 1. Required campaign information
    ['business', 'product', 'description'].forEach(function (k) { if (!String(ctx[k] || '').trim()) tech.push({ level: 'fail', msg: 'Missing required campaign information: ' + k + '.' }); });

    // 2. Field lengths against the platform's limits
    Object.keys(P.fields).forEach(function (k) {
      var f = P.fields[k], v = (ad.fields || {})[k];
      if (v == null || !String(v).trim()) { tech.push({ level: 'fail', msg: f.label + ' is empty.' }); return; }
      if (f.list) {
        var items = String(v).split('\n').map(function (x) { return x.trim(); }).filter(Boolean), over = items.filter(function (x) { return len(x) > f.max; });
        if (items.length < f.list.min || items.length > f.list.max) tech.push({ level: 'fail', msg: f.label + ': ' + items.length + ' given; ' + P.name + ' needs ' + f.list.min + ' to ' + f.list.max + '.' });
        else tech.push({ level: 'pass', msg: f.label + ': ' + items.length + ' (' + f.list.min + ' to ' + f.list.max + ' allowed).' });
        if (over.length) tech.push({ level: 'fail', msg: f.label + ': ' + over.length + ' over the ' + f.max + '-character limit (' + over.map(function (x) { return '"' + x + '" ' + len(x); }).join(', ') + ').' });
        else tech.push({ level: 'pass', msg: f.label + ': every one is within ' + f.max + ' characters.' });
        if ((P.noExclaimIn || []).indexOf(k) >= 0 && /!/.test(v)) tech.push({ level: 'fail', msg: f.label + ': ' + P.name + ' does not allow exclamation marks here.' });
        var dup = items.filter(function (x, i) { return items.findIndex(function (y) { return y.toLowerCase() === x.toLowerCase(); }) !== i; });
        if (dup.length) tech.push({ level: 'warn', msg: f.label + ': repeated text (' + dup.join(', ') + ').' });
        return;
      }
      var n = len(v);
      if (n > f.max) tech.push({ level: 'fail', msg: f.label + ': ' + n + ' characters, over the ' + f.max + '-character limit.' });
      else if (n > f.rec) tech.push({ level: 'warn', msg: f.label + ': ' + n + ' characters. Over the recommended ' + f.rec + ', so it may be cut off.' });
      else tech.push({ level: 'pass', msg: f.label + ': ' + n + ' / ' + f.max + ' characters.' });
    });

    // 3. Call to action
    if (!hasCta(allText + ' ' + (ad.cta || ''), P.ctas)) tech.push({ level: 'fail', msg: 'No clear call to action found.' });
    else tech.push({ level: 'pass', msg: 'Call to action present.' });

    // 4. URLs
    var bad = urlProblems(allText + ' ' + (ctx.website || ''));
    if (bad.length) tech.push({ level: 'fail', msg: 'Malformed or insecure URL: ' + bad.join(', ') });
    if (!P.links && /(https?:\/\/|www\.)/i.test(allText)) tech.push({ level: 'warn', msg: P.name + ' does not make links in this text clickable. Use the ad\u2019s website/button field instead.' });

    // 5. Formatting the platform does not support
    if (P.emoji === false && /\p{Extended_Pictographic}/u.test(allText)) tech.push({ level: 'warn', msg: 'Emojis are not recommended on ' + P.name + '.' });
    if (/<[a-z/][^>]*>|\*\*|__|^#{1,6}\s/im.test(allText)) tech.push({ level: 'fail', msg: 'Contains HTML or Markdown formatting that ' + P.name + ' will show as raw characters.' });
    var tags = (ad.hashtags || []).length + (allText.match(/(^|\s)#[\p{L}\p{N}_]+/gu) || []).length;
    if (tags > P.hashtags.max) tech.push({ level: P.hashtags.max === 0 ? 'warn' : 'fail', msg: tags + ' hashtags. ' + P.name + (P.hashtags.max === 0 ? ' does not use hashtags in ads.' : ' allows or recommends at most ' + P.hashtags.max + '.') });
    if (/(.)\1{4,}/.test(allText) || /!!{2,}/.test(allText)) tech.push({ level: 'warn', msg: 'Repeated characters or punctuation (for example "!!!") can be rejected as low quality.' });
    var caps = (allText.match(/\b[A-Z]{4,}\b/g) || []).filter(function (w) { return !/^(HTML|SEO|IPTV|USA|NYC|FAQ|WIFI|KENYA)$/.test(w) && facts.indexOf(w) < 0; });
    if (caps.length > 2) tech.push({ level: 'warn', msg: 'Excessive capital letters (' + caps.slice(0, 3).join(', ') + ').' });

    // 6. Creative aspect ratio
    if (ctx.ratio) { if (P.ratios.indexOf(ctx.ratio) < 0) tech.push({ level: 'fail', msg: 'Creative ratio ' + ctx.ratio + ' is not a standard ' + P.name + ' format (' + P.ratios.join(', ') + ').' }); else tech.push({ level: 'pass', msg: 'Creative ratio ' + ctx.ratio + ' fits ' + P.name + '.' }); }

    // 7. Disclosure fields
    if (P.disclosure === 'optout' && !/\b(stop|opt.?out|unsubscribe)\b/i.test(allText)) tech.push({ level: 'warn', msg: 'Marketing messages on WhatsApp should tell people how to opt out (for example "Reply STOP to opt out").' });

    // 8. Facts check: figures and claims must come from the business information
    var known = factDigits(facts);
    var invented = figures(allWithTags.replace(/(^|\n)\s*\d{1,2}[.)]\s+/g, '$1')).filter(function (f) { return !known[f.digits] && !known[f.digits.replace(/0+$/, '')] && f.digits.length > 0 && !/^(24|7|365|1|2|3)$/.test(f.digits); });
    if (invented.length) policy.push({ level: 'fail', msg: 'Figures not in your business information: ' + invented.map(function (f) { return f.raw; }).join(', ') + '. Remove them or add them to your details if they are true.' });
    var low = norm(allWithTags), factLow = norm(facts);
    var claims = rules.risk.guarantees.filter(function (w) { return low.indexOf(w) >= 0 && factLow.indexOf(w) < 0; });
    if (claims.length) policy.push({ level: 'fail', msg: 'Claims that need proof or are often rejected: ' + claims.join(', ') + '.' });
    var claimsOwn = rules.risk.guarantees.filter(function (w) { return low.indexOf(w) >= 0 && factLow.indexOf(w) >= 0; });
    if (claimsOwn.length) policy.push({ level: 'warn', msg: 'You provided these claims: ' + claimsOwn.join(', ') + '. Platforms may ask for proof, so make sure you can support them.' });
    if (/\b(free)\b/i.test(allWithTags) && !/\bfree\b/i.test(facts)) policy.push({ level: 'fail', msg: '"Free" is used but your details do not mention anything free.' });
    if (/\b(discount|sale|off|offer|promo)\b/i.test(allWithTags) && !String(ctx.promotion || '').trim() && !/\b(discount|sale|% off|offer|promo)\b/i.test(facts)) policy.push({ level: 'warn', msg: 'The copy mentions an offer or discount, but you did not enter a promotion.' });
    if (/\b(limited time|today only|last chance|only \w+ left|hurry|ends tonight)\b/i.test(allWithTags) && !/\b(limited|today only|last chance|left|ends)\b/i.test(facts)) policy.push({ level: 'warn', msg: 'Urgency wording (for example "last chance") must be true, or it counts as misleading.' });
    if (/\b(reviews?|rated|stars?|customers love|testimonial|award)\b/i.test(allWithTags) && !/\b(reviews?|rated|stars?|testimonial|award)\b/i.test(facts)) policy.push({ level: 'fail', msg: 'Mentions reviews, ratings or awards that are not in your business information.' });
    var personal = rules.risk.personal.filter(function (w) { return low.indexOf(w) >= 0; });
    if (personal.length) policy.push({ level: 'fail', msg: 'Personal-attribute wording ("' + personal[0] + '") breaks Meta and other platforms\u2019 rules.' });
    var prohibited = rules.risk.prohibited.filter(function (w) { return (' ' + low + ' ' + factLow + ' ').indexOf(w) >= 0; });
    if (prohibited.length) policy.push({ level: 'fail', msg: 'Prohibited on most ad platforms: ' + prohibited.join(', ') + '.' });
    Object.keys(rules.risk.restricted).forEach(function (cat) {
      var hit = rules.risk.restricted[cat].filter(function (w) { return (' ' + low + ' ' + factLow + ' ').indexOf(w) >= 0; });
      if (hit.length) policy.push({ level: 'warn', msg: 'Restricted category (' + cat + '): platforms require extra approval, licences or targeting limits. Check ' + P.name + '\u2019s policy.' });
    });
    if (!policy.length) policy.push({ level: 'pass', msg: 'No figures, guarantees, reviews or restricted terms beyond your own details were found.' });

    var techOk = !tech.some(function (c) { return c.level === 'fail'; });
    var policyOk = !policy.some(function (c) { return c.level === 'fail'; });
    return {
      platform: ad.platform, rulesVersion: rules.version,
      technical: { ok: techOk, checks: tech },
      policy: { ok: policyOk, checks: policy },
      status: { technicallyValidated: techOk, policyRiskReviewed: true, policyClear: policyOk, readyForHumanReview: techOk && policyOk },
      note: 'Rule-based checks by SocialTush (rules ' + rules.version + '). This is not platform approval: only ' + P.name + '\u2019s own review can approve an ad.'
    };
  }
  var API = { validate: validate, figures: figures, urlProblems: urlProblems, hasCta: hasCta, len: len };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.STAdValidator = API;
})(typeof self !== 'undefined' ? self : this);
