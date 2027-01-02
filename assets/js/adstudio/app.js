/* SocialTush AI Ad Studio: interface. */
(function () {
  'use strict';
  var C = window.STAdCore, V = window.STAdValidator, E = window.STAdEngine, Eng = E.Engine;
  var RULES = window.ST_AD_RULES;
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
  function download(name, data, type) { var url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: type })); var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 3000); }
  function copy(text, btn) { navigator.clipboard && window.isSecureContext ? navigator.clipboard.writeText(text).then(ok) : (function () { var t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); ok(); } catch (e) {} t.remove(); })(); function ok() { if (!btn) return; var o = btn.textContent; btn.textContent = 'Copied'; setTimeout(function () { btn.textContent = o; }, 1300); } }
  function slug(s) { return String(s || 'campaign').toLowerCase().normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'campaign'; }

  var CFG = { enabled: true, settings: { models: { gpu: { id: 'Qwen/Qwen2.5-1.5B-Instruct-GGUF', file: 'qwen2.5-1.5b-instruct-q4_k_m.gguf', label: 'Qwen2.5 1.5B Instruct', mb: 1117 }, cpu: { id: 'bartowski/Qwen2.5-0.5B-Instruct-GGUF', file: 'Qwen2.5-0.5B-Instruct-Q4_0.gguf', label: 'Qwen2.5 0.5B Instruct (light)', mb: 353 }, quality: { id: 'Qwen/Qwen2.5-1.5B-Instruct-GGUF', file: 'qwen2.5-1.5b-instruct-q4_k_m.gguf', label: 'Qwen2.5 1.5B Instruct', mb: 1117 } }, image_generation: false, limits: { max_platforms: 12, max_description: 3000, max_calendar_days: 90, analyses_per_hour: 20 }, languages: ['English', 'Swahili', 'French', 'Spanish', 'Portuguese', 'Arabic', 'German'], platforms: Object.keys(RULES.platforms) } };
  var DEV = null;
  var ERR = {};
  var S = { input: null, strategy: null, ads: {}, keywords: null, negatives: null, hashtags: null, audience: null, validation: {}, favourites: {}, creatives: [], calendar: null, page: null, removed: [], createdAt: null, model: null };

  // ------------------------------------------------------------------ engine status
  function engState(kind, title, text) { $('eng-dot').className = 'stu-dot ' + kind; $('eng-title').textContent = title; $('eng-text').textContent = text; }
  function needModel() {
    if (Eng.ready()) return true;
    engState('warn', 'Start the AI first', DEV && DEV.ok ? 'Click "Start AI" above. The first start takes about a minute; after that it is quick.' : (DEV && DEV.reason) || 'This device cannot run the AI model.');
    $('stu-engine').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('stu-engine').classList.add('stu-flash'); setTimeout(function () { $('stu-engine').classList.remove('stu-flash'); }, 1600);
    return false;
  }
  async function init() {
    try { var c = await E.api('config'); if (c && c.settings) { CFG = c; } if (c && c.rules && c.rules.platforms) { RULES = mergeRules(RULES, c.rules); } } catch (e) { /* built-in defaults */ }
    if (!CFG.enabled) { $('stu-off').hidden = false; $('stu-off').textContent = 'AI Ad Studio is temporarily switched off by the administrator. Performance analysis still works.'; document.querySelectorAll('[data-tab]').forEach(function (b) { if (b.dataset.tab !== 'results') b.disabled = true; }); showTab('results'); fillSelects(); $('stu-engine').hidden = true; return; }
    fillSelects();
    DEV = await E.checkDevice(CFG.settings.models);
    if (root.__ST_TEST_PROVIDER && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) DEV = Object.assign(DEV, { ok: true, reason: null, model: { id: 'test', label: 'Test responder', mb: 1 }, device: 'test' });
    if (!DEV.ok) { engState('bad', 'This device cannot run the AI model', DEV.reason + ' You can still use performance analysis and the creative editor.'); return; }
    Eng.use(DEV.model, DEV.device);
    engState('ok', 'Ready to start the AI', 'If your computer is slow, close heavy programs before starting. The model downloads once and is cached by your browser.');
    $('eng-load').hidden = false; $('eng-load').textContent = DEV.quality ? 'Start AI (faster)' : 'Start AI';
    if (DEV.quality && DEV.quality.file !== DEV.model.file) { $('eng-load-q').hidden = false; $('eng-load-q').textContent = 'Better writing (slower)'; $('eng-load-q').title = 'Measured on a 12-core computer without a graphics card: about 1 minute per section, against about 20 seconds for the standard model.'; }
  }
  var root = window;
  function mergeRules(base, over) { var r = JSON.parse(JSON.stringify(base)); r.version = over.version || r.version; Object.keys(over.platforms || {}).forEach(function (k) { r.platforms[k] = Object.assign({}, r.platforms[k], over.platforms[k]); }); if (over.risk) r.risk = Object.assign({}, r.risk, over.risk); return r; }
  $('eng-load-q').addEventListener('click', function () { Eng.use(DEV.quality, 'wasm'); DEV.model = DEV.quality; this.hidden = true; $('eng-load').click(); });
  $('eng-load').addEventListener('click', async function () {
    var b = this; b.disabled = true; $('eng-load-q').disabled = true; $('eng-prog').hidden = false; var t0 = performance.now();
    engState('busy', 'Preparing the AI…', 'Keep this tab open.');
    try {
      var r = await Eng.provider.load(function (p) { var pct = p.total ? Math.round(p.loaded / p.total * 100) : 0; $('eng-bar').style.width = pct + '%'; engState('busy', 'Preparing the AI… ' + pct + '%', 'The first time takes about a minute. Keep this tab open.'); if (pct >= 100) engState('busy', 'Starting the AI model…', 'Preparing it on your ' + (DEV.device === 'webgpu' ? 'graphics card' : 'processor') + '.'); });
      $('eng-prog').hidden = true; b.hidden = true; $('eng-load-q').hidden = true; S.model = Eng.provider.label;
      engState('ok', 'AI model ready: ' + Eng.provider.label, (Eng.provider.device === 'webgpu' ? 'Using your graphics card. ' : r.threads > 1 ? 'Using ' + r.threads + ' processor threads. ' : r.multithread ? 'Using one processor thread. ' : 'Using one processor thread (this browser does not allow more). ') + 'Everything you generate is written on this device.');
      E.track('load_model', true, performance.now() - t0); Eng.touch();
      // read the shared opening of every ad instruction now, while the visitor fills in the form, so the first ad starts sooner
      if (Eng.provider.id !== 'test') Eng.run(C.adWarm({ language: $('f-language').value || 'English', tone: $('f-tone').value || 'Professional' }), { maxTokens: 1 }).catch(function () {});
    } catch (e) {
      $('eng-prog').hidden = true; b.disabled = false; $('eng-load-q').disabled = false;
      engState('bad', 'The AI model could not start', String(e.message || e) + ' Try closing other tabs and loading again.');
      E.track('load_model', false, performance.now() - t0, e.message);
    }
  });
  $('eng-stop').addEventListener('click', function () { Eng.abort(); });
  Eng.on(function (s) {
    if ('running' in s) $('eng-stop').hidden = !s.running;
    if (s.released) engState('ok', 'AI resting to free memory', 'It was not in use, so its memory was given back to your computer. It restarts by itself in a few seconds the next time you generate.');
    if (s.reloading) engState('busy', 'Restarting the AI\u2026', 'This takes a few seconds.');
    if (s.reloadFailed) engState('bad', 'The AI could not restart', s.reloadFailed);
    if (s.reloaded) engState('ok', 'AI model ready: ' + Eng.provider.label, 'Everything you generate is written on this device.');
  });

  async function ask(feature, messages, opts) {
    opts = opts || {};
    var t0 = performance.now(), live = $('stu-live'), n = 0, buf = '', raf = 0; writing++;
    try {
      var r = await Eng.run(messages, { maxTokens: opts.maxTokens || 450, temperature: opts.temperature || 0, repeatPenalty: opts.repeatPenalty, onToken: function (t) { n++; if (opts.live !== false && live) { buf += t; if (!raf) raf = requestAnimationFrame(function () { raf = 0; live.textContent = (live.textContent + buf).slice(-160); buf = ''; }); } if (opts.onToken) opts.onToken(t); } });
      E.track(feature, true, performance.now() - t0); writing--; keep(feature, r.text);
      return r.text;
    } catch (e) { writing--; E.track(feature, false, performance.now() - t0, e.message); throw e; }
  }
  // logged in: one entry for everything written in one go (st-track.js)
  var wrote = [], writing = 0, wroteT = 0, NAMES = { strategy: 'Strategy', platform_ad: 'Ad', variations: 'Ad variation', hashtags: 'Hashtags', audience: 'Audience', image: 'Image ideas', improve: 'Improved ad', keyword_research: 'Headlines', calendar: 'Content calendar', assistant: 'Assistant' };
  function keep(feature, text) { clearTimeout(wroteT); wrote.push((NAMES[feature] || feature).toUpperCase() + '\n' + text); wroteT = setTimeout(function later() { if (writing) { wroteT = setTimeout(later, 3000); return; } var t = wrote.join('\n\n'), b = S.input || {}; wrote = []; document.dispatchEvent(new CustomEvent('st-ran', { detail: { label: b.product || b.business || NAMES[feature], text: t } })); }, 3000); }
  function running(on, text) { $('stu-run').hidden = !on; if (text) $('stu-run-text').textContent = text; if (on) $('stu-live').textContent = ''; }

  // ------------------------------------------------------------------ selects, tabs, wizard
  function fillSelects() {
    C.TONES.forEach(function (t) { $('f-tone').appendChild(new Option(t, t)); });
    CFG.settings.languages.forEach(function (l) { $('f-language').appendChild(new Option(l, l)); $('kr-language').appendChild(new Option(l, l)); });
    var oc = $('f-objectives');
    Object.keys(C.OBJECTIVES).forEach(function (k, i) { var l = el('label', 'stu-choice'); var r = el('input'); r.type = 'radio'; r.name = 'objective'; r.value = k; if (i === 0) r.checked = true; l.appendChild(r); l.appendChild(el('span', null, C.OBJECTIVES[k])); oc.appendChild(l); });
    var pc = $('f-platforms');
    CFG.settings.platforms.forEach(function (k) { if (!RULES.platforms[k]) return; var l = el('label', 'stu-choice'); var r = el('input'); r.type = 'checkbox'; r.name = 'platforms'; r.value = k; if (['facebook', 'instagram'].indexOf(k) >= 0) r.checked = true; l.appendChild(r); l.appendChild(el('span', null, RULES.platforms[k].name)); pc.appendChild(l);
      $('im-platform').appendChild(new Option(RULES.platforms[k].name, k)); });
  }
  function showTab(t) {
    document.querySelectorAll('[data-tab]').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.tab === t ? 'true' : 'false'); });
    document.querySelectorAll('[data-panel]').forEach(function (p) { p.hidden = p.dataset.panel !== t; });
    if (t === 'improve' && S.input && !$('im-facts').value) $('im-facts').value = C.factsText(S.input).slice(0, 1500);
    if (t === 'research' && S.input) { if (!$('kr-product').value) $('kr-product').value = S.input.product; if (!$('kr-country').value) $('kr-country').value = S.input.country; }
  }
  document.querySelectorAll('[data-tab]').forEach(function (b) { b.addEventListener('click', function () { showTab(b.dataset.tab); }); });

  var step = 1;
  function gather() {
    return { business: $('f-business').value, product: $('f-product').value, description: $('f-description').value, website: $('f-website').value, price: $('f-price').value, promotion: $('f-promotion').value,
      tone: $('f-tone').value, language: $('f-language').value, instructions: $('f-instructions').value, country: $('f-country').value, market: $('f-market').value, audience: $('f-audience').value,
      budget: $('f-budget').value, duration: $('f-duration').value, objective: (document.querySelector('input[name=objective]:checked') || {}).value,
      platforms: Array.prototype.map.call(document.querySelectorAll('input[name=platforms]:checked'), function (x) { return x.value; }),
      pageFacts: S.page && S.page.useFacts ? [S.page.title, S.page.description, S.page.headings.slice(0, 6).join('; ')].filter(Boolean).join('. ') : '' };
  }
  var STEP_FIELDS = { 1: ['business', 'product', 'description', 'website'], 2: ['objective'], 3: ['platforms'], 4: [] };
  function showStep(n) {
    step = n;
    document.querySelectorAll('.stu-step').forEach(function (f) { f.hidden = +f.dataset.step !== n; });
    document.querySelectorAll('#stu-steps li').forEach(function (li) { var s = +li.dataset.step; li.classList.toggle('on', s === n); li.classList.toggle('done', s < n || (s >= 6 && S.input && Object.keys(S.ads).length && s <= 9)); });
    $('step-back').disabled = n === 1; $('step-next').hidden = n >= 5; $('step-hint').textContent = n === 4 ? 'Everything here is optional.' : n === 1 ? 'Website, price and promotion are optional.' : '';
    $('stu-errors').textContent = '';
    if (n === 5) summary();
  }
  function validStep(n) {
    var r = C.readInput(gather(), CFG.settings.limits), errs = r.errors.filter(function (e) { return (STEP_FIELDS[n] || []).indexOf(e.field) >= 0; });
    if (r.data.platforms.length > CFG.settings.limits.max_platforms && n === 3) errs.push({ field: 'platforms', msg: 'Choose at most ' + CFG.settings.limits.max_platforms + ' platforms.' });
    document.querySelectorAll('#stu-form [aria-invalid]').forEach(function (x) { x.removeAttribute('aria-invalid'); });
    errs.forEach(function (e) { var f = $('f-' + e.field); if (f) f.setAttribute('aria-invalid', 'true'); });
    $('stu-errors').textContent = errs.map(function (e) { return e.msg; }).join('\n') + (r.warnings.length && n === 1 ? (errs.length ? '\n' : '') + r.warnings.map(function (w) { return w.msg; }).join('\n') : '');
    if (n === 1 && r.warnings.length) errs = errs.concat(r.warnings);
    if (errs.length) { var first = document.querySelector('#stu-form [aria-invalid]'); if (first) first.focus(); }
    return !errs.length;
  }
  $('step-next').addEventListener('click', function () { if (validStep(step)) showStep(step + 1); });
  $('step-back').addEventListener('click', function () { if (step > 1) showStep(step - 1); });
  document.querySelectorAll('#stu-steps li').forEach(function (li) { li.addEventListener('click', function () { var s = +li.dataset.step; if (s <= 5 && s < step) showStep(s); else if (s >= 6 && S.input && Object.keys(S.ads).length) $({ 6: 'sec-copy', 7: 'sec-creative', 8: 'sec-validate', 9: 'sec-export' }[s] || 'stu-out').scrollIntoView({ behavior: 'smooth' }); }); });
  $('plat-all').addEventListener('click', function () { document.querySelectorAll('input[name=platforms]').forEach(function (x) { x.checked = true; }); });
  $('plat-none').addEventListener('click', function () { document.querySelectorAll('input[name=platforms]').forEach(function (x) { x.checked = false; }); });
  function counts() { document.querySelectorAll('.stu-count').forEach(function (c) { var f = $(c.dataset.for); var max = c.dataset.for === 'f-description' ? CFG.settings.limits.max_description : f.maxLength; c.textContent = f.value.length + ' / ' + max; c.classList.toggle('over', f.value.length > max); }); }
  document.addEventListener('input', counts); counts();
  function summary() {
    var b = C.readInput(gather(), CFG.settings.limits).data, s = clear($('stu-summary'));
    [['Business', b.business], ['Product', b.product], ['Objective', C.OBJECTIVES[b.objective]], ['Platforms', b.platforms.map(function (p) { return RULES.platforms[p].name; }).join(', ')], ['Market', [b.market, b.country].filter(Boolean).join(', ') || 'Not set'], ['Language', b.language]].forEach(function (r) { var d = el('div'); d.appendChild(el('b', null, r[0])); d.appendChild(el('span', null, r[1] || '')); s.appendChild(d); });
  }

  // ------------------------------------------------------------------ website analysis
  $('f-analyze').addEventListener('click', async function () {
    var url = $('f-website').value.trim(), box = $('site-box'), b = this;
    box.hidden = false; clear(box);
    if (!url) { box.appendChild(el('p', 'stu-err', 'Enter your website address first.')); return; }
    var bad = V.urlProblems(url); if (bad.length || !/\.[a-z]{2,}/i.test(url)) { box.appendChild(el('p', 'stu-err', 'That does not look like a valid website address (for example: https://yourshop.com).')); return; }
    b.disabled = true; box.appendChild(el('p', null, 'Reading ' + url + '…'));
    try {
      var p = await E.api('analyze', { url: url }); S.page = p; clear(box);
      box.appendChild(el('h3', null, 'What we found on ' + new URL(p.url).hostname));
      var dl = el('dl', 'stu-dl');
      [['Title', p.title], ['Meta description', p.description || 'None found'], ['Main headings', p.headings.slice(0, 6).join(' · ') || 'None found'], ['Calls to action on the page', p.ctas.join(', ') || 'None found'], ['Prices shown', p.prices.join(', ') || 'None found'], ['Page language', p.language || 'Not declared']].forEach(function (r) { dl.appendChild(el('dt', null, r[0])); dl.appendChild(el('dd', null, r[1])); });
      box.appendChild(dl);
      if (p.paragraphs.length) { var det = el('details'); det.appendChild(el('summary', null, 'Page text we read (' + p.words + ' words)')); det.appendChild(el('p', 'stu-small', p.paragraphs.slice(0, 6).join(' '))); box.appendChild(det); }
      var lab = el('label', 'stu-check'), cb = el('input'); cb.type = 'checkbox'; cb.checked = true; cb.addEventListener('change', function () { S.page.useFacts = cb.checked; }); S.page.useFacts = true;
      lab.appendChild(cb); lab.appendChild(document.createTextNode(' Give the page title, description and headings to the AI as extra facts')); box.appendChild(lab);
      if (!$('f-description').value.trim() && (p.description || p.paragraphs[0])) { var use = el('button', 'hz-btn', 'Use the page description as my description'); use.type = 'button'; use.addEventListener('click', function () { $('f-description').value = [p.description, p.paragraphs[0]].filter(Boolean).join(' ').slice(0, 1500); counts(); }); box.appendChild(use); }
      box.appendChild(el('p', 'stu-note', 'Retrieved ' + new Date(p.retrieved_at).toLocaleString() + '. Nothing was stored.'));
    } catch (e) { clear(box); box.appendChild(el('p', 'stu-err', e.message + ' You can paste your business description instead.')); }
    b.disabled = false;
  });

  // ------------------------------------------------------------------ generation
  $('stu-generate').addEventListener('click', async function () {
    for (var s = 1; s <= 4; s++) if (!validStep(s)) { showStep(s); return; }
    if (!needModel()) return;
    var r = C.readInput(gather(), CFG.settings.limits);
    S = Object.assign(S, { input: r.data, strategy: null, ads: {}, keywords: null, negatives: null, hashtags: null, audience: null, validation: {}, favourites: {}, calendar: null, removed: [], createdAt: Date.now(), model: Eng.provider.label });
    $('stu-out').hidden = false; ['out-strategy', 'out-copy', 'out-keywords', 'out-hashtags', 'out-audience', 'out-validate'].forEach(function (id) { clear($(id)).appendChild(el('p', 'stu-wait', 'Waiting…')); });
    buildPlatformTabs();
    var btn = this; btn.disabled = true;
    S.hashtags = C.readHashtags('', S.input); // rule-based tags from your own details until the AI writes more
    ['strategy', 'keywords', 'hashtags', 'audience'].forEach(function (k) { placeholder(k); });
    try {
      for (var i = 0; i < S.input.platforms.length; i++) await genPlatform(S.input.platforms[i], 'main');
      runValidation();
      document.querySelectorAll('#stu-steps li').forEach(function (li) { if (+li.dataset.step >= 6) li.classList.add('done'); });
    } catch (e) { $('stu-errors').textContent = 'Generation stopped: ' + e.message; }
    running(false); btn.disabled = false;
  });
  var SEC_TEXT = { strategy: ['out-strategy', 'Write the campaign strategy', 'Angle, selling proposition, pain points, structure, creative approach, testing and a suggested budget split.'], keywords: ['out-keywords', 'Find keywords', 'Search keywords taken from your website and your details, with intent, relevance, placement and negative keywords. No AI start needed.'], hashtags: ['out-hashtags', 'Write more hashtags', 'The ads already use hashtags built from your business name, product and location. The AI can add industry and campaign hashtags.'], audience: ['out-audience', 'Write audience ideas', 'Ages, markets, interests, segments and exclusions, each with a reason.'] };
  function placeholder(k) {
    var t = SEC_TEXT[k], n = clear($(t[0]));
    n.appendChild(el('p', 'stu-note', t[2] + ' Written only when you ask, so your ads are ready sooner.'));
    var b = el('button', 'hz-go hz-go-alt', t[1]); b.type = 'button';
    b.addEventListener('click', function () { var r = document.querySelector('[data-regen=' + k + ']'); if (r) r.click(); });
    n.appendChild(b);
    if (k === 'hashtags' && S.hashtags) renderHashtagsInto(n);
    var head = document.querySelector('[data-regen=' + k + ']'); if (head) head.textContent = 'Write';
  }
  function fail(id, e, retry) { var n = clear($(id)); n.appendChild(el('p', 'stu-err', 'This part could not be generated: ' + e.message)); if (retry) { var b = el('button', 'hz-btn', 'Try again'); b.type = 'button'; b.addEventListener('click', retry); n.appendChild(b); } }
  async function genStrategy() {
    running(true, 'Planning the campaign strategy…');
    try { var st = C.readStrategy(await ask('strategy', C.strategyPrompt(S.input), { maxTokens: 520 }), S.input); if (!st.angle && !st.usp && !st.structure) throw new Error('the model\u2019s answer did not follow the format. Try again.'); S.strategy = st; S.budget = C.budgetSplit(S.input); renderStrategy(); }
    catch (e) { fail('out-strategy', e, genStrategy); throw e; }
  }
  async function genPlatform(pid, variant) {
    var name = RULES.platforms[pid].name;
    running(true, 'Writing the ' + name + (variant !== 'main' ? ' version ' + variant : '') + ' ad…');
    S.ads[pid] = S.ads[pid] || {};
    try {
      var text = await ask(variant === 'main' ? 'platform_ad' : 'variations', C.platformPrompt(S.input, pid, RULES, variant === 'main' ? null : variant, S.strategy), { maxTokens: C.PLATFORM_FIELDS[pid].indexOf('SCRIPT') >= 0 ? 380 : 260, temperature: variant === 'main' ? 0 : 0.6, repeatPenalty: 1.15 });
      var ad = C.readPlatform(text, S.input, pid, RULES);
      if (!Object.keys(ad.fields).some(function (k) { return ad.fields[k]; })) throw new Error('the model\u2019s answer did not follow the format. Try again.');
      ad.hashtags = tagsFor(pid); ad.variant = variant; S.ads[pid][variant] = ad;
      if (!S.favourites[pid]) S.favourites[pid] = variant;
      delete ERR[pid];
      renderAds(pid);
    } catch (e) { if (variant !== 'main' || !S.ads[pid].main) S.ads[pid][variant] = null; ERR[pid] = e; renderAds(pid); throw e; }
  }
  function tagsFor(pid) { var P = RULES.platforms[pid]; if (!S.hashtags || !P.hashtags.max) return []; return S.hashtags.relevant.concat(S.hashtags.brand).filter(function (v, i, a) { return a.indexOf(v) === i; }).slice(0, Math.min(P.hashtags.rec || 1, P.hashtags.max)); }
  function hostOf(u) { try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; } }
  // Keywords come from the business website and the visitor's own details. No AI model is used, so this step is
  // instant and cannot run the device out of memory.
  async function genKeywords() {
    var url = (S.input.website || '').trim(), note = null;
    if (url && !(S.page && hostOf(S.page.url) === hostOf(url))) {
      running(true, 'Reading ' + hostOf(url) + ' for keywords\u2026');
      try { S.page = await E.api('analyze', { url: url }); S.page.useFacts = true; }
      catch (e) { S.page = null; note = 'Could not read ' + url + ': ' + e.message + ' The keywords below come from your own details only.'; }
    }
    var page = url && S.page && hostOf(S.page.url) === hostOf(url) ? S.page : null;
    try {
      S.keywords = C.siteKeywords(page, S.input); S.negatives = C.negatives(S.input, S.keywords);
      S.kwFrom = page ? { host: hostOf(page.url), words: page.words, headings: (page.headings || []).length } : null;
      renderKeywords(note || (url ? null : 'Add your website in step 1 and the keywords will also come from its title, headings and text.'));
    } catch (e) { fail('out-keywords', e, genKeywords); }
  }
  async function genHashtags() {
    running(true, 'Choosing hashtags…');
    try { S.hashtags = C.readHashtags(await ask('hashtags', C.hashtagPrompt(S.input), { maxTokens: 160 }), S.input); Object.keys(S.ads).forEach(function (pid) { Object.keys(S.ads[pid]).forEach(function (v) { if (S.ads[pid][v]) S.ads[pid][v].hashtags = tagsFor(pid); }); renderAds(pid); }); renderHashtags(); }
    catch (e) { fail('out-hashtags', e, genHashtags); }
  }
  async function genAudience() {
    running(true, 'Thinking about your audience…');
    try { var au = C.readAudience(await ask('audience', C.audiencePrompt(S.input), { maxTokens: 520 }), S.input); if (['age', 'markets', 'interests', 'segments', 'characteristics', 'problems', 'motivations', 'exclusions'].filter(function (k) { return au[k] && au[k].items.length; }).length < 2) throw new Error('the model\u2019s answer did not follow the format. Try again.'); S.audience = au; renderAudience(); }
    catch (e) { fail('out-audience', e, genAudience); }
  }
  document.querySelectorAll('[data-regen]').forEach(function (b) {
    b.addEventListener('click', async function () {
      if (!S.input || (b.dataset.regen !== 'keywords' && !needModel())) return; b.disabled = true;
      try { await ({ strategy: genStrategy, keywords: genKeywords, hashtags: genHashtags, audience: genAudience })[b.dataset.regen](); b.textContent = 'Regenerate'; } catch (e) {}
      running(false); b.disabled = false; runValidation();
    });
  });

  // ------------------------------------------------------------------ rendering
  function kv(parent, label, value) { if (!value || (Array.isArray(value) && !value.length)) return; var d = el('div', 'stu-kv'); d.appendChild(el('b', null, label)); if (Array.isArray(value)) { var u = el('ul'); value.forEach(function (v) { u.appendChild(el('li', null, v)); }); d.appendChild(u); } else d.appendChild(el('p', null, value)); parent.appendChild(d); }
  function removedNote(parent, list) {
    if (!list || !list.length) return;
    var det = el('details', 'stu-removed'); det.appendChild(el('summary', null, 'Fact guard removed ' + list.length + ' sentence' + (list.length > 1 ? 's' : '') + ' that went beyond your details'));
    var u = el('ul'); list.forEach(function (r) { var li = el('li'); li.appendChild(el('q', null, r.text)); li.appendChild(document.createTextNode(' \u2013 ' + r.reason)); u.appendChild(li); }); det.appendChild(u); parent.appendChild(det);
  }
  function renderStrategy() {
    var s = S.strategy, n = clear($('out-strategy'));
    kv(n, 'Campaign objective', C.OBJECTIVES[S.input.objective]); kv(n, 'Recommended advertising angle', s.angle); kv(n, 'Main selling proposition', s.usp); kv(n, 'Customer pain points', s.pains); kv(n, 'Customer benefits', s.benefits);
    kv(n, 'Suggested campaign structure', s.structure); kv(n, 'Recommended creative approach', s.creative); kv(n, 'Campaign duration', s.duration); kv(n, 'Testing strategy', s.testing); kv(n, 'How to measure performance', s.measure);
    var b = S.budget, d = el('div', 'stu-kv'); d.appendChild(el('b', null, 'Suggested budget allocation')); var t = el('table', 'stu-table'); var hr = el('tr'); ['Platform', 'Share'].concat(b.rows[0] && b.rows[0].amount != null ? ['Amount'] : []).forEach(function (h) { hr.appendChild(el('th', null, h)); }); t.appendChild(hr);
    b.rows.forEach(function (r) { var tr = el('tr'); tr.appendChild(el('td', null, RULES.platforms[r.platform].name)); tr.appendChild(el('td', null, r.percent + '%')); if (r.amount != null) tr.appendChild(el('td', null, (b.currency ? b.currency + ' ' : '') + r.amount.toLocaleString())); t.appendChild(tr); });
    d.appendChild(t); d.appendChild(el('p', 'stu-note', b.note + ' ' + b.testing)); n.appendChild(d);
    removedNote(n, s.removed);
  }
  var curP = null;
  function buildPlatformTabs() {
    var t = clear($('stu-ptabs'));
    S.input.platforms.forEach(function (pid, i) { var b = el('button', null, RULES.platforms[pid].name); b.type = 'button'; b.setAttribute('role', 'tab'); b.dataset.p = pid; b.setAttribute('aria-selected', i === 0 ? 'true' : 'false'); b.addEventListener('click', function () { curP = pid; t.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-selected', x === b ? 'true' : 'false'); }); renderAds(pid); }); t.appendChild(b); });
    curP = S.input.platforms[0];
  }
  var LABELS = { primary: 'Primary text', headline: 'Headline', headline2: 'Secondary headline', description: 'Description', script: 'Video script', long_headline: 'Long headline', brand: 'Brand name', header: 'Header', footer: 'Footer', post: 'Channel post', hook: 'Opening hook', short: 'Short promotional message', long: 'Long promotional message', usp: 'Unique selling proposition', cta: 'Call to action' };
  function renderAds(pid) {
    if (pid !== curP) return;
    var err = ERR[pid];
    var n = clear($('out-copy')), P = RULES.platforms[pid], set = S.ads[pid] || {};
    var head = el('div', 'stu-phead'); head.appendChild(el('p', 'stu-note', P.style));
    var vb = el('button', 'hz-btn', 'Write versions A\u2013E'); vb.type = 'button'; vb.addEventListener('click', async function () { if (!needModel()) return; vb.disabled = true; for (var k of ['A', 'B', 'C', 'D', 'E']) { try { await genPlatform(pid, k); } catch (e) {} } running(false); runValidation(); vb.disabled = false; });
    var rb = el('button', 'hz-btn', 'Regenerate main ad'); rb.type = 'button'; rb.addEventListener('click', async function () { if (!needModel()) return; rb.disabled = true; try { await genPlatform(pid, 'main'); } catch (e) {} running(false); runValidation(); rb.disabled = false; });
    head.appendChild(rb); head.appendChild(vb); n.appendChild(head);
    if (err) n.appendChild(el('p', 'stu-err', 'Could not write this ad: ' + err.message));
    var keys = Object.keys(set).filter(function (k) { return set[k]; });
    if (!keys.length) { if (!err) n.appendChild(el('p', 'stu-wait', 'Waiting…')); return; }
    keys.forEach(function (vk) {
      var ad = set[vk], card = el('article', 'stu-ad' + (S.favourites[pid] === vk ? ' fav' : ''));
      var top = el('div', 'stu-ad-top'); top.appendChild(el('h3', null, vk === 'main' ? 'Main version' : 'Version ' + vk + ': ' + C.VARIANTS[vk].name));
      var fl = el('label', 'stu-check'), fr = el('input'); fr.type = 'radio'; fr.name = 'fav-' + pid; fr.checked = S.favourites[pid] === vk; fr.addEventListener('change', function () { S.favourites[pid] = vk; renderAds(pid); }); fl.appendChild(fr); fl.appendChild(document.createTextNode(' Favourite')); top.appendChild(fl);
      var cp = el('button', 'hz-btn', 'Copy'); cp.type = 'button'; cp.addEventListener('click', function () { copy(adText(ad), cp); }); top.appendChild(cp);
      if (vk !== 'main') { var rg = el('button', 'hz-btn', 'Regenerate'); rg.type = 'button'; rg.addEventListener('click', async function () { if (!needModel()) return; rg.disabled = true; try { await genPlatform(pid, vk); } catch (e) {} running(false); runValidation(); }); top.appendChild(rg); }
      card.appendChild(top);
      Object.keys(P.fields).forEach(function (k) { fieldRow(card, ad, k, P.fields[k], true); });
      ['hook', 'headline2', 'short', 'long', 'usp', 'cta'].forEach(function (k) { if (ad.extra[k] != null && !P.fields[k]) fieldRow(card, ad, k, null, false); });
      if (ad.benefits.length) kv(card, 'Customer benefits', ad.benefits);
      if (ad.hashtags.length) kv(card, 'Hashtags', ad.hashtags.join(' '));
      var v = S.validation[pid + ':' + vk]; if (v) card.appendChild(badges(v));
      removedNote(card, ad.removed);
      if (ad.filled && ad.filled.length) card.appendChild(el('p', 'stu-note', 'Completed from your own details because the AI gave too few: ' + ad.filled.join(', ') + '.'));
      if (ad.shortened && ad.shortened.length) card.appendChild(el('p', 'stu-note', 'Shortened at a natural break to fit the platform limit: ' + ad.shortened.join(', ') + '.'));
      n.appendChild(card);
    });
  }
  function fieldRow(card, ad, k, spec, isField) {
    var wrap = el('div', 'stu-field'), lab = el('label'), id = 'ad-' + ad.platform + '-' + ad.variant + '-' + k;
    lab.htmlFor = id; lab.textContent = (spec && spec.label) || LABELS[k] || k; var cnt = el('span', 'stu-cc'); lab.appendChild(cnt);
    var ta = el('textarea'); ta.id = id; ta.rows = spec && spec.list ? Math.min(8, Math.max(3, String(ad.fields[k] || '').split('\n').length)) : (k === 'script' || k === 'long' || k === 'post' || (k === 'primary' && (ad.fields.primary || '').length > 140)) ? 4 : 2;
    if (spec && spec.list) ta.placeholder = 'One per line';
    ta.value = isField ? (ad.fields[k] || '') : (ad.extra[k] || '');
    function upd() {
      if (spec && spec.list) { var items = ta.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean), longest = items.reduce(function (m, x) { return Math.max(m, V.len(x)); }, 0), bad = items.length < spec.list.min || items.length > spec.list.max || longest > spec.max;
        cnt.textContent = items.length + ' of ' + spec.list.min + '\u2013' + spec.list.max + ' \u00b7 longest ' + longest + ' / ' + spec.max; cnt.className = 'stu-cc' + (bad ? ' bad' : ''); return; }
      var nlen = V.len(ta.value); cnt.textContent = spec ? nlen + ' / ' + spec.max + (nlen > spec.rec && nlen <= spec.max ? ' (over recommended ' + spec.rec + ')' : '') : nlen + ' characters'; cnt.className = 'stu-cc' + (spec && nlen > spec.max ? ' bad' : spec && nlen > spec.rec ? ' warn' : ''); }
    ta.addEventListener('input', function () { if (isField) ad.fields[k] = ta.value; else ad.extra[k] = ta.value; if (k === 'cta') ad.cta = ta.value; upd(); });
    ta.addEventListener('change', function () { setTimeout(runValidation, 0); });
    upd(); wrap.appendChild(lab); wrap.appendChild(ta); card.appendChild(wrap);
  }
  function adText(ad) { var P = RULES.platforms[ad.platform]; var out = []; Object.keys(P.fields).forEach(function (k) { if (ad.fields[k]) out.push(P.fields[k].label + ': ' + ad.fields[k]); }); if (ad.extra.cta) out.push('Call to action: ' + ad.extra.cta); if (ad.hashtags.length) out.push(ad.hashtags.join(' ')); return out.join('\n'); }
  function renderKeywords(note) {
    var n = clear($('out-keywords'));
    if (S.kwFrom) n.appendChild(el('p', 'stu-note', 'Phrases read from ' + S.kwFrom.host + ' (page title, description, ' + S.kwFrom.headings + ' headings and ' + S.kwFrom.words + ' words of text) and from your own details.'));
    if (note) n.appendChild(el('p', S.kwFrom ? 'stu-note' : 'stu-err', note));
    var t = el('table', 'stu-table stu-kw'), hr = el('tr'); ['Keyword', 'Where it came from', 'Search intent', 'Relevance (rule-based)', 'Groups', 'Recommended usage', 'Suggested placement'].forEach(function (h) { hr.appendChild(el('th', null, h)); }); t.appendChild(hr);
    S.keywords.forEach(function (k) { var tr = el('tr'); tr.appendChild(el('td', null, k.keyword)); tr.appendChild(el('td', null, k.from || '')); tr.appendChild(el('td', null, k.intent)); var rc = el('td'); var bar = el('span', 'stu-bar'); var i = el('i'); i.style.width = k.relevance + '%'; bar.appendChild(i); rc.appendChild(bar); rc.appendChild(document.createTextNode(' ' + k.relevance)); tr.appendChild(rc); tr.appendChild(el('td', null, k.groups.join(', '))); tr.appendChild(el('td', null, k.usage)); tr.appendChild(el('td', null, k.placement)); t.appendChild(tr); });
    var sc = el('div', 'stu-scroll'); sc.appendChild(t); n.appendChild(sc);
    kv(n, 'Negative keyword suggestions (rule-based)', S.negatives.map(function (x) { return x.keyword + ' \u2013 excludes ' + x.why; }));
    kv(n, 'Keyword clusters', C.clusters(S.keywords).slice(0, 6).map(function (c) { return c.theme + ': ' + c.keywords.slice(0, 6).join(', '); }));
  }
  function renderHashtags() { renderHashtagsInto(clear($('out-hashtags'))); }
  function renderHashtagsInto(n) {
    var h = S.hashtags;
    [['Relevant hashtags', h.relevant], ['Brand hashtags', h.brand], ['Product hashtags', h.product], ['Industry hashtags', h.industry], ['Location hashtags', h.location], ['Campaign hashtags', h.campaign]].forEach(function (r) {
      if (!r[1].length) return; var d = el('div', 'stu-kv'); d.appendChild(el('b', null, r[0])); var chips = el('div', 'stu-chips'); r[1].forEach(function (x) { chips.appendChild(el('span', null, x)); }); d.appendChild(chips); n.appendChild(d);
    });
    var tr = el('div', 'stu-kv'); tr.appendChild(el('b', null, 'Trending hashtags')); tr.appendChild(el('p', 'stu-note', h.trendingNote + ' Check each platform\u2019s search or trends page before using a hashtag because it is popular.')); n.appendChild(tr);
  }
  function renderAudience() {
    var a = S.audience, n = clear($('out-audience'));
    [['age', 'Age range'], ['markets', 'Geographic markets'], ['interests', 'Customer interests'], ['segments', 'Customer segments'], ['characteristics', 'Buyer characteristics'], ['problems', 'Customer problems'], ['motivations', 'Purchase motivations'], ['exclusions', 'Suggested exclusions']].forEach(function (r) {
      var x = a[r[0]]; if (!x || !x.items.length) return; var d = el('div', 'stu-kv'); d.appendChild(el('b', null, r[1])); d.appendChild(el('p', null, x.items.join(' \u00b7 '))); if (x.why) d.appendChild(el('p', 'stu-why', 'Why: ' + x.why)); n.appendChild(d);
    });
    removedNote(n, a.removed);
  }

  // ------------------------------------------------------------------ validation
  function badges(v) {
    var d = el('div', 'stu-badges');
    function b(ok, yes, no) { var s = el('span', ok ? 'ok' : 'no', ok ? yes : no); d.appendChild(s); }
    b(v.technical.ok, '\u2713 Technically validated', '\u2717 Technical fixes needed'); b(v.policy.ok, '\u2713 Policy risk reviewed: no issues found', '! Policy risk reviewed: issues found'); b(v.status.readyForHumanReview, '\u2713 Ready for human review', 'Not ready for review yet');
    return d;
  }
  function runValidation() {
    if (!S.input) return;
    var n = clear($('out-validate')); S.validation = {};
    var ratio = S.creatives.length ? S.creatives[S.creatives.length - 1].ratio : null;
    var ctx = { facts: C.factsText(S.input), business: S.input.business, product: S.input.product, description: S.input.description, website: S.input.website, promotion: S.input.promotion, ratio: ratio };
    $('val-note').textContent = 'Rules version ' + RULES.version + ' (updated ' + (RULES.updated || 'by administrator') + '). ' + RULES.note + ' Passing these checks is not approval: only each platform\u2019s own review can approve an ad.';
    Object.keys(S.ads).forEach(function (pid) {
      Object.keys(S.ads[pid]).forEach(function (vk) {
        var ad = S.ads[pid][vk]; if (!ad) return;
        var v = V.validate(ad, ctx, RULES); S.validation[pid + ':' + vk] = v;
        var card = el('div', 'stu-val'); card.appendChild(el('h3', null, RULES.platforms[pid].name + ' \u2013 ' + (vk === 'main' ? 'main version' : 'version ' + vk)));
        card.appendChild(badges(v));
        var u = el('ul', 'stu-checks'); v.technical.checks.concat(v.policy.checks).forEach(function (c) { u.appendChild(el('li', c.level, c.msg)); }); card.appendChild(u); n.appendChild(card);
      });
    });
    if (S.page) { var issues = C.consistency(Object.keys(S.ads).map(function (p) { return S.ads[p][S.favourites[p]] || S.ads[p].main; }).filter(Boolean), S.page, S.input); var c = el('div', 'stu-val'); c.appendChild(el('h3', null, 'Landing page consistency')); var u2 = el('ul', 'stu-checks'); if (!issues.length) u2.appendChild(el('li', 'pass', 'No differences found between the ads and your landing page.')); issues.forEach(function (i) { u2.appendChild(el('li', 'warn', (i.platform === 'all' ? '' : RULES.platforms[i.platform].name + ': ') + i.msg)); }); c.appendChild(u2); n.appendChild(c); }
    if (!n.firstChild) n.appendChild(el('p', 'stu-wait', 'Generate ads to validate them.'));
    if (curP) renderAds(curP);
  }
  $('val-run').addEventListener('click', runValidation);

  // ------------------------------------------------------------------ creative editor
  var CR = { ratio: '1:1', bg: 't-business', bgImg: null, prod: null, prodCut: null, px: 0.5, py: 0.45, scale: 0.6, texts: [], drag: null, aiImg: null };
  var SIZES = { '1:1': [1080, 1080], '4:5': [1080, 1350], '9:16': [1080, 1920], '16:9': [1920, 1080] };
  var TEXT_KINDS = [['brand', 'Brand name'], ['product', 'Product name'], ['price', 'Price'], ['discount', 'Discount'], ['message', 'Promotional message'], ['sub', 'Supporting line'], ['cta', 'Button'], ['website', 'Website'], ['contact', 'Contact']];
  function initTexts() {
    var b = S.input || C.readInput(gather(), CFG.settings.limits).data;
    var vals = { brand: b.business, product: b.product, price: b.price, discount: b.promotion, message: (S.ads.facebook && S.ads.facebook.main && S.ads.facebook.main.fields.headline) || (S.strategy && S.strategy.usp) || '', sub: '', cta: '', website: (b.website || '').replace(/^https?:\/\//, '').replace(/\/$/, ''), contact: '' };
    var pos = { brand: [0.5, 0.08, 44], product: [0.5, 0.75, 72], price: [0.5, 0.84, 64], discount: [0.82, 0.18, 46], message: [0.5, 0.18, 48], sub: [0.5, 0.27, 40], cta: [0.5, 0.9, 40], website: [0.5, 0.93, 34], contact: [0.5, 0.97, 30] };
    var old = {}; CR.texts.forEach(function (t) { old[t.kind] = t; });
    CR.texts = TEXT_KINDS.map(function (k) { var o = old[k[0]]; return o ? o : { kind: k[0], label: k[1], text: vals[k[0]] || '', on: !!vals[k[0]], x: pos[k[0]][0], y: pos[k[0]][1], size: pos[k[0]][2], color: k[0] === 'discount' || k[0] === 'cta' ? '#111111' : '#ffffff', bg: k[0] === 'discount' || k[0] === 'cta' }; });
    var box = clear($('cr-texts'));
    CR.texts.forEach(function (t) {
      var row = el('div', 'stu-trow'); var cb = el('input'); cb.type = 'checkbox'; cb.checked = t.on; cb.id = 'crt-on-' + t.kind; cb.setAttribute('aria-label', 'Show ' + t.label);
      var inp = el('input'); inp.value = t.text; inp.maxLength = 120; inp.placeholder = t.label; inp.id = 'crt-' + t.kind; inp.setAttribute('aria-label', t.label);
      var sz = el('input'); sz.type = 'range'; sz.min = 16; sz.max = 160; sz.value = t.size; sz.setAttribute('aria-label', t.label + ' size');
      var col = el('input'); col.type = 'color'; col.value = t.color; col.setAttribute('aria-label', t.label + ' colour');
      cb.addEventListener('change', function () { t.on = cb.checked; draw(); }); inp.addEventListener('input', function () { t.text = inp.value; if (inp.value && !t.on) { t.on = true; cb.checked = true; } draw(); }); sz.addEventListener('input', function () { t.size = +sz.value; draw(); }); col.addEventListener('input', function () { t.color = col.value; draw(); });
      row.appendChild(cb); row.appendChild(inp); row.appendChild(sz); row.appendChild(col); box.appendChild(row);
    });
  }
  var TEMPLATES = {
    't-business': ['#062b29', '#0b7f7c', '#c9a24a'], 't-ecommerce': ['#1d1b4b', '#5b3fd6', '#ffcf33'], 't-service': ['#0e2a47', '#1f6fb2', '#7fd1ff'], 't-realestate': ['#1f2a24', '#3e5c4b', '#d8c08a'],
    't-christmas': ['#5a0d12', '#b3141c', '#f4d06f'], 't-blackfriday': ['#050505', '#1c1c1c', '#ffd400'], 't-valentine': ['#5e0b2b', '#d6336c', '#ffc2d4']
  };
  function drawTemplate(ctx, W, H, key) {
    var c = TEMPLATES[key]; var g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, c[0]); g.addColorStop(1, c[1]); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.globalAlpha = 0.16; ctx.fillStyle = c[2];
    if (key === 't-christmas') { for (var i = 0; i < 60; i++) { var x = (i * 197) % W, y = (i * 131) % H, r = 3 + (i % 5) * 2; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); } }
    else if (key === 't-valentine') { for (var j = 0; j < 14; j++) heart(ctx, (j * 263) % W, (j * 389) % H, 30 + (j % 4) * 18); }
    else if (key === 't-blackfriday') { ctx.globalAlpha = 0.9; ctx.fillRect(0, H * 0.12, W, H * 0.012); ctx.fillRect(0, H * 0.88, W, H * 0.012); }
    else if (key === 't-realestate') { ctx.globalAlpha = 0.12; ctx.beginPath(); ctx.moveTo(W * 0.1, H * 0.7); ctx.lineTo(W * 0.5, H * 0.35); ctx.lineTo(W * 0.9, H * 0.7); ctx.closePath(); ctx.fill(); }
    else { ctx.beginPath(); ctx.arc(W * 0.85, H * 0.15, Math.min(W, H) * 0.35, 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(W * 0.1, H * 0.9, Math.min(W, H) * 0.25, 0, 7); ctx.fill(); }
    ctx.restore();
  }
  function heart(ctx, x, y, s) { ctx.beginPath(); ctx.moveTo(x, y + s / 4); ctx.bezierCurveTo(x, y, x - s / 2, y, x - s / 2, y + s / 4); ctx.bezierCurveTo(x - s / 2, y + s / 2, x, y + s * 0.7, x, y + s); ctx.bezierCurveTo(x, y + s * 0.7, x + s / 2, y + s / 2, x + s / 2, y + s / 4); ctx.bezierCurveTo(x + s / 2, y, x, y, x, y + s / 4); ctx.fill(); }
  function cover(ctx, img, W, H) { var r = Math.max(W / img.width, H / img.height), w = img.width * r, h = img.height * r; ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h); }
  var boxes = [];
  /** Draw a creative state (the editor's, or an AI design) onto a canvas. Returns the hit boxes for dragging. */
  function drawScene(cv, st, f) {
    f = f || 1; var sz = SIZES[st.ratio], cw = Math.round(sz[0] * f), ch = Math.round(sz[1] * f); if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    var ctx = cv.getContext('2d'), W = cv.width, H = cv.height, k = Math.min(W, H) / 1080, out = [];
    if (st.bg === 'photo' && st.bgImg) cover(ctx, st.bgImg, W, H); else if (st.bg === 'ai' && st.aiImg) cover(ctx, st.aiImg, W, H); else drawTemplate(ctx, W, H, TEMPLATES[st.bg] ? st.bg : 't-business');
    var p = st.prodCut || st.prod;
    if (p) { var maxW = W * st.scale, maxH = H * st.scale, r = Math.min(maxW / p.width, maxH / p.height), w = p.width * r, h = p.height * r, x = st.px * W - w / 2, y = st.py * H - h / 2; ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 40 * f; ctx.shadowOffsetY = 16 * f; ctx.drawImage(p, x, y, w, h); ctx.restore(); out.push({ kind: 'product', x: x, y: y, w: w, h: h }); }
    var accent = (TEMPLATES[st.bg] || TEMPLATES['t-business'])[2];
    st.texts.forEach(function (t) {
      if (!t.on || !t.text.trim()) return;
      var fs = Math.round(t.size * k); ctx.font = (t.kind === 'product' || t.kind === 'price' || t.kind === 'discount' || t.kind === 'message' || t.kind === 'cta' ? '800 ' : '600 ') + fs + 'px "Plus Jakarta Sans", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      var lines = wrap(ctx, t.text, W * (t.w || 0.86)), lh = fs * 1.15, x = t.x * W, y0 = t.y * H - (lines.length - 1) * lh / 2;
      var bw = Math.max.apply(null, lines.map(function (l) { return ctx.measureText(l).width; })) + fs * (t.kind === 'cta' ? 1.6 : 1), bh = lines.length * lh + fs * (t.kind === 'cta' ? 0.9 : 0.4);
      if (t.bg) { ctx.fillStyle = t.kind === 'cta' ? (t.bgColor || accent) : '#ffd400'; roundRect(ctx, x - bw / 2, y0 - lh / 2 - fs * (t.kind === 'cta' ? 0.45 : 0.2), bw, bh, t.kind === 'cta' ? bh / 2 : fs * 0.3); ctx.fill(); }
      else { ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = fs * 0.25; }
      ctx.fillStyle = t.color; lines.forEach(function (l, i) { ctx.fillText(l, x, y0 + i * lh); }); ctx.shadowBlur = 0;
      out.push({ kind: t.kind, x: x - bw / 2, y: y0 - lh / 2, w: bw, h: bh, t: t });
    });
    return out;
  }
  function draw() {
    var cv = $('cr-canvas'); boxes = drawScene(cv, CR); var W = cv.width, H = cv.height;
    var fits = Object.keys(RULES.platforms).filter(function (k) { return RULES.platforms[k].ratios.indexOf(CR.ratio) >= 0; }).map(function (k) { return RULES.platforms[k].name; });
    $('cr-fit').textContent = CR.ratio + ' (' + W + ' \u00d7 ' + H + ') fits: ' + fits.join(', ') + '.';
  }
  function wrap(ctx, text, max) { var words = text.split(/\s+/), lines = [], cur = ''; words.forEach(function (w) { var t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > max && cur) { lines.push(cur); cur = w; } else cur = t; }); if (cur) lines.push(cur); return lines.slice(0, 4); }
  function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function canvasPoint(e) { var cv = $('cr-canvas'), r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * cv.width, y: (e.clientY - r.top) / r.height * cv.height }; }
  $('cr-canvas').addEventListener('pointerdown', function (e) { var p = canvasPoint(e); for (var i = boxes.length - 1; i >= 0; i--) { var b = boxes[i]; if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) { CR.drag = { box: b, sx: p.x, sy: p.y }; this.setPointerCapture(e.pointerId); return; } } });
  $('cr-canvas').addEventListener('pointermove', function (e) { if (!CR.drag) return; var p = canvasPoint(e), cv = this, dx = (p.x - CR.drag.sx) / cv.width, dy = (p.y - CR.drag.sy) / cv.height; CR.drag.sx = p.x; CR.drag.sy = p.y; if (CR.drag.box.kind === 'product') { CR.px = Math.min(1, Math.max(0, CR.px + dx)); CR.py = Math.min(1, Math.max(0, CR.py + dy)); } else { var t = CR.drag.box.t; t.x = Math.min(1, Math.max(0, t.x + dx)); t.y = Math.min(1, Math.max(0, t.y + dy)); } draw(); });
  $('cr-canvas').addEventListener('pointerup', function () { CR.drag = null; });
  $('cr-ratio').addEventListener('change', function () { CR.ratio = this.value; draw(); renderDesigns(); });
  $('cr-scale').addEventListener('input', function () { CR.scale = this.value / 100; draw(); });
  $('cr-bg').addEventListener('change', function () { CR.bg = this.value; $('cr-bg-photo-row').hidden = CR.bg !== 'photo'; draw(); });
  async function readImg(file) {
    var sig = new Uint8Array(await file.slice(0, 12).arrayBuffer()), ok = (sig[0] === 0xFF && sig[1] === 0xD8) || (sig[0] === 0x89 && sig[1] === 0x50 && sig[2] === 0x4E && sig[3] === 0x47) || (sig[0] === 0x52 && sig[1] === 0x49 && sig[8] === 0x57 && sig[9] === 0x45);
    if (!ok) throw new Error('Only JPG, PNG or WEBP images are supported.');
    if (file.size > 20 * 1024 * 1024) throw new Error('Images must be 20 MB or smaller.');
    var bmp = await createImageBitmap(file);
    if (bmp.width < 32 || bmp.height < 32 || bmp.width > 6000 || bmp.height > 6000) { bmp.close(); throw new Error('Images must be between 32 and 6,000 pixels on each side.'); }
    return bmp;
  }
  $('cr-bg-photo').addEventListener('change', async function () { try { CR.bgImg = await readImg(this.files[0]); draw(); } catch (e) { $('cr-fit').textContent = e.message; this.value = ''; } });
  $('cr-product').addEventListener('change', async function () { try { CR.prod = await readImg(this.files[0]); CR.prodCut = null; $('cr-cut-status').textContent = ''; if ($('cr-cutout').checked) cutout(); draw(); renderDesigns(); } catch (e) { $('cr-cut-status').textContent = e.message; this.value = ''; } });
  $('cr-cutout').addEventListener('change', function () { if (this.checked && CR.prod) cutout(); else { CR.prodCut = null; draw(); } });
  var bgw = null;
  function cutout() {
    var st = $('cr-cut-status'); st.textContent = 'Removing the background on your device (the first time downloads a 91 MB model)…';
    var src = CR.prod, max = 2048, r = Math.min(1, max / Math.max(src.width, src.height)), w = Math.round(src.width * r), h = Math.round(src.height * r);
    var c = new OffscreenCanvas(w, h), x = c.getContext('2d'); x.drawImage(src, 0, 0, w, h);
    if (!bgw) bgw = E.makeWorker('/assets/js/bgremove-worker.js?v=2', false);
    var forImg = src;
    bgw.onmessage = function (e) {
      var m = e.data; if (CR.prod !== forImg) return;
      if (m.type === 'status') { st.textContent = m.text; return; }
      if (m.type === 'error') { st.textContent = m.text || 'Background removal failed.'; return; }
      if (m.type === 'done') {
        var data = x.getImageData(0, 0, w, h), a = new Uint8ClampedArray(m.alpha);
        if (m.width !== w || m.height !== h) { st.textContent = 'Background removal returned an unexpected size.'; return; }
        for (var i = 0; i < w * h; i++) data.data[i * 4 + 3] = a[i];
        x.putImageData(data, 0, 0);
        createImageBitmap(c).then(function (b) { CR.prodCut = b; st.textContent = 'Background removed in ' + Math.round(m.ms / 100) / 10 + ' s on your device.'; draw(); renderDesigns(); });
      }
    };
    createImageBitmap(c).then(function (bmp) { bgw.postMessage({ type: 'segment', bitmap: bmp }, [bmp]); });
  }
  // AI background (SD-Turbo with WebGPU). Only offered when the administrator enabled it and a real GPU is present.
  var sdw = null;
  function aiRowState() {
    var st = $('cr-ai-status'), go = $('cr-ai-go');
    if (!CFG.settings.image_generation) { go.disabled = true; st.textContent = 'AI image generation is switched off on SocialTush until it has been verified on graphics-card devices. Use a design template or your own photo.'; return; }
    if (!DEV || !DEV.gpu || !DEV.gpu.f16) { go.disabled = true; st.textContent = 'AI backgrounds need a device with a supported graphics card (WebGPU with 16-bit support). This device does not have one, so no image can be generated here.'; return; }
    go.disabled = false; st.textContent = 'Uses SD-Turbo (about 2.5 GB, downloaded once). The AI does not draw text or logos; add those with the text editor.';
    if (!$('cr-ai-prompt').value && S.input) $('cr-ai-prompt').value = 'professional advertising background for ' + S.input.product + ', soft studio lighting, empty space in the centre, no text';
  }
  if ($('cr-ai-go')) $('cr-ai-go').addEventListener('click', function () {
    var st = $('cr-ai-status'), b = this; b.disabled = true; st.textContent = 'Starting the image model…'; var t0 = performance.now();
    if (!sdw) sdw = E.makeWorker('/assets/js/adstudio/sdturbo-worker.js?v=2', false);
    sdw.onmessage = function (e) { var m = e.data; if (m.type === 'progress') st.textContent = m.text; else if (m.type === 'error') { st.textContent = 'Image generation failed: ' + m.message; b.disabled = false; E.track('image', false, performance.now() - t0, m.message); } else if (m.type === 'done') { createImageBitmap(new ImageData(new Uint8ClampedArray(m.rgba), m.width, m.height)).then(function (bmp) { CR.aiImg = bmp; draw(); st.textContent = 'Generated in ' + Math.round((performance.now() - t0) / 1000) + ' s by SD-Turbo on your graphics card.'; b.disabled = false; E.track('image', true, performance.now() - t0); }); } };
    import('/assets/vendor/transformers-3.7.2/transformers.min.js').then(function (T) { return T.AutoTokenizer.from_pretrained('Xenova/clip-vit-base-patch16'); }).then(function (tok) {
      tok.pad_token_id = 0;
      var enc = tok(C.sanitize($('cr-ai-prompt').value, 300) || 'clean advertising background', { padding: 'max_length', max_length: 77, truncation: true, return_tensor: false });
      var ids = Array.from(enc.input_ids); while (ids.length < 77) ids.push(0);
      sdw.postMessage({ type: 'generate', ids: ids.slice(0, 77), seed: Math.floor(Math.random() * 1e9) });
    }).catch(function (e) { st.textContent = 'Could not prepare the prompt: ' + e.message; b.disabled = false; });
  });
  // ---------------------------------------------------------------- AI-designed ad images
  // The small AI picks the style, layout and wording; drawScene draws the image on this device in about a second.
  // Brand name, price, promotion and website come from the user's own details, never from the AI.
  var LAYOUT = {
    center: { brand: [0.5, 0.09, 40], message: [0.5, 0.36, 92], sub: [0.5, 0.52, 46], price: [0.5, 0.64, 62], cta: [0.5, 0.77, 44], website: [0.5, 0.93, 32], discount: [0.8, 0.2, 42] },
    left: { brand: [0.3, 0.09, 38, 0.5], message: [0.3, 0.34, 80, 0.52], sub: [0.3, 0.52, 40, 0.5], price: [0.3, 0.64, 58, 0.5], cta: [0.3, 0.76, 40, 0.5], website: [0.3, 0.92, 30, 0.5], discount: [0.78, 0.2, 40] },
    bottom: { brand: [0.5, 0.08, 40], message: [0.5, 0.58, 84], sub: [0.5, 0.7, 42], price: [0.5, 0.79, 56], cta: [0.5, 0.875, 40], website: [0.5, 0.955, 28], discount: [0.8, 0.2, 42] }
  };
  function designState(d) {
    var b = S.input || C.readInput(gather(), CFG.settings.limits).data, hasProd = !!(CR.prodCut || CR.prod);
    var layout = hasProd && d.layout === 'center' ? 'bottom' : d.layout, L = LAYOUT[layout] || LAYOUT.center;
    var vals = { brand: b.business, message: d.headline, sub: d.sub, price: b.price, cta: d.cta, website: (b.website || '').replace(/^https?:\/\//, '').replace(/\/$/, ''), discount: /^(ecommerce|blackfriday)$/.test(d.style) ? b.promotion : '' };
    var texts = TEXT_KINDS.map(function (kk) {
      var kind = kk[0], P = L[kind] || [0.5, 0.5, 40], v = vals[kind] || '';
      return { kind: kind, label: kk[1], text: v, on: !!v, x: P[0], y: P[1], size: P[2], w: P[3] || 0.86, color: kind === 'discount' || kind === 'cta' ? '#111111' : '#ffffff', bg: kind === 'discount' || kind === 'cta' };
    });
    return { ratio: CR.ratio, bg: 't-' + d.style, bgImg: null, aiImg: null, prod: CR.prod, prodCut: CR.prodCut, px: layout === 'left' ? 0.76 : 0.5, py: layout === 'left' ? 0.5 : 0.3, scale: layout === 'left' ? 0.42 : 0.4, texts: texts };
  }
  var DESIGNS = null;
  function renderDesigns() {
    var box = clear($('cr-designs')), note = clear($('cr-designs-note')); if (!DESIGNS) return;
    var gen = (renderDesigns.gen = (renderDesigns.gen || 0) + 1);
    DESIGNS.designs.forEach(function (d, i) {
      var f = el('figure', 'stu-design'), cv = document.createElement('canvas'); cv.setAttribute('aria-label', 'Design ' + (i + 1) + ': ' + d.headline);
      var sz0 = SIZES[CR.ratio]; cv.width = Math.round(sz0[0] * 0.4); cv.height = Math.round(sz0[1] * 0.4); f.appendChild(cv);
      // previews are drawn at 40% size, one per frame, so the page never pauses; downloads are drawn at full size
      setTimeout(function () { requestAnimationFrame(function () { if (gen === renderDesigns.gen) drawScene(cv, designState(d), 0.4); }); }, i * 60);
      var cap = el('figcaption'); cap.appendChild(el('b', null, 'Design ' + (i + 1))); cap.appendChild(el('span', 'stu-tag' + (d.source === 'ai' ? ' ai' : ''), d.source === 'ai' ? 'AI-designed' : 'Built from your details')); f.appendChild(cap);
      var row = el('div', 'stu-row'), use = el('button', 'hz-btn', 'Edit this design'), dl = el('button', 'hz-btn', 'Download PNG'); use.type = dl.type = 'button';
      use.addEventListener('click', function () { var ns = designState(d); CR.bg = ns.bg; CR.bgImg = null; CR.px = ns.px; CR.py = ns.py; CR.scale = ns.scale; CR.texts = ns.texts; $('cr-bg').value = ns.bg; $('cr-bg-photo-row').hidden = true; $('cr-scale').value = Math.round(ns.scale * 100); initTexts(); draw(); $('cr-canvas').scrollIntoView({ behavior: 'smooth', block: 'center' }); });
      dl.addEventListener('click', function () { var full = document.createElement('canvas'); drawScene(full, designState(d), 1); full.toBlob(function (bl) { if (bl) download('ad-design-' + (i + 1) + '-' + slug((S.input || {}).business || 'socialtush') + '-' + CR.ratio.replace(':', 'x') + '.png', bl, 'image/png'); }, 'image/png'); });
      row.appendChild(use); row.appendChild(dl); f.appendChild(row); box.appendChild(f);
    });
    if (DESIGNS.removed && DESIGNS.removed.length) removedNote(note, DESIGNS.removed);
  }
  $('cr-design').addEventListener('click', async function () {
    var st = $('cr-design-status'), btn = this;
    if (!S.input) { st.textContent = 'Generate a campaign first (steps 1 to 5); the designs use its details.'; return; }
    if (!needModel()) return;
    btn.disabled = true; st.textContent = 'The AI is designing your ad images\u2026'; var t0 = performance.now();
    try {
      DESIGNS = C.readDesigns(await ask('image', C.designPrompt(S.input), { maxTokens: 260, temperature: 0.4, live: false, repeatPenalty: 1.1 }), S.input);
      renderDesigns();
      var nAi = DESIGNS.designs.filter(function (d) { return d.source === 'ai'; }).length;
      st.textContent = nAi ? 'Designed in ' + Math.round((performance.now() - t0) / 1000) + ' s on your device. Pick one to edit, or download it.' + (nAi < DESIGNS.designs.length ? ' ' + (DESIGNS.designs.length - nAi === 1 ? '1 design was' : (DESIGNS.designs.length - nAi) + ' designs were') + ' built from your details because the AI gave fewer usable ones.' : '') : 'The AI\u2019s answer did not follow the format, so these designs were built from your details. Try again for AI designs.';
    } catch (e) { st.textContent = 'Could not design images: ' + e.message; }
    running(false); btn.disabled = false;
  });
  function canvasBlob(type) { return new Promise(function (res) { $('cr-canvas').toBlob(res, type, 0.92); }); }
  $('cr-png').addEventListener('click', async function () { download(slug(S.input && S.input.business) + '-' + CR.ratio.replace(':', 'x') + '.png', await canvasBlob('image/png')); });
  $('cr-jpg').addEventListener('click', async function () { download(slug(S.input && S.input.business) + '-' + CR.ratio.replace(':', 'x') + '.jpg', await canvasBlob('image/jpeg')); });
  $('cr-add').addEventListener('click', async function () {
    var blob = await canvasBlob('image/png'); var src = CR.bg === 'photo' ? 'your own background photo' : CR.bg === 'ai' ? 'AI-generated background (SD-Turbo)' : 'design template "' + $('cr-bg').selectedOptions[0].textContent.replace('Design template: ', '') + '"';
    S.creatives.push({ ratio: CR.ratio, blob: blob, url: URL.createObjectURL(blob), source: src + (CR.prod ? ' + your product photo' + (CR.prodCut ? ' (background removed)' : '') : '') + '; text added by the editor' });
    var list = clear($('cr-list')); S.creatives.forEach(function (c, i) { var f = el('figure'); var im = el('img'); im.src = c.url; im.alt = 'Creative ' + (i + 1); f.appendChild(im); f.appendChild(el('figcaption', null, c.ratio)); list.appendChild(f); });
    runValidation();
  });

  // ------------------------------------------------------------------ exports
  function campaign() { return Object.assign({}, S, { keywords: S.keywords, input: S.input }); }
  function haveCampaign() { if (!S.input || !Object.keys(S.ads).some(function (p) { return S.ads[p] && S.ads[p].main; })) { $('ex-note').textContent = 'Generate a campaign first.'; return false; } $('ex-note').textContent = ''; return true; }
  $('ex-txt').addEventListener('click', function () { if (haveCampaign()) download('socialtush-campaign-' + slug(S.input.business) + '.txt', C.campaignText(campaign()), 'text/plain;charset=utf-8'); });
  $('ex-csv').addEventListener('click', function () { if (haveCampaign() && S.keywords) download('keywords-' + slug(S.input.business) + '.csv', '\ufeff' + C.keywordsCsv(S.keywords, S.negatives), 'text/csv;charset=utf-8'); });
  $('dl-kw-csv').addEventListener('click', function () { $('ex-csv').click(); });
  $('ex-json').addEventListener('click', function () { if (!haveCampaign()) return; var c = campaign(); var data = JSON.parse(JSON.stringify(c, function (k, v) { return k === 'blob' || k === 'url' ? undefined : v; })); download('socialtush-campaign-' + slug(S.input.business) + '.json', JSON.stringify(data, null, 2), 'application/json'); });
  function loadScript(src) { return new Promise(function (res, rej) { if (document.querySelector('script[src="' + src + '"]')) return res(); var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = function () { rej(new Error('Could not load ' + src)); }; document.head.appendChild(s); }); }
  $('ex-pdf').addEventListener('click', async function () {
    if (!haveCampaign()) return; var t0 = performance.now();
    try {
      await loadScript('/assets/vendor/jspdf-2.5.2/jspdf.umd.min.js');
      var doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4' }), W = 595, M = 48, y = M;
      var txt = C.campaignText(campaign());
      var nonLatin = /[^\u0000-\u024F\u2000-\u206F\u20AC\u2122\u2605\u2013\u2014\u2018-\u201D]/.test(txt);
      doc.setFillColor(6, 43, 41); doc.rect(0, 0, W, 70, 'F'); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.text('SocialTush AI Ad Studio \u2013 Campaign report', M, 44); y = 100; doc.setTextColor(20, 30, 30);
      txt.split('\n').slice(1).forEach(function (line) {
        var heading = /^\d+\.\s[A-Z]/.test(line) || /^--- /.test(line), sub = /^\[/.test(line);
        doc.setFont('helvetica', heading ? 'bold' : sub ? 'bold' : 'normal'); doc.setFontSize(heading ? 13 : 10);
        var clean = nonLatin ? line.replace(/[^\u0000-\u024F]/g, '?') : line.replace(/\u2605/g, '*');
        var parts = doc.splitTextToSize(clean || ' ', W - 2 * M);
        if (heading) y += 8;
        parts.forEach(function (p) { if (y > 800) { doc.addPage(); y = M; } doc.text(p, M, y); y += heading ? 17 : 13; });
      });
      for (var i = 0; i < S.creatives.length; i++) { var c = S.creatives[i]; var data = await blobToDataUrl(c.blob); var sz = SIZES[c.ratio], r = Math.min((W - 2 * M) / sz[0], 600 / sz[1]); doc.addPage(); doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text('Creative ' + (i + 1) + ' (' + c.ratio + ')', M, M); doc.addImage(data, 'PNG', M, M + 14, sz[0] * r, sz[1] * r); doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(doc.splitTextToSize(c.source, W - 2 * M), M, M + 30 + sz[1] * r); }
      doc.save('socialtush-campaign-' + slug(S.input.business) + '.pdf');
      $('ex-note').textContent = nonLatin ? 'Your campaign contains characters the PDF fonts cannot show (shown as "?"). Use the Word or text download for the full text.' : '';
      E.track('export', true, performance.now() - t0);
    } catch (e) { $('ex-note').textContent = 'PDF export failed: ' + e.message; E.track('export', false, performance.now() - t0, e.message); }
  });
  function blobToDataUrl(b) { return new Promise(function (res) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.readAsDataURL(b); }); }
  $('ex-docx').addEventListener('click', async function () {
    if (!haveCampaign()) return; var t0 = performance.now();
    try {
      await loadScript('/assets/vendor/docx-9.0.3/docx.umd.js');
      var D = window.docx, kids = [];
      C.campaignText(campaign()).split('\n').forEach(function (line, i) {
        if (i === 0) kids.push(new D.Paragraph({ text: line, heading: D.HeadingLevel.TITLE }));
        else if (/^\d+\.\s[A-Z]/.test(line)) kids.push(new D.Paragraph({ text: line, heading: D.HeadingLevel.HEADING_1 }));
        else if (/^--- /.test(line)) kids.push(new D.Paragraph({ text: line.replace(/-/g, '').trim(), heading: D.HeadingLevel.HEADING_2 }));
        else if (/^\[/.test(line)) kids.push(new D.Paragraph({ children: [new D.TextRun({ text: line, bold: true })] }));
        else kids.push(new D.Paragraph({ children: [new D.TextRun(line)] }));
      });
      for (var j = 0; j < S.creatives.length; j++) { var c = S.creatives[j], sz = SIZES[c.ratio], r = Math.min(500 / sz[0], 600 / sz[1]); kids.push(new D.Paragraph({ text: 'Creative ' + (j + 1) + ' (' + c.ratio + ')', heading: D.HeadingLevel.HEADING_2 })); kids.push(new D.Paragraph({ children: [new D.ImageRun({ type: 'png', data: await c.blob.arrayBuffer(), transformation: { width: Math.round(sz[0] * r), height: Math.round(sz[1] * r) } })] })); }
      var blob = await D.Packer.toBlob(new D.Document({ creator: 'SocialTush AI Ad Studio', title: 'Campaign report', sections: [{ children: kids }] }));
      download('socialtush-campaign-' + slug(S.input.business) + '.docx', blob); E.track('export', true, performance.now() - t0);
    } catch (e) { $('ex-note').textContent = 'Word export failed: ' + e.message; E.track('export', false, performance.now() - t0, e.message); }
  });

  // ------------------------------------------------------------------ improve my ad
  $('im-go').addEventListener('click', async function () {
    var text = $('im-text').value.trim(), err = $('im-err'); err.textContent = '';
    if (text.length < 15) { err.textContent = 'Paste an advertisement of at least a sentence.'; return; }
    var facts = $('im-facts').value.trim();
    var b = S.input ? Object.assign({}, S.input) : C.readInput({ business: 'the business', product: 'the product', description: facts || text, objective: 'sales', platforms: ['facebook'] }).data;
    if (facts && S.input) b.instructions = C.sanitize(facts, 600);
    if (!S.input) b.description = C.sanitize((facts ? facts + ' ' : '') + 'Facts stated in the original ad: ' + text, 3000);
    var an = C.analyzeAd(text, b), pid = $('im-platform').value;
    $('im-out').hidden = false; $('im-orig').textContent = text;
    var a = clear($('im-analysis')); var st = an.stats; a.appendChild(el('p', 'stu-note', st.characters + ' characters \u00b7 ' + st.words + ' words \u00b7 ' + st.sentences + ' sentences \u00b7 average ' + st.avgSentence + ' words per sentence \u00b7 readability ' + st.readability + '/100 \u00b7 first line ' + st.firstLine + ' characters'));
    var u = el('ul', 'stu-checks'); an.issues.forEach(function (i) { u.appendChild(el('li', i.level, i.msg)); }); a.appendChild(u);
    if (!needModel()) { clear($('im-new')).appendChild(el('p', 'stu-wait', 'Load the AI model to get the rewrite.')); return; }
    var btn = this; btn.disabled = true; clear($('im-new')).appendChild(el('p', 'stu-wait', 'Rewriting for ' + RULES.platforms[pid].name + '…'));
    try {
      var r = C.readImprove(await ask('improve', C.improvePrompt(b, text, pid, RULES, an), { maxTokens: 600, live: false }), b);
      var n = clear($('im-new')); kv(n, 'Opening hook', r.hook); kv(n, 'Headline', r.headline); kv(n, 'Improved advertisement', r.text); kv(n, 'Call to action', r.cta); kv(n, 'Stronger selling proposition', r.usp); kv(n, 'Better keywords', r.keywords.join(', ')); removedNote(n, r.removed);
      $('im-copy').onclick = function () { copy([r.hook, r.text, r.cta].filter(Boolean).join('\n\n'), $('im-copy')); };
      var why = clear($('im-why')); var ul = el('ul'); (r.changes.length ? r.changes : ['The model did not list its changes. Compare the two versions above.']).forEach(function (c) { ul.appendChild(el('li', null, c)); }); why.appendChild(ul); why.appendChild(el('p', 'stu-note', 'Explanations are written by the AI. No performance results are claimed or predicted.'));
    } catch (e) { clear($('im-new')).appendChild(el('p', 'stu-err', 'Could not rewrite: ' + e.message)); }
    btn.disabled = false;
  });

  // ------------------------------------------------------------------ keyword research
  var KR = null;
  // Keyword research uses the same website-based method as the campaign keywords: no AI model, so it is instant and
  // cannot run the device out of memory. Ad headlines are an optional extra that needs the AI.
  $('kr-go').addEventListener('click', async function () {
    var err = $('kr-err'); err.textContent = '';
    var prod = $('kr-product').value.trim(), kw = $('kr-keyword').value.trim(), url = $('kr-website').value.trim(), ind = $('kr-industry').value.trim();
    if (prod.length < 2 || kw.length < 2) { err.textContent = 'Enter the product or service and a main keyword.'; return; }
    if (url && (V.urlProblems(url).length || !/\.[a-z]{2,}/i.test(url))) { err.textContent = 'That website address does not look valid (for example: https://yourshop.com).'; return; }
    var btn = this; btn.disabled = true; var out = clear($('kr-out')); out.hidden = false;
    var page = null, note = null;
    if (url) {
      if (S.page && hostOf(S.page.url) === hostOf(url)) page = S.page;
      else { out.appendChild(el('p', 'stu-wait', 'Reading ' + hostOf(url) + '\u2026')); try { page = await E.api('analyze', { url: url }); S.page = page; page.useFacts = true; } catch (e) { note = 'Could not read ' + url + ': ' + e.message + ' These keywords come from what you typed only.'; } }
    }
    // brand name: the campaign's business, else the website's own name; never the product (that would filter out its words)
    var brand = S.input && (!url || !page || hostOf(S.input.website || '') === hostOf(page.url)) ? S.input.business : page ? (page.siteName || String(page.title || '').split(/\s[|\u2013\u2014-]\s/)[0]).trim().slice(0, 100) : '';
    var b = C.readInput({ business: brand, product: prod, description: (S.input && brand === S.input.business ? S.input.description : '') + (ind ? ' Industry: ' + ind + '.' : ''), country: $('kr-country').value, language: $('kr-language').value, objective: 'sales', platforms: ['facebook'] }).data;
    try {
      var kws = C.siteKeywords(page, b, { seeds: [{ text: kw, w: 7, label: 'Your main keyword' }, { text: ind, w: 2, label: 'Your industry' }] });
      var G = C.researchGroups(kws); clear(out);
      out.appendChild(el('p', 'stu-note', page ? 'Phrases read from ' + hostOf(page.url) + ' (page title, description, ' + (page.headings || []).length + ' headings and ' + page.words + ' words of text) and from what you typed. No AI was used.' : 'Built from what you typed. Add a website address to also use phrases from its title, headings and text.'));
      if (note) out.appendChild(el('p', 'stu-err', note));
      var names = { commercial: 'High commercial intent', informational: 'Informational intent', transactional: 'Transactional intent', local: 'Local search intent', longtail: 'Long-tail opportunities', discovery: 'Product discovery', competitor: 'Competitor-related themes' };
      var grid = el('div', 'stu-kgrid');
      Object.keys(names).forEach(function (k) { if (!G[k].length) return; var c = el('div', 'hz-card stu-kgroup'); c.appendChild(el('h3', null, names[k] + ' (' + G[k].length + ')')); var u = el('ul'); G[k].slice(0, 10).forEach(function (x) { var li = el('li'); li.title = x.from || ''; li.appendChild(document.createTextNode(x.keyword)); li.appendChild(el('span', 'stu-score', x.relevance)); u.appendChild(li); }); c.appendChild(u); grid.appendChild(c); });
      out.appendChild(grid);
      var all = el('div', 'hz-card stu-sec'); var ah = el('div', 'hz-card-head'); ah.appendChild(el('h2', null, 'All keywords (' + kws.length + ')')); all.appendChild(ah);
      var t = el('table', 'stu-table stu-kw'), hr = el('tr'); ['Keyword', 'Where it came from', 'Search intent', 'Relevance (rule-based)', 'Suggested placement'].forEach(function (x) { hr.appendChild(el('th', null, x)); }); t.appendChild(hr);
      kws.forEach(function (k) { var tr = el('tr'); [k.keyword, k.from || '', k.intent, String(k.relevance), k.placement].forEach(function (v) { tr.appendChild(el('td', null, v)); }); t.appendChild(tr); });
      var sc = el('div', 'stu-scroll stu-body'); sc.appendChild(t); all.appendChild(sc); out.appendChild(all);
      var cl = el('div', 'hz-card stu-sec'); var h = el('div', 'hz-card-head'); h.appendChild(el('h2', null, 'Keyword clusters')); cl.appendChild(h); var cb = el('div', 'stu-body'); C.clusters(kws).slice(0, 8).forEach(function (c) { kv(cb, c.theme, c.keywords.join(', ')); }); cl.appendChild(cb); out.appendChild(cl);
      var negs = C.negatives(b, kws); var ng = el('div', 'hz-card stu-sec'); var nh = el('div', 'hz-card-head'); nh.appendChild(el('h2', null, 'Negative keyword ideas')); ng.appendChild(nh); var nb = el('div', 'stu-body'); nb.appendChild(el('p', null, negs.map(function (n) { return n.keyword; }).join(', '))); ng.appendChild(nb); out.appendChild(ng);
      var hl = el('div', 'hz-card stu-sec'); var hh = el('div', 'hz-card-head'); hh.appendChild(el('h2', null, 'Ad headlines and descriptions using these keywords')); hh.appendChild(el('span', 'stu-tag ai', 'Optional: needs the AI')); hl.appendChild(hh); var hb = el('div', 'stu-body');
      hb.appendChild(el('p', 'stu-note', 'The keywords above need no AI. If you want ad headlines written from them, start the AI first (it uses about 1 GB of memory).'));
      var hbtn = el('button', 'hz-btn', 'Write headlines with AI'); hbtn.type = 'button'; hbtn.id = 'kr-headlines'; hb.appendChild(hbtn); hl.appendChild(hb); out.appendChild(hl);
      hbtn.addEventListener('click', async function () {
        if (!needModel()) return; hbtn.disabled = true; var w = el('p', 'stu-wait', 'Writing\u2026'); hb.appendChild(w);
        try { var hd = C.readHeadlines(await ask('keyword_research', C.headlinePrompt(b, kws), { maxTokens: 360, live: false }), b); w.remove(); kv(hb, 'Headlines', hd.headlines.map(function (x) { return x + ' (' + V.len(x) + ' characters)'; })); kv(hb, 'Descriptions', hd.descriptions.map(function (x) { return x + ' (' + V.len(x) + ' characters)'; })); hbtn.remove(); }
        catch (e) { w.remove(); hb.appendChild(el('p', 'stu-err', 'Could not write headlines: ' + e.message)); hbtn.disabled = false; }
        running(false);
      });
      var place = el('div', 'hz-card stu-sec'); var ph = el('div', 'hz-card-head'); ph.appendChild(el('h2', null, 'Recommended placement')); place.appendChild(ph); var pb = el('div', 'stu-body'); kws.slice(0, 12).forEach(function (k) { kv(pb, k.keyword, k.placement + ' \u2013 ' + k.usage); }); place.appendChild(pb); out.appendChild(place);
      KR = { kws: kws, negs: negs }; $('kr-csv').disabled = false;
    } catch (e) { out.appendChild(el('p', 'stu-err', 'Keyword research failed: ' + e.message)); }
    btn.disabled = false;
  });
  $('kr-csv').addEventListener('click', function () { if (KR) download('keyword-research-' + slug($('kr-keyword').value) + '.csv', '\ufeff' + C.keywordsCsv(KR.kws, KR.negs), 'text/csv;charset=utf-8'); });

  // ------------------------------------------------------------------ planner
  $('pl-go').addEventListener('click', async function () {
    var err = $('pl-err'); err.textContent = '';
    if (!S.input) { err.textContent = 'Fill in and generate a campaign in the Campaign builder first; the calendar uses its details, keywords and hashtags.'; return; }
    if (!needModel()) return;
    var total = Math.min(+$('pl-days').value, CFG.settings.limits.max_calendar_days), btn = this; btn.disabled = true;
    S.calendar = { days: [], removed: [] }; $('pl-out').hidden = false; var body = clear($('pl-body')); var status = el('p', 'stu-wait'); body.appendChild(status);
    var table = el('div', 'stu-scroll'); body.appendChild(table);
    var used = [], kws = S.keywords || [], tags = S.hashtags || {};
    try {
      for (var start = 1; start <= total; start += 7) {
        var count = Math.min(7, total - start + 1);
        status.textContent = 'Writing days ' + start + '\u2013' + (start + count - 1) + ' of ' + total + '…';
        var r = C.readCalendar(await ask('calendar', C.calendarPrompt(S.input, start, count, S.input.platforms.map(function (p) { return RULES.platforms[p].name; }), used), { maxTokens: 140 * count, temperature: 0.5, live: false }), S.input, start, count, S.input.platforms, used, kws, tags, RULES);
        if (r.missing.length) { // one retry for missing or repeated days
          var r2 = C.readCalendar(await ask('calendar', C.calendarPrompt(S.input, r.missing[0], r.missing.length, S.input.platforms.map(function (p) { return RULES.platforms[p].name; }), used.concat(r.days.map(function (d) { return d.message; }))), { maxTokens: 140 * r.missing.length, temperature: 0.7, live: false }), S.input, r.missing[0], r.missing.length, S.input.platforms, used.concat(r.days.map(function (d) { return d.message; })), kws, tags, RULES);
          r.days = r.days.filter(function (d) { return !d.duplicate || !r2.days.some(function (x) { return x.day === d.day; }); }).concat(r2.days.filter(function (d) { return !r.days.some(function (x) { return x.day === d.day && !x.duplicate; }); }));
        }
        r.days.forEach(function (d) { used.push(d.message); });
        S.calendar.days = S.calendar.days.concat(r.days).sort(function (a, c) { return a.day - c.day; }); S.calendar.removed = S.calendar.removed.concat(r.removed);
        renderCalendar(table);
      }
      var missing = []; for (var d = 1; d <= total; d++) if (!S.calendar.days.some(function (x) { return x.day === d; })) missing.push(d);
      status.textContent = S.calendar.days.length + ' days written.' + (missing.length ? ' The model did not produce days ' + missing.join(', ') + '; write the calendar again to fill them.' : '') + (S.calendar.days.some(function (x) { return x.duplicate; }) ? ' Days marked "similar" repeat an earlier message: edit them or write again.' : '');
      $('pl-csv').disabled = false;
    } catch (e) { status.textContent = 'Stopped: ' + e.message; }
    btn.disabled = false;
  });
  function renderCalendar(holder) {
    var t = el('table', 'stu-table'), hr = el('tr'); ['Day', 'Platform', 'Objective', 'Message', 'Caption', 'Creative direction', 'Keywords', 'Hashtags', 'Call to action'].forEach(function (h) { hr.appendChild(el('th', null, h)); }); t.appendChild(hr);
    S.calendar.days.forEach(function (d) { var tr = el('tr', d.duplicate ? 'dup' : ''); [d.day + (d.duplicate ? ' (similar)' : ''), RULES.platforms[d.platform].name, d.objective, d.message, d.caption, d.creative, d.keywords.join(', '), d.hashtags.join(' '), d.cta].forEach(function (v) { tr.appendChild(el('td', null, v)); }); t.appendChild(tr); });
    clear(holder).appendChild(t);
  }
  $('pl-csv').addEventListener('click', function () { if (S.calendar) download('campaign-calendar-' + slug(S.input.business) + '.csv', '\ufeff' + C.calendarCsv(S.calendar.days), 'text/csv;charset=utf-8'); });

  // ------------------------------------------------------------------ assistant
  var HIST = [];
  ['How should I advertise my business?', 'Which social media platform should I prioritize?', 'How can I promote a new product?', 'What keywords should I target?', 'Which advertising angle suits my business?', 'How can I advertise internationally?'].forEach(function (q) { var b = el('button', null, q); b.type = 'button'; b.addEventListener('click', function () { $('as-q').value = q; $('as-form').requestSubmit(); }); $('as-sugg').appendChild(b); });
  $('as-form').addEventListener('submit', async function (e) {
    e.preventDefault(); var q = $('as-q').value.trim(); if (!q) return;
    var log = $('as-log'), b = S.input || C.readInput(gather(), CFG.settings.limits).data;
    var me = el('div', 'stu-msg me'); me.textContent = q; log.appendChild(me);
    if (!b.business && !b.product) { var w = el('div', 'stu-msg ai'); w.textContent = 'Tip: fill in your business details in the Campaign builder first, so my advice can be specific to you.'; log.appendChild(w); }
    if (!needModel()) return;
    $('as-send').disabled = true; $('as-q').value = '';
    var ans = el('div', 'stu-msg ai'); ans.textContent = '…'; log.appendChild(ans); log.scrollTop = log.scrollHeight;
    try {
      var acc = ''; var t = await ask('assistant', C.assistantPrompt(b, S, HIST, q), { maxTokens: 450, temperature: 0.3, live: false, onToken: function (x) { acc += x; ans.textContent = acc; log.scrollTop = log.scrollHeight; } });
      var g = C.guard(t, b); ans.textContent = g.text; if (g.removed.length) { var r = el('small', 'stu-note', 'Removed ' + g.removed.length + ' sentence(s) with figures or claims not in your details.'); ans.appendChild(document.createElement('br')); ans.appendChild(r); }
      HIST.push({ role: 'user', content: q }, { role: 'assistant', content: g.text });
    } catch (er) { ans.textContent = 'Sorry, the assistant could not answer: ' + er.message; }
    $('as-send').disabled = false;
  });

  // ------------------------------------------------------------------ performance analysis
  var FIELDS = [['spend', 'Advertising spend'], ['impressions', 'Impressions'], ['reach', 'Reach'], ['clicks', 'Clicks'], ['leads', 'Leads'], ['sales', 'Sales'], ['revenue', 'Revenue'], ['conversions', 'Conversions']];
  function addCampaignRow() { var n = $('rs-list').children.length + 1; var box = el('fieldset', 'stu-rsrow'); box.appendChild(el('legend', null, 'Campaign ' + n)); var nm = el('input'); nm.className = 'rs-name'; nm.value = 'Campaign ' + n; nm.setAttribute('aria-label', 'Campaign name'); box.appendChild(nm); var g = el('div', 'stu-grid'); FIELDS.forEach(function (f) { var d = el('div', 'stu-f'); var l = el('label', null, f[1]); var i = el('input'); i.inputMode = 'decimal'; i.dataset.k = f[0]; i.id = 'rs-' + n + '-' + f[0]; l.htmlFor = i.id; d.appendChild(l); d.appendChild(i); g.appendChild(d); }); box.appendChild(g); $('rs-list').appendChild(box); }
  addCampaignRow(); $('rs-add').addEventListener('click', addCampaignRow);
  function fmt(v, k) { if (v == null) return '\u2013'; return k === 'ctr' || k === 'cvr' ? v.toFixed(2) + '%' : k === 'roas' ? v.toFixed(2) + '\u00d7' : k === 'frequency' ? v.toFixed(2) : v.toLocaleString(undefined, { maximumFractionDigits: 2 }); }
  $('rs-go').addEventListener('click', function () {
    var rows = Array.prototype.map.call($('rs-list').children, function (box) { var o = { name: box.querySelector('.rs-name').value || 'Campaign' }; box.querySelectorAll('input[data-k]').forEach(function (i) { o[i.dataset.k] = i.value; }); return o; });
    var out = clear($('rs-body')); $('rs-out').hidden = false; var t0 = performance.now();
    var names = { ctr: 'CTR', cpc: 'CPC', cpa: 'CPA', roas: 'ROAS', cvr: 'Conversion rate', cpl: 'Cost per lead', frequency: 'Frequency' };
    var t = el('table', 'stu-table'), hr = el('tr'); hr.appendChild(el('th', null, 'Metric')); rows.forEach(function (r) { hr.appendChild(el('th', null, r.name)); }); t.appendChild(hr);
    var calc = rows.map(function (r) { return C.metrics(r); });
    var errs = calc.map(function (c, i) { return c.error ? rows[i].name + ': ' + c.error : null; }).filter(Boolean);
    if (errs.length) { out.appendChild(el('p', 'stu-err', errs.join(' '))); return; }
    Object.keys(names).forEach(function (k) { var tr = el('tr'); tr.appendChild(el('th', null, names[k])); calc.forEach(function (c) { tr.appendChild(el('td', null, fmt(c.values[k], k))); }); t.appendChild(tr); });
    out.appendChild(t);
    out.appendChild(el('p', 'stu-note', 'CTR = clicks \u00f7 impressions \u00d7 100 \u00b7 CPC = spend \u00f7 clicks \u00b7 CPA = spend \u00f7 conversions \u00b7 ROAS = revenue \u00f7 spend \u00b7 Conversion rate = conversions \u00f7 clicks \u00d7 100. All values come from the numbers you entered.'));
    calc.forEach(function (c, i) { if (c.notes.length) kv(out, 'Missing or unusual data: ' + rows[i].name, c.notes); });
    if (rows.length > 1) { var cmp = C.compareCampaigns(rows); kv(out, 'Comparison (from your data)', cmp.hints.map(function (h) { return names[h.metric] + ': best ' + h.best + ', weakest ' + h.worst + '.'; })); }
    var tips = [];
    calc.forEach(function (c, i) { var v = c.values; if (v.ctr != null && v.cvr != null) { if (v.ctr < 1) tips.push(rows[i].name + ': few people click. Test new hooks, images and targeting.'); if (v.cvr != null && v.cvr < 2 && v.ctr >= 1) tips.push(rows[i].name + ': people click but few convert. Check that the landing page matches the ad and the next step is simple.'); } if (v.roas != null && v.roas < 1) tips.push(rows[i].name + ': revenue is lower than spend. Pause the weakest ads and move budget to the best one.'); if (v.frequency != null && v.frequency > 4) tips.push(rows[i].name + ': the same people see the ad more than 4 times on average. Refresh the creative or widen the audience.'); });
    if (tips.length) { kv(out, 'Areas to improve (general guidance based on your numbers)', tips); }
    out.appendChild(el('p', 'stu-note', 'The thresholds above (for example CTR under 1%) are common rules of thumb, not benchmarks for your industry.'));
    E.track('metrics', true, performance.now() - t0);
  });

  // ------------------------------------------------------------------ start
  showStep(1); initTexts(); draw();
  document.addEventListener('input', function (e) { if (e.target.closest && e.target.closest('#stu-form') && ['f-business', 'f-product', 'f-price', 'f-promotion', 'f-website'].indexOf(e.target.id) >= 0) { var map = { 'f-business': 'brand', 'f-product': 'product', 'f-price': 'price', 'f-promotion': 'discount', 'f-website': 'website' }; var t = CR.texts.find(function (x) { return x.kind === map[e.target.id]; }); var inp = $('crt-' + map[e.target.id]); if (t && inp && (!inp.dataset.touched)) { t.text = e.target.value.replace(/^https?:\/\//, ''); inp.value = t.text; t.on = !!t.text; $('crt-on-' + t.kind).checked = t.on; draw(); } } if (e.target.id && e.target.id.indexOf('crt-') === 0) e.target.dataset.touched = '1'; });
  init();
})();
