/* SocialTush AI Humanizer & Summarizer: local text-processing engine (no external AI, no network).
 * Runs in the browser (in a Web Worker) and in Node for the automated tests. Nothing is stored.
 *
 * Humanize pipeline
 *   1. Parse blocks: headings, list items, tables and code stay structurally untouched.
 *   2. Protect spans that must never change: URLs, emails, code, citations, quotes, numbers, dates, money, acronyms, tech terms.
 *   3. Segment sentences (abbreviation-aware) and analyse them: length, readability, repeated starters,
 *      repeated transitions, cliches, wordiness, duplicates, grammar slips.
 *   4. Transform by style and strength: grammar and spelling repairs, wordy-phrase and cliche rewrites,
 *      style vocabulary, contractions or expansions, transition variety, intensifier trimming, repeated-word
 *      variation, clause reordering, splitting long sentences, joining very short ones, paragraph breaks.
 *   5. Quality control: non-empty, every number/protected span/name still present, formatting kept, sentences
 *      complete, no new repeated phrases, enough content words kept, and an honest "changed %" check.
 *      If a hard check fails, the original text is returned with the reason; nothing is reported as success.
 * Summarize: extractive only (sentences come from the text itself): TF-IDF + TextRank + position + cue words,
 *   with redundancy control (MMR). An automated check confirms every summary sentence exists in the input. */
