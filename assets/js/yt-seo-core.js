/* SocialTush YouTube SEO Title & Description Generator: transparent local engine.
 * Everything is built from the user's own inputs with documented rules. No live YouTube data is used,
 * and nothing is invented: no view counts, rankings, statistics, results or timestamps. */
(function (root) {
  'use strict';
  var LIM = { title: 100, titleIdeal: 60, titleOk: 70, desc: 5000, descFold: 150, tagsTotal: 500, tag: 30, hashtags: 15 };
  var CATS = ['Education', 'Howto & Style', 'Science & Technology', 'Gaming', 'Entertainment', 'Music', 'People & Blogs', 'Travel & Events', 'Sports', 'Comedy',
    'News & Politics', 'Film & Animation', 'Autos & Vehicles', 'Pets & Animals', 'Nonprofits & Activism', 'Food & Cooking', 'Business & Finance', 'Health & Fitness'];

  var L = {
    en: {
      name: 'English', stop: 'a an the and or of for to in on at with by from your you my our how what why is are be this that it as into about without',
      verbs: 'start build make create grow learn cook bake fix repair install set setup use choose plan write design edit record train play draw paint clean save invest sell market speak improve find get run code launch',
      noun: { 'Education': 'lesson', 'Howto & Style': 'tutorial', 'Science & Technology': 'guide', 'Gaming': 'guide', 'Entertainment': 'video', 'Music': 'video', 'People & Blogs': 'video',
        'Travel & Events': 'travel guide', 'Sports': 'guide', 'Comedy': 'video', 'News & Politics': 'explainer', 'Film & Animation': 'video', 'Autos & Vehicles': 'guide', 'Pets & Animals': 'guide',
        'Nonprofits & Activism': 'video', 'Food & Cooking': 'recipe', 'Business & Finance': 'guide', 'Health & Fitness': 'guide' },
      t: {
        forAud: '{KW} for {AUD}: {TOPIC}', howTo: 'How to {TOPIC} ({KW} {NOUN})', howToAlt: '{TOPIC}: {KW} {NOUN} for {AUD}', explained: '{KW} Explained: {TOPIC}',
        steps: '{TOPIC} Step by Step | {KW}', beginner: "Beginner's Guide to {KW}: {TOPIC}", tips: 'Practical {KW} Tips for {AUD}', mistakes: '{KW} Mistakes to Avoid: {TOPIC}',
        whatToKnow: 'What {AUD} Should Know About {KW}', short: '{KW}: {TOPIC}'
      },
      tt: ['{TOPIC} for {AUD}', '{TOPIC}: Step-by-Step {NOUN}', '{TOPIC} | Complete {NOUN} for {AUD}', '{TOPIC} Explained Simply', '{TOPIC}: Common Mistakes to Avoid', '{TOPIC} (Beginner-Friendly {NOUN})'],
      catTitles: { 'Gaming': ['{KW} Gameplay Guide: {TOPIC}', '{TOPIC} | {KW} Walkthrough'], 'Food & Cooking': ['{TOPIC} | Easy {KW} Recipe', 'How to Make {TOPIC} ({KW})'],
        'Travel & Events': ['{TOPIC}: {KW} Travel Guide', '{KW} Travel Tips for {AUD}'], 'Science & Technology': ['{KW} Setup Guide: {TOPIC}', '{TOPIC}: {KW} Explained Simply'],
        'Music': ['{TOPIC} | {KW}'], 'News & Politics': ['{KW}: What We Know About {TOPIC}'], 'Health & Fitness': ['{KW} for {AUD}: {TOPIC}'] },
      hook: 'This {NOUN} covers {TOPIC}, made for {AUD}. If you want to understand {KW} clearly and put it into practice, this video walks you through it.',
      hookNoAud: 'This {NOUN} covers {TOPIC}. If you want to understand {KW} clearly and put it into practice, this video walks you through it.',
      whatHead: 'In this video:', whatItems: ['[Main point you cover]', '[Second point you cover]', '[Third point you cover]'],
      whatNote: 'Replace the points in brackets with what you actually cover in the video.',
      chaptersHead: 'Chapters:', aboutHead: 'About this channel:', linksHead: 'Useful links:', linksItems: ['[Link to a related video or playlist]', '[Your website or social profile]'],
      ctaHead: 'If this helped:',
      cta: ['Subscribe for more {KW} videos.', 'Tell us in the comments: what is your biggest question about {KW}?', 'Share this video with someone who is learning about {TOPIC}.', 'Watch the related videos linked above to keep learning.', 'Turn on notifications so you see new uploads.'],
      tagPat: ['{KW}', '{KW} for {AUD}', 'how to {KW}', '{KW} tutorial', '{KW} guide', '{KW} tips', '{KW} for beginners', '{TOPIC}', '{KW} {NOUN}', '{KW} explained'],
      kwPat: ['{KW} for beginners', 'how to {KW}', '{KW} step by step', '{KW} tips', '{KW} for {AUD}', 'best way to {KW}', '{KW} mistakes', '{KW} guide', '{KW} explained', 'learn {KW}', '{KW} tutorial', '{KW} ideas'],
      titleCase: true, aud: 'everyone'
    },
    es: {
      name: 'Español', stop: 'un una unos unas el la los las y o de del para a en con por sin sobre tu tus mi mis cómo como qué es son este esta que al lo se',
      verbs: 'empezar crear hacer aprender cocinar arreglar instalar configurar usar elegir planear escribir diseñar editar grabar entrenar jugar dibujar limpiar ahorrar invertir vender mejorar encontrar',
      noun: {}, defNoun: 'guía',
      t: { forAud: '{KW} para {AUD}: {TOPIC}', howTo: 'Cómo {TOPIC} (guía de {KW})', howToAlt: '{TOPIC}: guía de {KW} para {AUD}', explained: '{KW} explicado: {TOPIC}', steps: '{TOPIC} paso a paso | {KW}',
        beginner: 'Guía de {KW} para principiantes: {TOPIC}', tips: 'Consejos prácticos de {KW} para {AUD}', mistakes: 'Errores de {KW} que debes evitar', whatToKnow: 'Lo que {AUD} debe saber sobre {KW}', short: '{KW}: {TOPIC}' },
      tt: ['{TOPIC} para {AUD}', '{TOPIC}: guía paso a paso', '{TOPIC} | guía completa para {AUD}', '{TOPIC} explicado de forma sencilla', '{TOPIC}: errores comunes que debes evitar'],
      catTitles: {},
      hook: 'En este video hablamos de {TOPIC}, pensado para {AUD}. Si quieres entender {KW} con claridad y ponerlo en práctica, este video te guía paso a paso.',
      hookNoAud: 'En este video hablamos de {TOPIC}. Si quieres entender {KW} con claridad y ponerlo en práctica, este video te guía paso a paso.',
      whatHead: 'En este video:', whatItems: ['[Primer punto que tratas]', '[Segundo punto que tratas]', '[Tercer punto que tratas]'], whatNote: 'Sustituye los puntos entre corchetes por lo que realmente tratas en el video.',
      chaptersHead: 'Capítulos:', aboutHead: 'Sobre este canal:', linksHead: 'Enlaces útiles:', linksItems: ['[Enlace a un video o lista relacionada]', '[Tu sitio web o red social]'], ctaHead: 'Si te ha servido:',
      cta: ['Suscríbete para ver más videos sobre {KW}.', 'Cuéntanos en los comentarios: ¿cuál es tu mayor duda sobre {KW}?', 'Comparte este video con alguien que esté aprendiendo sobre {TOPIC}.', 'Mira los videos relacionados de arriba para seguir aprendiendo.', 'Activa las notificaciones para no perderte nada.'],
      tagPat: ['{KW}', '{KW} para {AUD}', 'cómo {KW}', 'tutorial de {KW}', 'guía de {KW}', 'consejos de {KW}', '{KW} para principiantes', '{TOPIC}', '{KW} explicado'],
      kwPat: ['{KW} para principiantes', 'cómo {KW}', '{KW} paso a paso', 'consejos de {KW}', '{KW} para {AUD}', 'errores de {KW}', 'guía de {KW}', '{KW} explicado', 'aprender {KW}', 'tutorial de {KW}'],
      titleCase: false, aud: 'todos'
    },
    fr: {
      name: 'Français', stop: 'un une des le la les et ou de du pour à en avec par sans sur ton ta tes mon ma mes comment quoi est sont ce cette que au se',
      verbs: 'commencer créer faire apprendre cuisiner réparer installer configurer utiliser choisir planifier écrire concevoir monter enregistrer entraîner jouer dessiner nettoyer économiser investir vendre améliorer trouver',
      noun: {}, defNoun: 'guide',
      t: { forAud: '{KW} pour {AUD} : {TOPIC}', howTo: 'Comment {TOPIC} (guide {KW})', howToAlt: '{TOPIC} : guide {KW} pour {AUD}', explained: '{KW} expliqué : {TOPIC}', steps: '{TOPIC} étape par étape | {KW}',
        beginner: 'Guide {KW} pour débutants : {TOPIC}', tips: 'Conseils pratiques de {KW} pour {AUD}', mistakes: 'Erreurs de {KW} à éviter', whatToKnow: 'Ce que {AUD} doivent savoir sur {KW}', short: '{KW} : {TOPIC}' },
      tt: ['{TOPIC} pour {AUD}', '{TOPIC} : guide étape par étape', '{TOPIC} | guide complet pour {AUD}', '{TOPIC} expliqué simplement', '{TOPIC} : les erreurs à éviter'],
      catTitles: {},
      hook: 'Dans cette vidéo, nous parlons de {TOPIC}, pour {AUD}. Si vous voulez comprendre {KW} clairement et le mettre en pratique, cette vidéo vous guide étape par étape.',
      hookNoAud: 'Dans cette vidéo, nous parlons de {TOPIC}. Si vous voulez comprendre {KW} clairement et le mettre en pratique, cette vidéo vous guide étape par étape.',
      whatHead: 'Dans cette vidéo :', whatItems: ['[Premier point abordé]', '[Deuxième point abordé]', '[Troisième point abordé]'], whatNote: 'Remplacez les points entre crochets par ce que vous abordez réellement dans la vidéo.',
      chaptersHead: 'Chapitres :', aboutHead: 'À propos de la chaîne :', linksHead: 'Liens utiles :', linksItems: ['[Lien vers une vidéo ou playlist liée]', '[Votre site ou réseau social]'], ctaHead: 'Si cette vidéo vous a aidé :',
      cta: ['Abonnez-vous pour plus de vidéos sur {KW}.', 'Dites-nous en commentaire : quelle est votre plus grande question sur {KW} ?', 'Partagez cette vidéo avec quelqu’un qui apprend {TOPIC}.', 'Regardez les vidéos liées ci-dessus pour continuer.', 'Activez les notifications pour ne rien manquer.'],
      tagPat: ['{KW}', '{KW} pour {AUD}', 'comment {KW}', 'tutoriel {KW}', 'guide {KW}', 'conseils {KW}', '{KW} débutant', '{TOPIC}', '{KW} expliqué'],
      kwPat: ['{KW} pour débutants', 'comment {KW}', '{KW} étape par étape', 'conseils {KW}', '{KW} pour {AUD}', 'erreurs {KW}', 'guide {KW}', '{KW} expliqué', 'apprendre {KW}', 'tutoriel {KW}'],
      titleCase: false, aud: 'tous'
    },
    pt: {
      name: 'Português', stop: 'um uma uns umas o a os as e ou de do da dos das para em com por sem sobre seu sua meu minha como que é são este esta isso ao se',
      verbs: 'começar criar fazer aprender cozinhar consertar instalar configurar usar escolher planejar escrever desenhar editar gravar treinar jogar limpar economizar investir vender melhorar encontrar',
      noun: {}, defNoun: 'guia',
      t: { forAud: '{KW} para {AUD}: {TOPIC}', howTo: 'Como {TOPIC} (guia de {KW})', howToAlt: '{TOPIC}: guia de {KW} para {AUD}', explained: '{KW} explicado: {TOPIC}', steps: '{TOPIC} passo a passo | {KW}',
        beginner: 'Guia de {KW} para iniciantes: {TOPIC}', tips: 'Dicas práticas de {KW} para {AUD}', mistakes: 'Erros de {KW} para evitar', whatToKnow: 'O que {AUD} precisa saber sobre {KW}', short: '{KW}: {TOPIC}' },
      tt: ['{TOPIC} para {AUD}', '{TOPIC}: guia passo a passo', '{TOPIC} | guia completo para {AUD}', '{TOPIC} explicado de forma simples', '{TOPIC}: erros comuns para evitar'],
      catTitles: {},
      hook: 'Neste vídeo falamos sobre {TOPIC}, para {AUD}. Se você quer entender {KW} com clareza e colocar em prática, este vídeo mostra o caminho passo a passo.',
      hookNoAud: 'Neste vídeo falamos sobre {TOPIC}. Se você quer entender {KW} com clareza e colocar em prática, este vídeo mostra o caminho passo a passo.',
      whatHead: 'Neste vídeo:', whatItems: ['[Primeiro ponto abordado]', '[Segundo ponto abordado]', '[Terceiro ponto abordado]'], whatNote: 'Troque os pontos entre colchetes pelo que você realmente aborda no vídeo.',
      chaptersHead: 'Capítulos:', aboutHead: 'Sobre o canal:', linksHead: 'Links úteis:', linksItems: ['[Link para um vídeo ou playlist relacionada]', '[Seu site ou rede social]'], ctaHead: 'Se este vídeo ajudou:',
      cta: ['Inscreva-se para mais vídeos sobre {KW}.', 'Conte nos comentários: qual é a sua maior dúvida sobre {KW}?', 'Compartilhe este vídeo com alguém que está aprendendo sobre {TOPIC}.', 'Assista aos vídeos relacionados acima para continuar aprendendo.', 'Ative as notificações para não perder nada.'],
      tagPat: ['{KW}', '{KW} para {AUD}', 'como {KW}', 'tutorial de {KW}', 'guia de {KW}', 'dicas de {KW}', '{KW} para iniciantes', '{TOPIC}', '{KW} explicado'],
      kwPat: ['{KW} para iniciantes', 'como {KW}', '{KW} passo a passo', 'dicas de {KW}', '{KW} para {AUD}', 'erros de {KW}', 'guia de {KW}', '{KW} explicado', 'aprender {KW}', 'tutorial de {KW}'],
      titleCase: false, aud: 'todos'
    }
  };

  var SMALL = /^(a|an|the|and|or|but|nor|for|of|to|in|on|at|by|vs|via|with|from|into|as|per)$/i;
  function titleCase(s) {
    return s.split(/(\s+)/).map(function (w, i, arr) {
      if (/^\s+$/.test(w) || !w) return w;
      if (/.[A-Z]|\d/.test(w) || /^[A-Z]{2,}/.test(w)) return w;      // keep acronyms, numbers, brand casing
      var first = i === 0, prev = arr[i - 2] || '';
      if (!first && SMALL.test(w) && !/[:|(]$/.test(prev)) return w.toLowerCase();
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join('');
  }
  function sentenceStart(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function clean(s, max) { return String(s || '').replace(/[\u0000-\u001F<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max || 200); }
  function words(s) { return (String(s).toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’+#.-]*/gu) || []); }
  function fill(t, v) {
    var out = t.replace(/\{(\w+)\}/g, function (_, k) { return v[k] != null ? v[k] : ''; }).replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\(\)/g, '');
    if (!v.FR) out = out.replace(/\s+([:,.?!])/g, '$1');
    return out.replace(/\s+/g, ' ').trim();
  }
  // A word such as "guide" that is already in the keyword is not repeated by the template ("Malenia Guide Guide").
  var FILLERS = /^(guide|guides|tutorial|recipe|tips|explained|walkthrough|lesson|video|gameplay|guía|guia|guide|tutoriel|consejos|dicas|conseils|receta|recette|receita)$/i;
  function dedupe(title, kw) {
    var kwWords = words(kw), toks = title.split(' '), kwLow = kw.toLowerCase(), start = title.toLowerCase().indexOf(kwLow);
    var pos = 0, out = [];
    toks.forEach(function (tk) {
      var here = pos; pos += tk.length + 1;
      var bare = tk.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
      var inKw = start >= 0 && here >= start && here < start + kw.length;
      if (!inKw && FILLERS.test(bare) && kwWords.indexOf(bare) >= 0) { var punct = tk.replace(/[\p{L}\p{N}]/gu, ''); if (punct && out.length) out[out.length - 1] += punct; return; }
      out.push(tk);
    });
    return out.join(' ').replace(/\b(\p{L}+) \1\b/giu, '$1').replace(/\s+/g, ' ').replace(/\bA\s+(for|:)/g, '$1').trim();
  }
  function hashtag(s) {
    var w = String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
    if (!w.length) return '';
    if (/^\d/.test(w[0])) return '';
    var h = w.map(function (x) { return x.charAt(0).toUpperCase() + x.slice(1).toLowerCase(); }).join('');
    return h.length >= 2 && h.length <= 40 && !/^\d+$/.test(h) ? '#' + h : '';
  }
  function lengthAdvice(n) {
    if (n === 0) return { level: 'bad', text: 'Empty' };
    if (n <= LIM.titleIdeal) return { level: 'good', text: 'Good length: fully visible in most places' };
    if (n <= LIM.titleOk) return { level: 'ok', text: 'OK: may be shortened on mobile' };
    if (n <= LIM.title) return { level: 'warn', text: 'Long: likely cut off in search results' };
    return { level: 'bad', text: 'Over YouTube’s 100-character limit' };
  }

  // ---- timestamps: only ever formatted from what the user provided
  function parseTime(t) {
    var p = t.split(':').map(Number); if (p.some(isNaN)) return null;
    if (p.length === 2) return p[0] * 60 + p[1]; if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2]; return null;
  }
  function fmtTime(s, long) { var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; var mm = long ? String(m).padStart(2, '0') : String(m); return (long ? h + ':' : '') + mm + ':' + String(x).padStart(2, '0'); }
  function chapters(raw, lang) {
    var lines = String(raw || '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    if (!lines.length) return { provided: false, items: [], problems: [], text: '' };
    var items = [], problems = [];
    lines.forEach(function (l, i) {
      var m = /^(?:[-•*]\s*)?\(?(\d{1,2}:\d{2}(?::\d{2})?)\)?\s*[-–—:|.]?\s*(.*)$/.exec(l);
      if (!m) { problems.push('Line ' + (i + 1) + ' has no timestamp (use a format like 0:00 or 1:05:30): "' + l.slice(0, 40) + '"'); return; }
      var secs = parseTime(m[1]); if (secs == null) { problems.push('Line ' + (i + 1) + ': the time "' + m[1] + '" is not valid.'); return; }
      var title = clean(m[2], 90);
      items.push({ secs: secs, title: title || null, line: i + 1 });
    });
    for (var i = 1; i < items.length; i++) {
      if (items[i].secs <= items[i - 1].secs) problems.push('Chapter at ' + fmtTime(items[i].secs) + ' is not later than the one before it.');
      else if (items[i].secs - items[i - 1].secs < 10) problems.push('Chapters must be at least 10 seconds long (the one at ' + fmtTime(items[i - 1].secs) + ' is shorter).');
    }
    if (items.length && items[0].secs !== 0) problems.push('YouTube requires the first chapter to start at 0:00. Your first timestamp is ' + fmtTime(items[0].secs) + '.');
    if (items.length && items.length < 3) problems.push('YouTube needs at least 3 chapters to show them. You provided ' + items.length + '.');
    var missing = items.filter(function (x) { return !x.title; }).length;
    if (missing) problems.push(missing + ' timestamp' + (missing > 1 ? 's have' : ' has') + ' no title. Add a short title describing that part of the video.');
    var long = items.some(function (x) { return x.secs >= 3600; });
    var text = items.map(function (x) { return fmtTime(x.secs, long) + ' ' + (x.title || '[Add a chapter title]'); }).join('\n');
    return { provided: true, items: items, problems: problems, valid: !problems.length, text: text };
  }

  function generate(input) {
    var errors = [];
    var lang = L[input.language] ? input.language : 'en', P = L[lang];
    var topic = clean(input.topic, 120), kw = clean(input.keyword, 60), cat = CATS.indexOf(input.category) >= 0 ? input.category : '', aud = clean(input.audience, 60), chan = clean(input.channel, 1000);
    if (topic.length < 3) errors.push('Enter the video topic (at least 3 characters).');
    if (kw.length < 2) errors.push('Enter the main keyword.');
    if (!cat) errors.push('Choose a video category.');
    if (words(kw).length > 8) errors.push('The main keyword is very long. Use a short phrase people would search for (2 to 5 words is typical).');
    if (errors.length) return { ok: false, errors: errors };
    var stop = new Set(P.stop.split(' '));
    var noun = P.noun[cat] || P.defNoun || 'guide';
    var audTxt = aud || P.aud;
    var topicLow = topic.charAt(0).toLowerCase() + topic.slice(1);
    var verbRe = new RegExp('^(' + P.verbs.split(' ').join('|') + ')(\\s|$)', 'i');
    var startsWithVerb = verbRe.test(topic), kwIsVerb = verbRe.test(kw);
    var VERBPAT = /^(how to|best way to|learn|cómo|como|comment|aprender|apprendre) \{KW\}/i;
    var verbSet = new Set(P.verbs.split(' '));
    var FR = lang === 'fr';
    var V = { FR: FR, KW: P.titleCase ? titleCase(kw) : kw, TOPIC: P.titleCase ? titleCase(topic) : topicLow, AUD: P.titleCase ? titleCase(audTxt) : audTxt, NOUN: P.titleCase ? titleCase(noun) : noun };
    var v = { FR: FR, KW: kw, TOPIC: topicLow, AUD: audTxt, NOUN: noun };
    var kwInTopic = topic.toLowerCase().indexOf(kw.toLowerCase()) >= 0;

    // ---- titles: candidate patterns, scored, five distinct ones kept
    var pats = [];
    (P.catTitles[cat] || []).forEach(function (t) { pats.push({ t: t, w: 3 }); });
    pats.push({ t: startsWithVerb ? P.t.howTo : P.t.howToAlt, w: 2 });
    if (aud) pats.push({ t: P.t.forAud, w: 2 });
    if (/begin|new|start|first|principiante|débutant|iniciante|novato/i.test(aud)) pats.push({ t: P.t.beginner, w: 2 });
    pats.push({ t: P.t.explained, w: 1 }, { t: P.t.steps, w: 1 }, { t: P.t.tips, w: aud ? 1 : 0 }, { t: P.t.mistakes, w: 1 }, { t: P.t.whatToKnow, w: aud ? 1 : 0 }, { t: P.t.short, w: 0 });
    if (kwInTopic) {
      // The keyword is already inside the topic, so lead with the topic instead of repeating the keyword.
      pats = P.tt.map(function (t, i) { return { t: t, w: (/\{AUD\}/.test(t) && !aud) ? 0 : 4 - (i > 2 ? 1 : 0), tt: 1 }; }).concat(pats.map(function (p) { p.w = Math.max(0, p.w - 2); return p; }));
    }
    var seen = {}, titles = [];
    pats.forEach(function (p, i) {
      if (!p.w && p.t !== P.t.short) return;
      if (/\{AUD\}/.test(p.t) && !aud && p.tt) return;
      var t = dedupe(fill(p.t, V), V.KW);
      if (!P.titleCase) t = sentenceStart(t);
      var k = t.toLowerCase(); if (seen[k]) return; seen[k] = 1;
      var n = t.length, pos = t.toLowerCase().indexOf(kw.toLowerCase());
      var reps = t.toLowerCase().split(kw.toLowerCase()).length - 1;
      var score = (reps > 1 ? -25 : 0) + p.w * 10 + (n <= LIM.titleIdeal ? 30 : n <= LIM.titleOk ? 20 : n <= LIM.title ? 5 : -100) + (pos === 0 ? 15 : pos > 0 && pos < 30 ? 8 : pos < 0 ? -40 : 0) - i;
      titles.push({ text: t.length > LIM.title ? t.slice(0, LIM.title - 1).replace(/\s+\S*$/, '') + '…' : t, score: score });
    });
    titles.sort(function (a, b) { return b.score - a.score; });
    titles = titles.slice(0, 5).map(function (x) { var n = x.text.length; return { text: x.text, length: n, advice: lengthAdvice(n), hasKeyword: x.text.toLowerCase().indexOf(kw.toLowerCase()) >= 0 }; });

    // ---- chapters (only from provided timestamps)
    var ch = chapters(input.timestamps, lang);

    // ---- tags
    var tagSet = [], tagSeen = {};
    function addTag(t) { t = clean(t, 100).toLowerCase().replace(/[<>"]/g, ''); if (!t || tagSeen[t] || t.length > LIM.tag + 20) return; tagSeen[t] = 1; tagSet.push(t); }
    P.tagPat.forEach(function (p) { if (/\{AUD\}/.test(p) && !aud) return; if (VERBPAT.test(p) && !kwIsVerb) return; addTag(dedupe(fill(p, v), kw)); });
    var all = words(topic), tw = all.filter(function (w) { return w.length > 2 && !stop.has(w) && !verbSet.has(w); });
    var nb = 0;
    for (var i = 0; i + 1 < all.length && nb < 3; i++) if (!stop.has(all[i]) && !stop.has(all[i + 1]) && !verbSet.has(all[i]) && all[i].length > 1 && all[i + 1].length > 1 && !/^\d+$/.test(all[i + 1]) && !/^\d+$/.test(all[i])) { addTag(all[i] + ' ' + all[i + 1]); nb++; }
    tw.filter(function (w) { return w.length > 4; }).slice(0, 3).forEach(addTag);
    var tags = [], total = 0;
    tagSet.forEach(function (t) { var add = t.length + (tags.length ? 1 : 0); if (total + add <= LIM.tagsTotal) { tags.push(t); total += add; } });

    // ---- hashtags
    var hs = [], hseen = {};
    var bigrams = [];
    for (var j = 0; j + 1 < all.length; j++) if (!stop.has(all[j]) && !stop.has(all[j + 1]) && !verbSet.has(all[j])) bigrams.push(all[j] + ' ' + all[j + 1]);
    [kw].concat(bigrams.slice(0, 3), tw.filter(function (w) { return w.length > 4; }).slice(0, 2), [aud]).forEach(function (s) { var h = hashtag(s); if (h && !hseen[h.toLowerCase()] && h.length <= 30) { hseen[h.toLowerCase()] = 1; hs.push(h); } });
    words(kw).concat(all.filter(function (w) { return w.length > 3 && !stop.has(w); })).forEach(function (s) { if (hs.length >= 3) return; var h = hashtag(s); if (h && !hseen[h.toLowerCase()]) { hseen[h.toLowerCase()] = 1; hs.push(h); } });
    var hashtags = hs.slice(0, 6);

    // ---- keyword ideas (no search volumes: none are available here)
    var kws = [], kseen = {};
    P.kwPat.forEach(function (p) { if (/\{AUD\}/.test(p) && !aud) return; if (VERBPAT.test(p) && !kwIsVerb) return; var k = dedupe(fill(p, v), kw).toLowerCase(); if (!kseen[k]) { kseen[k] = 1; kws.push(k); } });

    // ---- calls to action
    var ctas = P.cta.map(function (c) { return fill(c, v); });

    // ---- description
    var hook = fill(aud ? P.hook : P.hookNoAud, v);
    hook = hook.charAt(0).toUpperCase() + hook.slice(1);
    var parts = [hook, '', P.whatHead].concat(P.whatItems.map(function (x) { return '• ' + x; }));
    if (ch.provided) parts.push('', P.chaptersHead, ch.text);
    parts.push('', P.linksHead);
    P.linksItems.forEach(function (x) { parts.push('• ' + x); });
    parts.push('', P.ctaHead, '• ' + ctas[0], '• ' + ctas[1]);
    if (chan) parts.push('', P.aboutHead, chan);
    parts.push('', hashtags.slice(0, 3).join(' '));
    var description = parts.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (description.length > LIM.desc) description = description.slice(0, LIM.desc);
    var fold = description.slice(0, LIM.descFold);

    // ---- checks (transparent)
    var checks = [
      { name: 'Main keyword in every title', pass: titles.every(function (t) { return t.hasKeyword; }) },
      { name: 'Titles within YouTube’s 100-character limit', pass: titles.every(function (t) { return t.length <= LIM.title; }) },
      { name: 'Keyword in the first 150 characters of the description (shown before "more")', pass: fold.toLowerCase().indexOf(kw.toLowerCase()) >= 0 },
      { name: 'Description within the 5,000-character limit', pass: description.length <= LIM.desc },
      { name: 'Tags within the 500-character limit', pass: total <= LIM.tagsTotal },
      { name: 'Between 3 and 15 hashtags', pass: hashtags.length >= 3 && hashtags.length <= LIM.hashtags },
      { name: 'No numbers, statistics or timestamps were invented', pass: !/\d/.test(titles.map(function (t) { return t.text; }).join(' ').replace(new RegExp((topic + ' ' + kw + ' ' + aud).replace(/[^\d]+/g, '|').replace(/^\||\|$/g, '') || 'x^', 'g'), '')) }
    ];
    if (ch.provided) checks.push({ name: 'Chapters follow YouTube’s rules (start at 0:00, at least 3, 10 s or longer)', pass: ch.valid });
    return { ok: true, language: lang, titles: titles, description: description, descriptionLength: description.length, tags: tags, tagsLength: total, hashtags: hashtags,
      keywords: kws, ctas: ctas, chapters: ch, checks: checks, limits: LIM,
      note: 'Generated on your device from your inputs with transparent rules. No live YouTube search or ranking data is used, so test your keywords in YouTube search yourself.' };
  }

  var API = { generate: generate, chapters: chapters, titleCase: titleCase, lengthAdvice: lengthAdvice, CATEGORIES: CATS, LANGUAGES: Object.keys(L).map(function (k) { return { code: k, name: L[k].name }; }), LIMITS: LIM };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.STYouTubeSEO = API;
})(typeof self !== 'undefined' ? self : this);