(function (root) {
  'use strict';

  var LIMITS = { maxChars: 120000, maxWords: 20000, minWordsHumanize: 3, minSentencesSummarize: 3 };
  var STYLES = ['natural', 'professional', 'conversational', 'academic', 'simple', 'friendly', 'creative'];
  var STRENGTHS = ['light', 'medium', 'strong'];

  // ------------------------------------------------------------------------------------------ helpers
  var P0 = '\uE000', P1 = '\uE001';
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function words(s) { return (String(s).match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []); }
  function wc(s) { return words(s).length; }
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function isUpper(c) { return !!c && c !== c.toLowerCase() && c === c.toUpperCase(); }
  function matchCase(src, rep) {
    if (!rep) return rep;
    if (src.length > 1 && src === src.toUpperCase() && /[A-Z]/.test(src)) return rep.toUpperCase();
    return isUpper(src.charAt(0)) ? cap(rep) : rep;
  }

  // ------------------------------------------------------------------------------------------ language detection
  var STOP = {
    en: 'the and is are was were of to in that it for on with as this be by not or have has from at which you we they but an their more will can would',
    es: 'el la los las de que y en un una es por con para no se su al lo como más pero sus le ya o este sí porque esta entre cuando muy sin sobre también',
    fr: 'le la les des de du et en un une est que qui dans pour pas sur au ce il elle avec plus par se ne ses sont nous vous mais comme ou leur cette',
    de: 'der die das und ist nicht ein eine zu den von mit sich des auf für im dem auch es an als nach wie aber bei oder wird sind noch kann',
    pt: 'o a os as de que e do da em um uma é para com não se por mais como mas foi ao ele das tem à seu sua ou ser quando muito nos já está',
    it: 'il la le di che e è un una per non in con si da del della al più ma come anche sono questo nel gli alla lo ha essere',
    nl: 'de het een en van is dat op te in voor niet met zijn er aan ook als door maar om bij wordt naar dan worden uit kan',
    sw: 'na ya wa kwa ni za la katika kuwa hii huo ili lakini pia sana kama hiyo yake wao hata kila bila zaidi baada kabla tu'
  };
  var LANG_NAME = { en: 'English', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese', it: 'Italian', nl: 'Dutch', sw: 'Swahili' };
  var STOPSETS = {};
  Object.keys(STOP).forEach(function (k) { STOPSETS[k] = new Set(STOP[k].split(' ')); });
  function detectLanguage(text) {
    var w = words(text.toLowerCase()).slice(0, 3000), best = 'en', bestScore = -1, scores = {};
    Object.keys(STOPSETS).forEach(function (k) {
      var n = 0; for (var i = 0; i < w.length; i++) if (STOPSETS[k].has(w[i])) n++;
      scores[k] = n; if (n > bestScore) { bestScore = n; best = k; }
    });
    var total = w.length || 1;
    return { code: bestScore / total < 0.04 ? 'unknown' : best, name: LANG_NAME[best] || 'Unknown', confidence: Math.round(100 * bestScore / total) };
  }

  // ------------------------------------------------------------------------------------------ protection
  var MONTHS = '(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)';
  var PROTECT_RES = [
    /`[^`\n]+`/g,                                                             // inline code
    /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+[^\s<>"')\].,;:!?]/gi,               // URLs
    /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g,                                      // emails
    /"[^"\n]{1,400}"|“[^”\n]{1,400}”/g,                                       // quotations
    /\[[0-9,\s–-]{1,20}\]/g,                                                  // numeric citations [1], [2-4]
    /\((?:[A-Z][\p{L}'’-]+(?: et al\.)?(?: (?:and|&) [A-Z][\p{L}'’-]+)?),? (?:\d{4}[a-z]?|n\.d\.)(?:, p+\. ?\d+(?:[–-]\d+)?)?\)/gu, // (Smith, 2020)
    new RegExp('\\b\\d{1,2}(?:st|nd|rd|th)? ' + MONTHS + ',? \\d{4}\\b|\\b' + MONTHS + ' \\d{1,2}(?:st|nd|rd|th)?,? \\d{4}\\b', 'g'), // dates
    /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\b/g,               // numeric dates
    /[$€£¥₹₦]\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:million|billion|trillion|[kKmMbB]n?))?\b|\b\d[\d,]*(?:\.\d+)?\s?(?:USD|EUR|GBP|KES|NGN|%|percent|per cent)/g, // money, %
    /\b\d+(?:[.,:]\d+)+\b|\b\d+(?:st|nd|rd|th)\b|\b\d+\b/g,                   // other numbers
    /#[\p{L}\d_]+|@[\w.]{2,}/gu,                                              // hashtags, mentions
    /\b[A-Za-z]+(?:[._/][A-Za-z0-9]+)+\b|\b[a-z]+[A-Z][A-Za-z0-9]*\b|\b[A-Za-z]+_[A-Za-z0-9_]+\b/g, // file.js, camelCase, snake_case
    /\b[A-Z]{2,}[a-z]?\d*\b/g                                                 // acronyms
  ];
  function protect(text) {
    var store = [];
    var out = text;
    PROTECT_RES.forEach(function (re) {
      out = out.replace(re, function (m, a, b, c) {
        var args = Array.prototype.slice.call(arguments), off = args[args.length - 2], whole = args[args.length - 1];
        if (typeof off !== 'number') { off = args[args.length - 3]; whole = args[args.length - 2]; }
        if (m.indexOf(P0) >= 0 || m.indexOf(P1) >= 0 || whole.charAt(off - 1) === P0 || /^\d*\uE001/.test(whole.slice(off + m.length))) return m;
        store.push(m); return P0 + (store.length - 1) + P1;
      });
    });
    return { text: out, store: store };
  }
  function restore(text, store) {
    var prev;
    do { prev = text; text = text.replace(new RegExp(P0 + '(\\d+)' + P1, 'g'), function (_, i) { return store[+i]; }); } while (text !== prev && text.indexOf(P0) >= 0);
    return text;
  }

  // ------------------------------------------------------------------------------------------ blocks
  function parseBlocks(text) {
    var lines = text.replace(/\r\n?/g, '\n').split('\n'), blocks = [], para = [], inCode = false, code = [];
    function flush() { if (para.length) { blocks.push({ type: 'p', text: para.join(' ').replace(/\s+/g, ' ').trim() }); para = []; } }
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      if (/^\s*```/.test(l)) {
        if (!inCode) { flush(); inCode = true; code = [l]; } else { code.push(l); blocks.push({ type: 'code', text: code.join('\n') }); inCode = false; }
        continue;
      }
      if (inCode) { code.push(l); continue; }
      if (!l.trim()) { flush(); if (blocks.length && blocks[blocks.length - 1].type !== 'blank') blocks.push({ type: 'blank' }); continue; }
      var m;
      if ((m = /^(\s*)(#{1,6}\s+.*)$/.exec(l))) { flush(); blocks.push({ type: 'h', text: l.trim() }); continue; }
      if (/^\s*\|.*\|\s*$/.test(l)) { flush(); blocks.push({ type: 'table', text: l }); continue; }
      if ((m = /^(\s*(?:[-*•–]|\d{1,3}[.)]|[a-z][.)])\s+)(.*)$/.exec(l))) { flush(); blocks.push({ type: 'li', marker: m[1], text: m[2].trim() }); continue; }
      var next = lines[i + 1], prevBlank = !para.length;
      var looksHeading = prevBlank && wc(l) <= 12 && !/[.!?,;]$/.test(l.trim()) && (next === undefined || !next.trim() || /:$/.test(l.trim())) && /^[\p{Lu}\d]/u.test(l.trim());
      if (looksHeading && (next !== undefined)) { flush(); blocks.push({ type: 'h', text: l.trim() }); continue; }
      para.push(l.trim());
    }
    if (inCode) blocks.push({ type: 'code', text: code.join('\n') });
    flush();
    while (blocks.length && blocks[blocks.length - 1].type === 'blank') blocks.pop();
    return blocks;
  }
  function joinBlocks(blocks) {
    var out = [], prev = null;
    blocks.forEach(function (b) {
      if (b.type === 'blank') { out.push(''); prev = b; return; }
      var line = b.type === 'li' ? b.marker + b.text : b.text;
      if (prev && prev.type !== 'blank' && !(prev.type === 'li' && b.type === 'li') && !(prev.type === 'table' && b.type === 'table')) out.push('');
      out.push(line); prev = b;
    });
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // ------------------------------------------------------------------------------------------ sentences
  var ABBR = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|Inc|Ltd|Co|Corp|No|Fig|Vol|pp|approx|Dept|Est|Gen|Gov|Lt|Mt|Rev|Sgt|a\.m|p\.m|U\.S|U\.K|cf|al)\.|\b[A-Z]\.)$/;
  function splitSentences(text) {
    var out = [], cur = '', re = /([.!?…]+["'”’)\]]*)(\s+)/g, last = 0, m;
    while ((m = re.exec(text))) {
      var piece = text.slice(last, m.index + m[1].length), after = text.slice(m.index + m[0].length);
      cur += piece;
      var nextOk = /^[\p{Lu}\d"“'(\[\uE000]/u.test(after) || (/[.!?]["'”’)\]]*$/.test(m[1]) && /^(it|we|they|the|i|this|there|he|she|you|our|my|in|but|so)\b/.test(after));
      if (nextOk && !ABBR.test(cur.trim())) { out.push(cur.trim()); cur = ''; } else cur += m[2];
      last = m.index + m[0].length;
    }
    cur += text.slice(last);
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  // ------------------------------------------------------------------------------------------ rule tables (English)
  // [pattern, replacement, styles?] ; replacement '' deletes; styles limits where a rule applies
  var WORDY = [
    ['in order to', 'to'], ['due to the fact that', 'because'], ['owing to the fact that', 'because'], ['on account of the fact that', 'because'],
    ['in spite of the fact that', 'although'], ['despite the fact that', 'although'], ['at this point in time', 'now'], ['at the present time', 'now'],
    ['in the event that', 'if'], ['for the purpose of', 'for'], ['a large number of', 'many'], ['a significant number of', 'many'], ['a great number of', 'many'],
    ['the vast majority of', 'most'], ['the majority of', 'most'], ['a small number of', 'a few'], ['in close proximity to', 'near'], ['on a daily basis', 'daily'],
    ['on a regular basis', 'regularly'], ['on a weekly basis', 'weekly'], ['on a monthly basis', 'monthly'], ['has the ability to', 'can'], ['have the ability to', 'can'],
    ['is able to', 'can'], ['are able to', 'can'], ['make a decision', 'decide'], ['made a decision', 'decided'], ['making a decision', 'deciding'],
    ['take into consideration', 'consider'], ['takes into consideration', 'considers'], ['give consideration to', 'consider'], ['prior to', 'before'], ['subsequent to', 'after'],
    ['each and every', 'every'], ['first and foremost', 'first'], ['end result', 'result'], ['final outcome', 'outcome'], ['past history', 'history'],
    ['future plans', 'plans'], ['basic fundamentals', 'fundamentals'], ['completely eliminate', 'eliminate'], ['absolutely essential', 'essential'],
    ['whether or not', 'whether'], ['until such time as', 'until'], ['in the near future', 'soon'], ['at all times', 'always'], ['in a timely manner', 'promptly'],
    ['with the exception of', 'except'], ['in the absence of', 'without'], ['is in need of', 'needs'], ['are in need of', 'need'], ['in an effort to', 'to'],
    ['a sufficient amount of', 'enough'], ['an adequate number of', 'enough'], ['along the lines of', 'like'], ['as a means of', 'to'], ['by means of', 'by'],
    ['for the reason that', 'because'], ['in light of the fact that', 'because'], ['it is clear that', 'clearly,'], ['it is evident that', 'clearly,'],
    ['alot', 'a lot'], ['could of', 'could have'], ['should of', 'should have'], ['would of', 'would have'], ['irregardless', 'regardless']
  ];
  var CLICHES = [
    ['it is important to note that', ''], ['it should be noted that', ''], ['it is worth noting that', ''], ['it is worth mentioning that', ''],
    ['it goes without saying that', ''], ['needless to say,', ''], ['it is interesting to note that', ''], ['it must be noted that', ''],
    ["in today's fast-paced world,", 'today,'], ["in today’s fast-paced world,", 'today,'], ["in today's digital age,", 'today,'], ["in today’s digital age,", 'today,'],
    ["in today's world,", 'today,'], ["in today’s world,", 'today,'], ['in the modern era,', 'today,'], ['in this day and age', 'today'],
    ['in the ever-evolving world of', 'in'], ['in the ever-changing landscape of', 'in'], ['in the realm of', 'in'],
    ['plays a crucial role in', 'is central to'], ['plays a vital role in', 'is central to'], ['plays a pivotal role in', 'is central to'], ['plays a key role in', 'is key to'],
    ['play a crucial role in', 'are central to'], ['play a vital role in', 'are central to'], ['play a pivotal role in', 'are central to'],
    ['is a testament to', 'shows'], ['stands as a testament to', 'shows'], ['serves as a reminder that', 'reminds us that'], ['serves as a', 'is a'], ['serves as an', 'is an'],
    ['navigate the complexities of', 'deal with'], ['navigating the complexities of', 'dealing with'], ['delve into', 'look at'], ['delves into', 'looks at'], ['delving into', 'looking at'],
    ['dive deep into', 'explore'], ['dives deep into', 'explores'], ['a myriad of', 'many'], ['myriad of', 'many'], ['a plethora of', 'many'], ['a wide array of', 'a wide range of'],
    ['unlock the potential of', 'make the most of'], ['unlock the full potential of', 'make the most of'], ['embark on a journey', 'start'], ['embarking on a journey', 'starting'],
    ['a rich tapestry of', 'a rich mix of'], ['the digital landscape', 'the digital world'], ['game-changer', 'major change'], ['game changer', 'major change'],
    ['harness the power of', 'use'], ['harnessing the power of', 'using'], ['take it to the next level', 'improve it further'], ['at the end of the day,', 'in the end,'],
    ['when it comes to', 'for'], ['in the world of', 'in'], ['look no further', 'this is the place'], ['seamlessly', 'smoothly'], ['seamless', 'smooth'],
    ['cutting-edge', 'advanced'], ['ever-evolving', 'changing'], ['utilizes', 'uses'], ['utilized', 'used'], ['utilizing', 'using'], ['utilize', 'use'],
    ['utilises', 'uses'], ['utilised', 'used'], ['utilising', 'using'], ['utilise', 'use'], ['utilization', 'use'], ['utilisation', 'use'],
    ['fosters', 'builds'], ['fostering', 'building'], ['foster', 'build'], ['bolsters', 'strengthens'], ['bolster', 'strengthen'], ['paramount', 'essential'],
    ['commence', 'start'], ['commences', 'starts'], ['commenced', 'started'], ['ascertain', 'find out'], ['endeavour to', 'try to'], ['endeavor to', 'try to']
  ];
  var SIMPLE = [
    ['approximately', 'about'], ['assistance', 'help'], ['assist', 'help'], ['assists', 'helps'], ['assisted', 'helped'], ['purchase', 'buy'], ['purchased', 'bought'],
    ['purchases', 'buys'], ['sufficient', 'enough'], ['requires', 'needs'], ['require', 'need'], ['required', 'needed'], ['obtain', 'get'], ['obtained', 'got'],
    ['demonstrates', 'shows'], ['demonstrate', 'show'], ['demonstrated', 'showed'], ['indicates', 'shows'], ['indicate', 'show'], ['objective', 'goal'],
    ['objectives', 'goals'], ['numerous', 'many'], ['additional', 'more'], ['initial', 'first'], ['initially', 'at first'], ['terminate', 'end'], ['terminated', 'ended'],
    ['modify', 'change'], ['modified', 'changed'], ['modification', 'change'], ['inquire', 'ask'], ['regarding', 'about'], ['therefore', 'so'], ['consequently', 'so'],
    ['nevertheless', 'still'], ['subsequently', 'later'], ['frequently', 'often'], ['possess', 'have'], ['possesses', 'has'], ['comprehend', 'understand'],
    ['attempt to', 'try to'], ['attempted to', 'tried to'], ['methodology', 'method'], ['beneficial', 'helpful'], ['individuals', 'people'], ['facilitate', 'help'],
    ['facilitates', 'helps'], ['implement', 'carry out'], ['implemented', 'carried out'], ['optimal', 'best'], ['prioritize', 'put first'], ['prioritise', 'put first'],
    ['endeavour', 'effort'], ['endeavor', 'effort'], ['commencement', 'start'], ['remuneration', 'pay'], ['expenditure', 'spending'], ['component', 'part'],
    ['components', 'parts'], ['substantial', 'large'], ['significant', 'big'], ['robust', 'strong'], ['enhance', 'improve'], ['enhances', 'improves'], ['enhanced', 'improved']
  ];
  var CASUAL = [ // conversational, friendly
    ['individuals', 'people'], ['purchase', 'buy'], ['approximately', 'about'], ['assist you', 'help you'], ['in addition,', 'also,'], ['nevertheless,', 'still,'],
    ['subsequently,', 'later,'], ['regarding', 'about'], ['numerous', 'lots of'], ['obtain', 'get'], ['sufficient', 'enough'], ['inquire', 'ask']
  ];
  var FORMAL = [ // academic, professional
    ['a lot of', 'many'], ['lots of', 'many'], ['kind of', 'somewhat'], ['sort of', 'somewhat'], ['pretty much', 'largely'], ['really ', ''], ['totally ', ''],
    ['get rid of', 'remove'], ['figure out', 'determine'], ['find out', 'discover'], ['look into', 'examine'], ['set up', 'establish'], ['a bit', 'slightly'],
    ['huge', 'substantial'], ['stuff', 'material'], ['things like', 'such as'], ['okay', 'acceptable'], ['ok', 'acceptable'], ['kids', 'children']
  ];
  var INTENSIFIERS = [
    ['very important', 'essential'], ['very big', 'huge'], ['very large', 'huge'], ['very small', 'tiny'], ['very good', 'excellent'], ['very bad', 'poor'],
    ['very difficult', 'hard'], ['very easy', 'simple'], ['very quickly', 'rapidly'], ['very tired', 'exhausted'], ['very clear', 'obvious'], ['very old', 'ancient'],
    ['very often', 'frequently'], ['very hot', 'scorching'], ['very cold', 'freezing'], ['very angry', 'furious'], ['very interesting', 'fascinating'],
    ['very useful', 'invaluable'], ['very common', 'widespread'], ['very different', 'distinct'], ['very similar', 'alike'], ['extremely important', 'critical'],
    ['really important', 'essential'], ['really good', 'excellent']
  ];
  var CONTRACT = [
    ['do not', "don't"], ['does not', "doesn't"], ['did not', "didn't"], ['is not', "isn't"], ['are not', "aren't"], ['was not', "wasn't"], ['were not', "weren't"],
    ['cannot', "can't"], ['can not', "can't"], ['will not', "won't"], ['would not', "wouldn't"], ['should not', "shouldn't"], ['could not', "couldn't"],
    ['have not', "haven't"], ['has not', "hasn't"], ['had not', "hadn't"], ['it is', "it's"], ['that is', "that's"], ['there is', "there's"], ['we are', "we're"],
    ['they are', "they're"], ['you are', "you're"], ['i am', "I'm"], ['we will', "we'll"], ['you will', "you'll"], ['they will', "they'll"], ['i will', "I'll"],
    ['we have', "we've"], ['you have', "you've"], ['they have', "they've"], ['let us', "let's"], ['what is', "what's"], ['who is', "who's"]
  ];
  var MISSPELL = { teh: 'the', recieve: 'receive', recieved: 'received', seperate: 'separate', definately: 'definitely', occured: 'occurred', untill: 'until',
    accomodate: 'accommodate', wich: 'which', becuase: 'because', thier: 'their', beleive: 'believe', goverment: 'government', enviroment: 'environment',
    tommorow: 'tomorrow', tommorrow: 'tomorrow', begining: 'beginning', succesful: 'successful', successfull: 'successful', neccessary: 'necessary',
    necesary: 'necessary', existance: 'existence', occurence: 'occurrence', publically: 'publicly', arguement: 'argument', calender: 'calendar',
    comming: 'coming', familar: 'familiar', freind: 'friend', grammer: 'grammar', noticable: 'noticeable', persue: 'pursue', realy: 'really', wierd: 'weird',
    writting: 'writing', adress: 'address', buisness: 'business', bussiness: 'business', concious: 'conscious', embarass: 'embarrass', excercise: 'exercise',
    foward: 'forward', guarentee: 'guarantee', independant: 'independent', knowlege: 'knowledge', liason: 'liaison', millenium: 'millennium',
    occassion: 'occasion', posession: 'possession', priviledge: 'privilege', recomend: 'recommend', refered: 'referred', relevent: 'relevant',
    responsability: 'responsibility', sucess: 'success', tounge: 'tongue', truely: 'truly', untill_: 'until', dont: "don't", doesnt: "doesn't", didnt: "didn't",
    isnt: "isn't", cant: "can't", couldnt: "couldn't", wouldnt: "wouldn't", shouldnt: "shouldn't", havent: "haven't", wasnt: "wasn't", arent: "aren't", im: "I'm", ive: "I've" };
  var GRAMMAR = [
    [/\btheir is\b/gi, function (m) { return matchCase(m, 'there is'); }], [/\btheir are\b/gi, function (m) { return matchCase(m, 'there are'); }],
    [/\b(it|he|she) are\b/gi, function (m, s) { return s + ' is'; }], [/\b(he|she|it) don't\b/gi, function (m, s) { return s + " doesn't"; }], [/\b(they|we|you) was\b/gi, function (m, s) { return s + ' were'; }],
    [/\bthere is (many|several|lots|a lot of|numerous|two|three|four|five|few)\b/gi, function (m, s) { return matchCase(m, 'there are ') + s; }],
    [/\bthere was (many|several|lots|numerous|two|three|four|five|few)\b/gi, function (m, s) { return matchCase(m, 'there were ') + s; }],
    [/\bless (people|students|customers|items|errors|mistakes|cars|users|employees|books)\b/gi, function (m, s) { return matchCase(m, 'fewer ') + s; }],
    [/\bits a\b/g, "it's a"], [/\bIts a\b/g, "It's a"], [/\bshould of\b/gi, 'should have']
  ];
  var A_EXCEPT = /^(?:uni|use|usu|ura|eu|one|once|ubiq|utili|ufo|uk\b|us\b)/i, AN_EXCEPT = /^(?:hour|honest|honou?r|heir)/i;

  var TRANSITIONS = {
    addition: { re: /^(Moreover|Furthermore|Additionally|In addition|Also|Besides|What's more|On top of that|Plus),\s+/i,
      alt: { natural: ['Also,', 'On top of that,', 'Beyond that,', ''], professional: ['In addition,', 'Beyond this,', 'Also,', ''], conversational: ['Plus,', 'Also,', 'On top of that,', ''],
        academic: ['In addition,', 'Furthermore,', 'Likewise,', 'Further,'], simple: ['Also,', ''], friendly: ['Plus,', 'Also,', 'And there’s more:', ''], creative: ['Better still,', 'Beyond that,', 'On top of that,', ''] } },
    contrast: { re: /^(However|Nevertheless|Nonetheless|On the other hand|That said|Even so|Still|Yet),\s+/i,
      alt: { natural: ['That said,', 'Still,', 'Even so,', 'However,'], professional: ['However,', 'That said,', 'Even so,', 'Nevertheless,'], conversational: ['But', 'Still,', 'That said,', 'Even so,'],
        academic: ['However,', 'Nevertheless,', 'Conversely,', 'Nonetheless,'], simple: ['But', 'Still,'], friendly: ['But', 'Still,', 'That said,'], creative: ['And yet,', 'Still,', 'Even so,', 'That said,'] } },
    result: { re: /^(Therefore|Thus|Consequently|Hence|As a result|Accordingly|So),\s+/i,
      alt: { natural: ['So', 'As a result,', 'Because of this,', 'That means'], professional: ['As a result,', 'Therefore,', 'Consequently,', 'For this reason,'], conversational: ['So', 'Because of that,', 'That means'],
        academic: ['Therefore,', 'Consequently,', 'Thus,', 'Accordingly,'], simple: ['So', 'Because of this,'], friendly: ['So', 'That means'], creative: ['So', 'And so', 'Because of this,'] } },
    conclusion: { re: /^(In conclusion|To conclude|In summary|To sum up|In closing|All in all|Overall|Ultimately),\s+/i,
      alt: { natural: ['Overall,', 'In short,', 'All in all,'], professional: ['In summary,', 'Overall,', 'In short,'], conversational: ['All in all,', 'So, in short,', 'Bottom line:'],
        academic: ['In conclusion,', 'Overall,', 'In summary,'], simple: ['In short,', 'Overall,'], friendly: ['All in all,', 'In short,'], creative: ['In the end,', 'All in all,', 'Taken together,'] } }
  };
  var VARY = { important: ['key', 'significant', 'notable'], significant: ['notable', 'major', 'considerable'], crucial: ['key', 'vital', 'essential'],
    essential: ['vital', 'key', 'necessary'], vital: ['essential', 'key', 'critical'], various: ['different', 'several', 'a range of'], numerous: ['many', 'countless', 'plenty of'],
    effective: ['useful', 'successful', 'powerful'], efficient: ['streamlined', 'economical', 'lean'], innovative: ['inventive', 'fresh', 'original'], comprehensive: ['thorough', 'complete', 'full'],
    ensure: ['make sure', 'guarantee', 'confirm'], ensures: ['makes sure', 'guarantees', 'confirms'], enhance: ['improve', 'strengthen', 'boost'], enhances: ['improves', 'strengthens', 'boosts'],
    improve: ['boost', 'strengthen', 'raise'], improves: ['boosts', 'strengthens', 'raises'], benefits: ['advantages', 'gains', 'upsides'], challenges: ['difficulties', 'obstacles', 'hurdles'],
    approach: ['method', 'strategy', 'way'], crucially: ['importantly', 'above all', 'critically'], significantly: ['considerably', 'markedly', 'substantially'] };
  var FRONTABLE = /^(.{12,}?),?\s+\b(because|when|if|although|though|whenever|unless|after|before|since|while|once)\b\s+(.{8,}?)([.!?])$/i;
  var COMMON_START = /^(The|A|An|This|That|These|Those|It|Its|They|Their|We|Our|You|Your|He|His|She|Her|There|Many|Most|Some|Each|Every|All|Both|In|On|At|For|With|To)\b/;
  var VERBISH = /\b(is|are|was|were|be|been|has|have|had|do|does|did|can|could|will|would|should|may|might|must|shall|[a-z]{3,}ed|[a-z]{3,}s)\b/;

  // ------------------------------------------------------------------------------------------ rule application helpers
  function phraseRules(text, rules, counter, key, opts) {
    var n = 0;
    rules.forEach(function (r) {
      var pat = r[0], rep = r[1];
      var re = new RegExp('(^|[^\\p{L}\\p{N}\'’])(' + esc(pat).replace(/'/g, "['’]") + ')(?=$|[^\\p{L}\\p{N}])', 'giu');
      text = text.replace(re, function (m, pre, hit, off, whole) {
        n++;
        if (rep === '') return pre;
        var atStart = /(^|[.!?]\s+)$/.test(whole.slice(0, off + pre.length));
        var r2 = matchCase(hit, rep);
        if (atStart) r2 = cap(r2);
        if (opts && opts.preserve) words(hit).forEach(function (w) { opts.preserve.add(stem(w)); });
        return pre + r2;
      });
    });
    if (n && counter) counter[key] = (counter[key] || 0) + n;
    return text;
  }
  function tidySentence(s) {
    s = s.replace(/\s{2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/,\s*,/g, ',').replace(/^\s*[,;:]\s*/, '').replace(/([.!?]),/g, '$1').trim();
    s = s.replace(/^((?:\uE000\d+\uE001|["“'(\[])*)(\p{Ll})/u, function (m, pre, c) { return pre + c.toUpperCase(); });
    s = s.replace(/,\s*([.!?])$/, '$1');
    return s;
  }
  function fixGrammar(text, counter) {
    var before = text;
    text = text.replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/([,;:])(?=[\p{L}])/gu, '$1 ').replace(/([!?])\1+/g, '$1').replace(/,{2,}/g, ',').replace(/(?<!\.)\.\.(?!\.)/g, '.');
    text = text.replace(/\b(\p{L}+)\s+\1\b/giu, function (m, w) { return /^(had|that|is|very|so|bye|no|ha)$/i.test(w) ? m : w; });
    text = text.replace(/\bi\b(?![.'’-]\w)/g, 'I');
    text = text.replace(/\b([\p{L}]+)\b/gu, function (w) { var k = w.toLowerCase(); return Object.prototype.hasOwnProperty.call(MISSPELL, k) && !/_/.test(k) ? matchCase(w, MISSPELL[k]) : w; });
    GRAMMAR.forEach(function (g) { text = text.replace(g[0], g[1]); });
    text = text.replace(/\b(a|an)\s+([\p{L}]+)/giu, function (m, art, w) {
      var vowel = /^[aeiou]/i.test(w);
      var want = (vowel && !A_EXCEPT.test(w)) || AN_EXCEPT.test(w) ? 'an' : 'a';
      if (/^[A-Z]{2,}$/.test(w)) return m;
      return art.toLowerCase() === want ? m : matchCase(art, want) + ' ' + w;
    });
    if (text !== before && counter) counter.grammar = (counter.grammar || 0) + 1;
    return text;
  }
  function contractions(text, counter, expand) {
    var n = 0;
    if (expand) {
      var EXP = { "don't": 'do not', "doesn't": 'does not', "didn't": 'did not', "isn't": 'is not', "aren't": 'are not', "wasn't": 'was not', "weren't": 'were not', "can't": 'cannot',
        "won't": 'will not', "wouldn't": 'would not', "shouldn't": 'should not', "couldn't": 'could not', "haven't": 'have not', "hasn't": 'has not', "hadn't": 'had not',
        "it's": 'it is', "that's": 'that is', "there's": 'there is', "we're": 'we are', "they're": 'they are', "you're": 'you are', "i'm": 'I am', "we'll": 'we will',
        "you'll": 'you will', "they'll": 'they will', "i'll": 'I will', "we've": 'we have', "you've": 'you have', "they've": 'they have', "let's": 'let us', "what's": 'what is' };
      text = text.replace(/\b([A-Za-z]+['’](?:t|s|re|m|ll|ve))\b/g, function (w) {
        var k = w.toLowerCase().replace('’', "'"); if (!EXP[k]) return w; n++; return matchCase(w, EXP[k]);
      });
    } else {
      var PARTICIPLE = /^(been|done|seen|got|gotten|made|had|gone|taken|given|said|told|known|found|become|heard|left|lost|met|paid|put|run|sent|shown|written|begun|brought|built|bought|chosen|come|drawn|eaten|fallen|felt|forgotten|grown|held|kept|learnt|meant|read|ridden|risen|sold|spent|stood|thought|understood|won|worn|[a-z]+ed)$/i;
      CONTRACT.forEach(function (r) {
        var re = new RegExp('\\b(' + r[0].replace(' ', '\\s+') + ')\\b(?=\\s+([\\p{L}\\uE000][\\p{L}\\uE000\\d]*))', 'giu');
        text = text.replace(re, function (m, g, next) {
          if (/ have$/i.test(r[0]) && !PARTICIPLE.test(next || '')) return m;   // "you have any questions" stays; "you have seen" -> "you've seen"
          n++; return matchCase(m, r[1]);
        });
      });
    }
    if (n && counter) counter[expand ? 'expanded' : 'contracted'] = (counter[expand ? 'expanded' : 'contracted'] || 0) + n;
    return text;
  }
  function lowerFirstIfCommon(s) { return COMMON_START.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function front(s) {
    var m = FRONTABLE.exec(s);
    if (!m || /^[,;]/.test(m[3]) || /\b(because|when|if)\b/i.test(m[1].slice(0, 12)) || m[3].indexOf(',') >= 0) return null;
    var main = m[1].replace(/,$/, ''), conj = m[2], sub = m[3];
    if (main.indexOf(',') >= 0 || main.indexOf(':') >= 0 || /^(But|And|So|Yet|Or|Also|Plus|Still)\b/.test(main)) return null;
    if (wc(main) < 3 || wc(sub) < 3) return null;
    return cap(conj.toLowerCase()) + ' ' + sub + ', ' + lowerFirstIfCommon(main) + m[4];
  }
  function splitLong(s, maxWords, style) {
    if (wc(s) <= maxWords) return [s];
    var formal = style === 'academic' || style === 'professional';
    var semi = s.indexOf('; ');
    if (semi > 0) { var a = s.slice(0, semi), b = s.slice(semi + 2); if (wc(a) >= 5 && wc(b) >= 5) return [tidySentence(a + '.')].concat(splitLong(tidySentence(cap(b)), maxWords, style)); }
    var re = /,\s+(and|but|so|yet)\s+(?=(?:the|a|an|this|that|these|those|it|they|we|you|he|she|our|their|its|his|her|many|most|some|there|\uE000)\b)/gi, m, best = null;
    var total = wc(s);
    while ((m = re.exec(s))) {
      var left = s.slice(0, m.index), right = s.slice(m.index + m[0].length);
      if (wc(left) >= 6 && wc(right) >= 6 && VERBISH.test(right)) { var bal = Math.abs(wc(left) - total / 2); if (!best || bal < best.bal) best = { left: left, right: right, conj: m[1].toLowerCase(), bal: bal }; }
    }
    if (!best) return [s];
    var lead = best.conj === 'and' ? '' : best.conj === 'but' ? (formal ? 'However, ' : 'But ') : best.conj === 'so' ? (formal ? 'As a result, ' : 'So ') : (formal ? 'Even so, ' : 'Yet ');
    var right2 = lead ? lead + best.right : cap(best.right);
    return [tidySentence(best.left + '.')].concat(splitLong(tidySentence(right2), maxWords, style));
  }

  // ------------------------------------------------------------------------------------------ analysis
  function syllables(w) {
    w = w.toLowerCase().replace(/[^a-z]/g, ''); if (!w) return 0; if (w.length <= 3) return 1;
    w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
    var m = w.match(/[aeiouy]{1,2}/g); return m ? m.length : 1;
  }
  function analyze(text) {
    var clean = String(text || '');
    var w = words(clean), sents = [];
    parseBlocks(clean).forEach(function (b) { if (b.type === 'p' || b.type === 'li') sents = sents.concat(splitSentences(b.text)); });
    var syl = w.reduce(function (a, x) { return a + syllables(x); }, 0);
    var asl = sents.length ? w.length / sents.length : 0, asw = w.length ? syl / w.length : 0;
    var flesch = w.length ? Math.max(0, Math.min(100, 206.835 - 1.015 * asl - 84.6 * asw)) : 0;
    var lc = clean.toLowerCase(), cl = 0;
    CLICHES.forEach(function (r) { var i = 0; while ((i = lc.indexOf(r[0], i)) >= 0) { cl++; i += r[0].length; } });
    var starts = {}, repStart = 0, prev = null, run = 0;
    sents.forEach(function (s) { var f = (s.match(/^[\p{L}]+/u) || [''])[0].toLowerCase(); if (f && f === prev) { run++; if (run >= 2) repStart++; } else run = 0; prev = f; starts[f] = (starts[f] || 0) + 1; });
    var lens = sents.map(wc), mean = asl, sd = lens.length ? Math.sqrt(lens.reduce(function (a, x) { return a + (x - mean) * (x - mean); }, 0) / lens.length) : 0;
    return { words: w.length, characters: clean.length, sentences: sents.length, paragraphs: parseBlocks(clean).filter(function (b) { return b.type === 'p'; }).length,
      avgSentenceLength: Math.round(asl * 10) / 10, sentenceLengthVariation: Math.round(sd * 10) / 10, readability: Math.round(flesch), cliches: cl, repeatedStarters: repStart,
      longSentences: lens.filter(function (x) { return x > 30; }).length, readingLevel: flesch >= 70 ? 'Easy' : flesch >= 50 ? 'Standard' : flesch >= 30 ? 'Difficult' : 'Very difficult' };
  }

  // ------------------------------------------------------------------------------------------ validation
  function validateInput(text, op) {
    if (typeof text !== 'string') return 'Please enter some text.';
    var t = text.trim();
    if (!t) return 'Please enter some text to process.';
    if (t.length > LIMITS.maxChars || wc(t) > LIMITS.maxWords) return 'The text is too long. The limit is ' + LIMITS.maxWords.toLocaleString('en') + ' words (about ' + LIMITS.maxChars.toLocaleString('en') + ' characters) per run. Please split it into parts.';
    if (/[\u0000-\u0008\u000E-\u001F]/.test(t)) return 'The text contains binary or control characters. Please paste plain text.';
    var letters = (t.match(/\p{L}/gu) || []).length;
    if (letters < t.length * 0.4) return 'This does not look like written text (too few letters). Please paste sentences or paragraphs.';
    if (wc(t) < LIMITS.minWordsHumanize) return 'Please enter at least ' + LIMITS.minWordsHumanize + ' words.';
    return null;
  }

  function stem(x) { return x.toLowerCase().replace(/(ing|ed|es|s|ly)$/, ''); }
  function tokenSet(text) { return words(text.toLowerCase()).filter(function (x) { return x.length > 3 && !STOPSETS.en.has(x); }).map(stem); }
  function changeRatio(a, b) {
    var A = words(a.toLowerCase()), B = words(b.toLowerCase());
    if (!A.length) return 0;
    if (A.length * B.length > 4e6) { // large: compare by sentence sets
      var sa = new Set(splitSentences(a).map(function (s) { return s.toLowerCase(); })), sb = splitSentences(b).map(function (s) { return s.toLowerCase(); });
      var same = sb.filter(function (s) { return sa.has(s); }).length; return 1 - same / Math.max(sa.size, sb.length);
    }
    var prev = new Uint16Array(B.length + 1), cur = new Uint16Array(B.length + 1);
    for (var i = 1; i <= A.length; i++) { for (var j = 1; j <= B.length; j++) cur[j] = A[i - 1] === B[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]); var t = prev; prev = cur; cur = t; }
    var lcs = prev[B.length];
    return 1 - (2 * lcs) / (A.length + B.length);
  }
  function entities(text) {
    var nums = (text.match(/\d+(?:[.,:]\d+)*/g) || []);
    var names = [], sents = [];
    parseBlocks(text).forEach(function (b) { if (b.type === 'p' || b.type === 'li') sents = sents.concat(splitSentences(b.text)); else if (b.type === 'h') sents.push(b.text); });
    sents.forEach(function (s) {
      var toks = s.split(/\s+/);
      for (var i = 1; i < toks.length; i++) { var w = toks[i].replace(/^[("“'\[]+|[)"”'\].,;:!?]+$/g, ''); if (/^\p{Lu}[\p{Ll}]{1,}/u.test(w) && !/^(I|I'm|I've|I'll)$/.test(w)) names.push(w.replace(/['’]s$/, '')); }
    });
    return { nums: nums, names: names };
  }
  function repeatedNgrams(text, n, min) {
    var w = words(text.toLowerCase()), c = {}, out = [];
    for (var i = 0; i + n <= w.length; i++) { var g = w.slice(i, i + n).join(' '); c[g] = (c[g] || 0) + 1; }
    Object.keys(c).forEach(function (g) { if (c[g] >= min) out.push(g); });
    return out;
  }
  function structure(blocks) { var s = { h: 0, li: 0, code: 0, table: 0, p: 0 }; blocks.forEach(function (b) { if (s[b.type] !== undefined) s[b.type]++; }); return s; }

  // ------------------------------------------------------------------------------------------ HUMANIZE
  function humanize(text, opt) {
    opt = opt || {};
    var style = STYLES.indexOf(opt.style) >= 0 ? opt.style : 'natural';
    var strength = STRENGTHS.indexOf(opt.strength) >= 0 ? opt.strength : 'medium';
    var err = validateInput(text, 'humanize');
    if (err) return { ok: false, status: 'failed', error: err, text: '', messages: [err] };
    var lang = detectLanguage(text);
    var english = lang.code === 'en';
    var level = { light: 1, medium: 2, strong: 3 }[strength];
    var counter = {}, messages = [], preserve = new Set();
    var blocks = parseBlocks(text);
    var seen = new Set(), rot = 0, recentTransitions = [];

    function transformSentence(s, idx, all) {
      var orig = s;
      s = fixGrammar(s, counter);
      if (english) {
        s = phraseRules(s, WORDY, counter, 'wordy', { preserve: preserve });
        s = phraseRules(s, CLICHES, counter, 'cliches', { preserve: preserve });
        if (level >= 2) {
          if (style === 'simple') s = phraseRules(s, SIMPLE, counter, 'simpler', { preserve: preserve });
          if (style === 'conversational' || style === 'friendly') s = phraseRules(s, CASUAL, counter, 'tone', { preserve: preserve });
          if (style === 'academic' || style === 'professional') s = phraseRules(s, FORMAL, counter, 'tone', { preserve: preserve });
          if (style !== 'academic' && style !== 'professional') s = phraseRules(s, INTENSIFIERS, counter, 'intensifiers', { preserve: preserve });
        }
        if (style === 'academic' || style === 'professional') s = contractions(s, counter, true);
        else if (style === 'conversational' || style === 'friendly' || (level >= 2 && (style === 'natural' || style === 'creative' || style === 'simple'))) s = contractions(s, counter, false);
        // transitions: vary repeated or overused sentence openers
        if (level >= 2) {
          Object.keys(TRANSITIONS).forEach(function (k) {
            var T = TRANSITIONS[k], m = T.re.exec(s);
            if (!m) return;
            var used = m[1].toLowerCase();
            var recentSame = recentTransitions.slice(-5).filter(function (x) { return x.cls === k; }).length;
            var styleSwap = (style === 'conversational' || style === 'friendly' || style === 'simple') && k !== 'conclusion' && /^(moreover|furthermore|additionally|therefore|thus|hence|consequently|nevertheless|nonetheless)$/.test(used);
            var aiTell = /^(moreover|furthermore|additionally|in conclusion)$/.test(used);
            if (recentSame >= 1 || styleSwap || (aiTell && level >= 2)) {
              var lastPick = (recentTransitions.length ? recentTransitions[recentTransitions.length - 1].pick : '') || '';
              var alts = T.alt[style].filter(function (a) { return a.toLowerCase().replace(/,$/, '') !== used && a !== lastPick; });
              if (level < 3) alts = alts.filter(Boolean);
              var pick = alts[rot++ % alts.length] || '';
              // a run of additive openers reads robotic: drop every other one when the style allows it
              if (k === 'addition' && recentSame >= 1 && style !== 'academic' && style !== 'professional' && rot % 2 === 0) pick = '';
              m.pick = pick;
              var rest = s.slice(m[0].length);
              s = pick ? pick + ' ' + (/,$/.test(pick) || /:$/.test(pick) ? rest : lowerFirstIfCommon(rest)) : cap(rest);
              counter.transitions = (counter.transitions || 0) + 1; words(m[1]).forEach(function (w) { preserve.add(stem(w)); });
            }
            recentTransitions.push({ cls: k, idx: idx, pick: m.pick });
          });
        }
      }
      s = fixGrammar(s, counter);
      s = tidySentence(s);
      if (!/[.!?…:]["'”’)\]]*$|\uE001$/.test(s) && wc(s) > 3) { s += '.'; counter.grammar = (counter.grammar || 0) + 1; }
      return s;
    }

    function transformParagraph(ptext, isListItem) {
      var sents = splitSentences(ptext), out = [];
      sents.forEach(function (s, i) {
        var key = s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
        if (!isListItem && key.split(' ').length > 4 && seen.has(key)) { counter.duplicates = (counter.duplicates || 0) + 1; return; }
        seen.add(key);
        out.push(transformSentence(s, i, sents));
      });
      if (english && !isListItem && level >= 2) {
        // repeated sentence openers: reorder a clause to vary rhythm
        for (var i = 2; i < out.length; i++) {
          var f = function (x) { return (x.match(/^[\p{L}]+/u) || [''])[0].toLowerCase(); };
          if (f(out[i]) && f(out[i]) === f(out[i - 1]) && f(out[i]) === f(out[i - 2])) { var fr = front(out[i]); if (fr) { out[i] = fr; counter.reordered = (counter.reordered || 0) + 1; } }
        }
        if (level >= 3 || style === 'creative') {
          for (var k = 0; k < out.length; k++) if (k % 3 === 1) { var fr2 = front(out[k]); if (fr2 && wc(out[k]) > 12) { out[k] = fr2; counter.reordered = (counter.reordered || 0) + 1; } }
        }
        // split long sentences
        var max = style === 'simple' ? 18 : level >= 3 ? 24 : 30;
        var split = [];
        out.forEach(function (s) { var parts = splitLong(s, max, style); if (parts.length > 1) counter.split = (counter.split || 0) + parts.length - 1; split = split.concat(parts); });
        out = split;
        // join very short neighbours (strong, relaxed styles)
        if (level >= 3 && /^(natural|conversational|friendly|creative)$/.test(style)) {
          var joined = [];
          for (var j = 0; j < out.length; j++) {
            var a = out[j], b = out[j + 1];
            if (b && wc(a) <= 7 && wc(b) <= 7 && /\.$/.test(a) && /\.$/.test(b) && /^(It|This|They|That|He|She|We)\b/.test(b) && !/\uE000/.test(a.slice(-3))) {
              var glue = style === 'creative' ? ' — ' : ', and ';
              joined.push(a.slice(0, -1) + glue + b.charAt(0).toLowerCase() + b.slice(1)); j++; counter.joined = (counter.joined || 0) + 1;
            } else joined.push(a);
          }
          out = joined;
        }
      }
      // repeated-word variation within the paragraph
      if (english && level >= 2) {
        var used = {};
        out = out.map(function (s) {
          return s.replace(/\b([A-Za-z]+)\b/g, function (w) {
            var k = w.toLowerCase(); if (!VARY[k]) return w;
            used[k] = (used[k] || 0) + 1;
            if (used[k] < 2) return w;
            counter.varied = (counter.varied || 0) + 1; preserve.add(stem(k));
            return matchCase(w, VARY[k][(used[k] - 2) % VARY[k].length]);
          });
        });
      }
      return out;
    }

    var outBlocks = [];
    blocks.forEach(function (b) {
      if (b.type === 'p' || b.type === 'li') {
        var pr = protect(b.text);
        var sents = transformParagraph(pr.text, b.type === 'li');
        if (!sents.length) return;
        if (b.type === 'li' && !/[.!?]$/.test(b.text.trim())) sents = sents.map(function (s) { return s.replace(/\.$/, ''); });
        var paraTexts = [sents.join(' ')];
        if (b.type === 'p' && english && level >= 3 && sents.length >= 8) {
          var mid = Math.floor(sents.length / 2), cut = -1, PRON = /^(It|This|That|They|These|Those|He|She|Its|Their|His|Her|Such)\b/;
          for (var d = 0; d <= 2 && cut < 0; d++) [mid + d, mid - d].forEach(function (c) { if (cut < 0 && c > 1 && c < sents.length - 1 && (TRANSITIONS.contrast.re.test(sents[c]) || TRANSITIONS.result.re.test(sents[c]) || TRANSITIONS.addition.re.test(sents[c]))) cut = c; });
          for (var d2 = 0; d2 <= 2 && cut < 0; d2++) [mid + d2, mid - d2].forEach(function (c) { if (cut < 0 && c > 1 && c < sents.length - 1 && !PRON.test(sents[c])) cut = c; });
          if (cut < 0) cut = mid;
          paraTexts = [sents.slice(0, cut).join(' '), sents.slice(cut).join(' ')];
          counter.paragraphs = (counter.paragraphs || 0) + 1;
        }
        paraTexts.forEach(function (t, i) {
          if (i > 0) outBlocks.push({ type: 'blank' });
          outBlocks.push({ type: b.type, marker: b.marker, text: restore(t, pr.store), split: i > 0 });
        });
      } else outBlocks.push(b);
    });
    var output = joinBlocks(outBlocks);

    // ---------------------------------------------------------------- quality control
    var checks = [], hardFail = false;
    function check(name, pass, detail, hard) { checks.push({ name: name, pass: !!pass, detail: detail || '' }); if (!pass && hard) hardFail = true; }
    check('Output is not empty', output.trim().length > 0, '', true);
    var eIn = entities(text), eOut = entities(output);
    var outNums = eOut.nums.slice(), missingNums = [];
    eIn.nums.forEach(function (n) { var i = outNums.indexOf(n); if (i >= 0) outNums.splice(i, 1); else missingNums.push(n); });
    var dupRemoved = counter.duplicates || 0;
    check('All numbers, dates and figures kept', missingNums.length === 0 || dupRemoved > 0 && missingNums.every(function (n) { return output.indexOf(n) >= 0; }), missingNums.length ? 'Missing: ' + missingNums.slice(0, 6).join(', ') : '', true);
    var outNameSet = new Set(eOut.names), outLower = output;
    var missingNames = eIn.names.filter(function (n) { return !outNameSet.has(n) && outLower.indexOf(n) < 0; });
    check('Names and proper nouns kept', missingNames.length === 0, missingNames.length ? 'Missing: ' + missingNames.slice(0, 6).join(', ') : '', true);
    var prT = protect(text), pIn = prT.store.map(function (x) { return restore(x, prT.store); }), missingProt = pIn.filter(function (p) { return output.indexOf(p) < 0; });
    check('Links, code, quotes and citations unchanged', missingProt.length === 0, missingProt.length ? 'Changed: ' + missingProt.slice(0, 3).join(' | ') : '', true);
    var sIn = structure(blocks), sOut = structure(parseBlocks(output));
    check('Headings, lists and code blocks preserved', sIn.h === sOut.h && sIn.li === sOut.li && sIn.code === sOut.code && sIn.table === sOut.table,
      'Headings ' + sIn.h + '→' + sOut.h + ', list items ' + sIn.li + '→' + sOut.li, true);
    var incomplete = [];
    parseBlocks(output).forEach(function (b) { if (b.type === 'p') splitSentences(b.text).forEach(function (s) { if (wc(s) > 3 && !/[.!?…:]["'”’)\]]*$/.test(s)) incomplete.push(s.slice(0, 50)); if (/^\p{Ll}/u.test(s)) incomplete.push(s.slice(0, 50)); }); });
    check('Sentences are complete', incomplete.length === 0, incomplete.length ? incomplete.length + ' sentence(s) look incomplete' : '');
    var repIn = new Set(repeatedNgrams(text, 4, 3)), repNew = repeatedNgrams(output, 4, 3).filter(function (g) { return !repIn.has(g); });
    check('No new repeated phrases', repNew.length === 0, repNew.slice(0, 3).join('; '));
    var tin = tokenSet(text), tout = new Set(tokenSet(output));
    var kept = tin.filter(function (t) { return tout.has(t) || preserve.has(t); }).length;
    var keepRatio = tin.length ? kept / tin.length : 1;
    check('Meaning preserved (key content words kept)', keepRatio >= (level >= 3 ? 0.72 : 0.8), Math.round(keepRatio * 100) + '% of key words kept', keepRatio < 0.6);
    var ratio = changeRatio(text, output);
    var minChange = { light: 0, medium: 0.04, strong: 0.08 }[strength];
    var enoughChange = ratio >= minChange;
    check('Rewriting depth matches the chosen strength', enoughChange || level === 1, Math.round(ratio * 100) + '% of the wording changed');

    var status, ok;
    if (hardFail) {
      status = 'failed'; ok = false;
      messages.push('The rewrite did not pass the safety checks, so your original text was kept unchanged. Nothing was lost.');
      output = text;
    } else if (!english) {
      status = 'partial'; ok = true;
      messages.push(lang.code === 'unknown' ? 'The language could not be identified with confidence.' : 'Detected language: ' + lang.name + '.');
      messages.push('Full style rewriting is available for English only. For other languages the engine fixes spacing and punctuation, removes repeated words and duplicate sentences, and keeps your wording otherwise. Summarizing works in all supported languages.');
    } else if (ratio < 0.005) {
      status = 'unchanged'; ok = true;
      messages.push('No safe improvements were found: the text already reads naturally for this style, or it needs creative rewriting that the local engine cannot do reliably. It was returned unchanged.');
    } else if (!enoughChange) {
      status = 'partial'; ok = true;
      messages.push('Only light changes were possible (' + Math.round(ratio * 100) + '% of the wording). The engine only makes changes it can do safely without altering meaning.');
    } else { status = 'success'; ok = true; }

    var labels = { grammar: 'grammar, spelling and punctuation fixes', wordy: 'wordy phrases made concise', cliches: 'robotic or cliché phrases rewritten', simpler: 'complex words simplified',
      tone: 'words adjusted to the ' + style + ' tone', intensifiers: 'weak intensifiers replaced', contracted: 'contractions added for a natural voice', expanded: 'contractions expanded for a formal voice',
      transitions: 'repetitive transitions varied', reordered: 'sentences reordered for rhythm', split: 'long sentences split', joined: 'short sentences joined', varied: 'repeated words varied',
      duplicates: 'duplicate sentences removed', paragraphs: 'long paragraphs divided' };
    var changes = Object.keys(counter).filter(function (k) { return counter[k] && labels[k]; }).map(function (k) { return { type: k, count: counter[k], label: counter[k] + ' ' + labels[k] }; });
    return { ok: ok, status: status, text: output, language: lang, style: style, strength: strength, changes: changes, checks: checks, messages: messages,
      changedPercent: Math.round(ratio * 100), before: analyze(text), after: analyze(output) };
  }

  // ------------------------------------------------------------------------------------------ SUMMARIZE (extractive)
  var CUE = /\b(in conclusion|in summary|overall|key|important|significant|main|primary|results? show|we found|this means|therefore|as a result|the goal|the purpose|crucial|essential|must|should)\b/i;
  function summarize(text, opt) {
    opt = opt || {};
    var length = ['short', 'medium', 'detailed'].indexOf(opt.length) >= 0 ? opt.length : 'medium';
    var format = ['paragraph', 'bullets', 'points', 'takeaways'].indexOf(opt.format) >= 0 ? opt.format : 'paragraph';
    var err = validateInput(text, 'summarize');
    if (err) return { ok: false, status: 'failed', error: err, text: '', messages: [err] };
    var lang = detectLanguage(text), stop = STOPSETS[lang.code] || STOPSETS.en;
    var blocks = parseBlocks(text), sents = [], heads = [];
    blocks.forEach(function (b, bi) {
      if (b.type === 'h') heads.push(b.text);
      if (b.type === 'p' || b.type === 'li') splitSentences(b.text).forEach(function (s, si) { if (wc(s) >= 4) sents.push({ text: s, block: bi, pos: si, li: b.type === 'li' }); });
    });
    if (sents.length < LIMITS.minSentencesSummarize) {
      var e2 = 'This text has only ' + sents.length + ' full sentence' + (sents.length === 1 ? '' : 's') + ', which is too short to summarize meaningfully. Try Humanize instead, or add more text.';
      return { ok: false, status: 'failed', error: e2, text: '', messages: [e2] };
    }
    var N = sents.length, df = {}, tfs = [];
    sents.forEach(function (s) {
      var tf = {}; words(s.text.toLowerCase()).forEach(function (w) { if (w.length < 3 || stop.has(w)) return; var st = w.replace(/(ing|ed|es|s)$/, ''); tf[st] = (tf[st] || 0) + 1; });
      Object.keys(tf).forEach(function (k) { df[k] = (df[k] || 0) + 1; }); tfs.push(tf);
    });
    var vecs = tfs.map(function (tf) { var v = {}, norm = 0; Object.keys(tf).forEach(function (k) { var x = tf[k] * Math.log(1 + N / df[k]); v[k] = x; norm += x * x; }); return { v: v, n: Math.sqrt(norm) || 1 }; });
    function sim(a, b) { var s = 0; Object.keys(a.v).forEach(function (k) { if (b.v[k]) s += a.v[k] * b.v[k]; }); return s / (a.n * b.n); }
    var big = N > 600, S = [];
    if (!big) for (var i = 0; i < N; i++) { S[i] = []; for (var j = 0; j < N; j++) S[i][j] = i === j ? 0 : sim(vecs[i], vecs[j]); }
    var rank = new Array(N).fill(1 / N);
    if (!big) {
      for (var it = 0; it < 30; it++) {
        var nr = new Array(N).fill(0.15 / N);
        for (var a = 0; a < N; a++) { var tot = S[a].reduce(function (x, y) { return x + y; }, 0); if (!tot) continue; for (var b = 0; b < N; b++) if (S[a][b]) nr[b] += 0.85 * rank[a] * S[a][b] / tot; }
        rank = nr;
      }
    }
    var centroid = {}; vecs.forEach(function (v) { Object.keys(v.v).forEach(function (k) { centroid[k] = (centroid[k] || 0) + v.v[k]; }); });
    var cn = Math.sqrt(Object.keys(centroid).reduce(function (x, k) { return x + centroid[k] * centroid[k]; }, 0)) || 1, cvec = { v: centroid, n: cn };
    var maxR = Math.max.apply(null, rank) || 1;
    var scores = sents.map(function (s, k) {
      var len = wc(s.text), lenPen = len < 7 ? 0.6 : len > 45 ? 0.75 : 1;
      var posB = s.pos === 0 ? 0.15 : 0, docPos = k < N * 0.1 ? 0.1 : k > N * 0.9 ? 0.06 : 0;
      return (0.5 * rank[k] / maxR + 0.5 * sim(vecs[k], cvec) + posB + docPos + (CUE.test(s.text) ? 0.08 : 0)) * lenPen;
    });
    var ratioFor = { short: 0.12, medium: 0.25, detailed: 0.4 }[length], minFor = { short: 2, medium: 3, detailed: 5 }[length], maxFor = { short: 5, medium: 10, detailed: 25 }[length];
    var k = Math.max(minFor, Math.min(maxFor, Math.round(N * ratioFor)));
    if (format === 'takeaways') k = Math.max(3, Math.min(k, 7));
    k = Math.min(k, N - 1 >= 2 ? N - 1 : N);
    var chosen = [], cand = scores.map(function (s, i) { return i; }).sort(function (x, y) { return scores[y] - scores[x]; });
    while (chosen.length < k && cand.length) { // MMR: relevance minus redundancy
      var bestI = -1, bestV = -Infinity;
      cand.slice(0, 60).forEach(function (c) { var red = chosen.length ? Math.max.apply(null, chosen.map(function (x) { return sim(vecs[c], vecs[x]); })) : 0; var val = 0.75 * scores[c] - 0.25 * red; if (val > bestV) { bestV = val; bestI = c; } });
      chosen.push(bestI); cand.splice(cand.indexOf(bestI), 1);
    }
    var inOrder = chosen.slice().sort(function (a, b) { return a - b; }), byImportance = chosen.slice();
    function trimMarker(s) { return cap(s.replace(/^(However|Moreover|Furthermore|Additionally|In addition|Also|Therefore|Thus|So|As a result|In conclusion|In summary|Overall|For example|For instance|Finally|First|Second|Third|Lastly),\s+/i, '')); }
    var out;
    if (format === 'paragraph') out = inOrder.map(function (i) { return sents[i].text; }).join(' ');
    else if (format === 'bullets') out = inOrder.map(function (i) { return '• ' + sents[i].text; }).join('\n');
    else if (format === 'points') out = byImportance.map(function (i, n) { return (n + 1) + '. ' + trimMarker(sents[i].text); }).join('\n');
    else out = 'Key takeaways:\n' + byImportance.map(function (i) { return '• ' + trimMarker(sents[i].text); }).join('\n');
    // QC: summary sentences must come from the text; shorter than the input
    var checks = [], src = text.replace(/\s+/g, ' ');
    var lines = out.split('\n').filter(function (l) { return l && l !== 'Key takeaways:'; }).map(function (l) { return l.replace(/^(?:• |\d+\. )/, ''); });
    var pieces = format === 'paragraph' ? inOrder.map(function (i) { return sents[i].text; }) : lines;
    var invented = pieces.filter(function (p) { var core = p.replace(/^\p{Lu}/u, '').slice(0, 60); return src.indexOf(core) < 0; });
    checks.push({ name: 'Every sentence comes from your text (nothing invented)', pass: invented.length === 0, detail: invented.length ? invented.length + ' sentence(s) could not be matched' : '' });
    var inW = wc(text), outW = wc(out);
    checks.push({ name: 'Summary is shorter than the original', pass: outW < inW, detail: outW + ' of ' + inW + ' words (' + Math.round(100 * outW / inW) + '%)' });
    checks.push({ name: 'Summary is not empty', pass: outW > 0, detail: '' });
    checks.push({ name: 'No repeated sentences', pass: new Set(pieces).size === pieces.length, detail: '' });
    var failed = checks.some(function (c) { return !c.pass; });
    var msgs = failed ? ['The summary did not pass the checks, so it was not returned.'] : [];
    if (lang.code !== 'en' && lang.code !== 'unknown') msgs.push('Detected language: ' + lang.name + '. The summary uses your original sentences in that language.');
    return { ok: !failed, status: failed ? 'failed' : 'success', text: failed ? '' : out, language: lang, length: length, format: format, checks: checks, messages: msgs,
      selected: inOrder.length, totalSentences: N, before: analyze(text), after: analyze(failed ? '' : out),
      changes: [{ type: 'summary', count: inOrder.length, label: inOrder.length + ' of ' + N + ' sentences selected (' + Math.round(100 * outW / inW) + '% of the length)' }] };
  }

  // ------------------------------------------------------------------------------------------ combined
  function processText(text, opt) {
    opt = opt || {};
    var op = opt.op || 'humanize';
    if (op === 'humanize') return humanize(text, opt);
    if (op === 'summarize') return summarize(text, opt);
    if (op === 'humanize_summarize') {
      var h = humanize(text, opt);
      if (!h.ok) return h;
      var s = summarize(h.text, opt);
      if (!s.ok) return s;
      s.steps = [{ op: 'humanize', status: h.status, changes: h.changes, checks: h.checks, messages: h.messages }, { op: 'summarize', status: s.status }];
      s.messages = h.messages.concat(s.messages); s.checks = h.checks.concat(s.checks); s.changes = h.changes.concat(s.changes);
      s.before = analyze(text); s.status = h.status === 'success' ? s.status : 'partial'; s.op = op; return s;
    }
    if (op === 'summarize_humanize') {
      var s2 = summarize(text, opt);
      if (!s2.ok) return s2;
      var h2 = humanize(s2.text, opt);
      if (!h2.ok) return h2;
      h2.steps = [{ op: 'summarize', status: s2.status, changes: s2.changes, checks: s2.checks }, { op: 'humanize', status: h2.status }];
      h2.checks = s2.checks.concat(h2.checks); h2.changes = s2.changes.concat(h2.changes); h2.before = analyze(text); h2.op = op; return h2;
    }
    return { ok: false, status: 'failed', error: 'Unknown operation.', text: '', messages: ['Unknown operation.'] };
  }

  // ------------------------------------------------------------------------------------------ word diff for the comparison view
  function diff(a, b) {
    var A = a.split(/(\s+)/), B = b.split(/(\s+)/);
    if (A.length * B.length > 9e6) return [{ t: 'del', v: a }, { t: 'ins', v: b }];
    var n = A.length, m = B.length, dp = new Array(n + 1);
    for (var i = 0; i <= n; i++) dp[i] = new Uint32Array(m + 1);
    for (i = n - 1; i >= 0; i--) for (var j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    var out = []; i = 0; j = 0;
    function push(t, v) { if (out.length && out[out.length - 1].t === t) out[out.length - 1].v += v; else out.push({ t: t, v: v }); }
    while (i < n && j < m) { if (A[i] === B[j]) { push('eq', A[i]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) { push('del', A[i]); i++; } else { push('ins', B[j]); j++; } }
    while (i < n) push('del', A[i++]); while (j < m) push('ins', B[j++]);
    return out;
  }

  var API = { humanize: humanize, summarize: summarize, process: processText, analyze: analyze, detectLanguage: detectLanguage, diff: diff,
    splitSentences: splitSentences, parseBlocks: parseBlocks, LIMITS: LIMITS, STYLES: STYLES, STRENGTHS: STRENGTHS, version: '1.0.0' };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.STHumanizer = API;
})(typeof self !== 'undefined' ? self : this);
