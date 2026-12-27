/* SocialTush AI Ad Studio: versioned platform requirements.
 * These are technical guidance values taken from each platform's public ad specifications and help pages.
 * Administrators can publish a newer version from the Control Centre (stored in Supabase table adstudio_config);
 * the page loads that override when available and falls back to this built-in version. */
(function (root) {
  'use strict';
  var RULES = {
    version: '2026.12-2',
    updated: '2026-12-27',
    note: 'Character guidance follows each platform\u2019s published ad specs. Platforms change these; review them before each campaign.',
    platforms: {
      // Google Ads responsive search ads (support.google.com/google-ads/answer/7684791): headlines up to 30 characters
      // (3 to 15), descriptions up to 90 (2 to 4), two display-URL path fields up to 15. Editorial policy: no
      // exclamation mark in headlines, no repeated or gimmicky punctuation or capitals.
      google: { name: 'Google Ads (Search)', fields: { headlines: { max: 30, rec: 30, label: 'Headlines', list: { min: 3, max: 15 } }, descriptions: { max: 90, rec: 90, label: 'Descriptions', list: { min: 2, max: 4 } }, path1: { max: 15, rec: 15, label: 'Display path 1' }, path2: { max: 15, rec: 15, label: 'Display path 2' } },
        ratios: ['1:1', '16:9'], hashtags: { rec: 0, max: 0 }, links: true, emoji: false, noExclaimIn: ['headlines'], promptLengths: { HOOK: 30, PRIMARY: 90, HEADLINE: 30, DESCRIPTION: 90 },
        style: 'Responsive search ad: Google mixes the headlines and descriptions, so each must make sense on its own. Use the words people search for. No exclamation marks in headlines.',
        ctas: ['Get a quote', 'Shop now', 'Book now', 'Contact us', 'Learn more', 'Sign up'] },
      facebook: { name: 'Facebook', fields: { primary: { max: 2200, rec: 125, label: 'Primary text' }, headline: { max: 255, rec: 40, label: 'Headline' }, description: { max: 255, rec: 30, label: 'Description' } },
        ratios: ['1:1', '4:5', '9:16', '16:9'], hashtags: { rec: 3, max: 30 }, links: true, emoji: true,
        style: 'Feed ad: the first 125 characters show before "See more". Lead with the hook, then benefits, then one clear call to action. Headline sits under the image.',
        ctas: ['Shop now', 'Learn more', 'Sign up', 'Contact us', 'Send WhatsApp message', 'Get offer', 'Book now', 'Download'] },
      instagram: { name: 'Instagram', fields: { primary: { max: 2200, rec: 125, label: 'Caption' }, headline: { max: 40, rec: 40, label: 'Headline' } },
        ratios: ['1:1', '4:5', '9:16'], hashtags: { rec: 5, max: 30 }, links: false, emoji: true,
        style: 'Visual-first. Caption opens with a short hook (shown before "more"), uses line breaks and a few emojis, and ends with hashtags. Links in captions are not clickable.',
        ctas: ['Shop now', 'Learn more', 'Send message', 'Book now', 'Sign up'] },
      tiktok: { name: 'TikTok', fields: { primary: { max: 100, rec: 80, label: 'Ad text' }, script: { max: 900, rec: 450, label: 'Video script (15\u201330 s)' } },
        ratios: ['9:16'], hashtags: { rec: 3, max: 5 }, links: false, emoji: true,
        style: 'Short native video. Ad text up to 100 characters (no emojis in ad text for some placements). Hook in the first 2 seconds, casual first-person voice, show the product in use.',
        ctas: ['Shop now', 'Learn more', 'Download', 'Sign up', 'Contact us'] },
      youtube: { name: 'YouTube', fields: { headline: { max: 30, rec: 30, label: 'Headline' }, long_headline: { max: 90, rec: 90, label: 'Long headline' }, description: { max: 90, rec: 90, label: 'Description' }, script: { max: 900, rec: 600, label: 'Video script (15\u201330 s)' } },
        ratios: ['16:9', '9:16', '1:1'], hashtags: { rec: 3, max: 15 }, links: true, emoji: false,
        style: 'Video ads: hook and brand in the first 5 seconds (before Skip). Headlines are short and keyword-led.',
        ctas: ['Shop now', 'Learn more', 'Sign up', 'Book now', 'Get quote'] },
      linkedin: { name: 'LinkedIn', fields: { primary: { max: 600, rec: 150, label: 'Introductory text' }, headline: { max: 200, rec: 70, label: 'Headline' }, description: { max: 100, rec: 100, label: 'Description' } },
        ratios: ['1:1', '16:9', '4:5'], hashtags: { rec: 3, max: 5 }, links: true, emoji: false,
        style: 'Professional and benefit-led for decision makers. Text over 150 characters is cut off on desktop. No slang; few or no emojis.',
        ctas: ['Learn more', 'Register', 'Request demo', 'Sign up', 'Download', 'Contact us'] },
      x: { name: 'X (Twitter)', fields: { primary: { max: 280, rec: 240, label: 'Post text' }, headline: { max: 70, rec: 70, label: 'Website card headline' } },
        ratios: ['1:1', '16:9'], hashtags: { rec: 2, max: 2 }, links: true, emoji: true,
        style: 'One idea, conversational, 280 characters including link and hashtags. One or two hashtags at most.',
        ctas: ['Shop now', 'Learn more', 'Sign up', 'Book now'] },
      pinterest: { name: 'Pinterest', fields: { headline: { max: 100, rec: 40, label: 'Pin title' }, description: { max: 500, rec: 100, label: 'Pin description' } },
        ratios: ['2:3', '1:1', '9:16'], hashtags: { rec: 0, max: 20 }, links: true, emoji: false,
        style: 'Discovery and search driven: keyword-rich title and description, aspirational idea-led copy. 2:3 vertical images perform as native pins.',
        ctas: ['Shop', 'Learn more', 'Visit site', 'Sign up'] },
      snapchat: { name: 'Snapchat', fields: { headline: { max: 34, rec: 34, label: 'Headline' }, brand: { max: 25, rec: 25, label: 'Brand name' }, script: { max: 450, rec: 300, label: 'Snap ad script (3\u201310 s)' } },
        ratios: ['9:16'], hashtags: { rec: 0, max: 0 }, links: true, emoji: true,
        style: 'Full-screen vertical, very short and playful. Brand name up to 25 characters, headline up to 34. Say the offer in the first second.',
        ctas: ['Shop now', 'More', 'Install now', 'Sign up', 'Order now'] },
      threads: { name: 'Threads', fields: { primary: { max: 500, rec: 300, label: 'Post text' } },
        ratios: ['1:1', '4:5', '9:16'], hashtags: { rec: 1, max: 1 }, links: true, emoji: true,
        style: 'Conversational, community tone, up to 500 characters. Threads supports one topic tag per post.',
        ctas: ['Learn more', 'Shop now', 'Sign up'] },
      whatsapp: { name: 'WhatsApp Business', fields: { primary: { max: 1024, rec: 300, label: 'Message' }, header: { max: 60, rec: 60, label: 'Header' }, footer: { max: 60, rec: 60, label: 'Footer' } },
        ratios: ['1:1', '16:9'], hashtags: { rec: 0, max: 0 }, links: true, emoji: true,
        style: 'Direct, personal message to people who opted in. Template header up to 60 characters, body up to 1,024, footer up to 60. Offer and reply option clear. Include an opt-out line for marketing messages.',
        ctas: ['Reply to order', 'Call us', 'Visit website', 'Send message'], disclosure: 'optout' },
      telegram: { name: 'Telegram', fields: { primary: { max: 160, rec: 160, label: 'Sponsored message' }, post: { max: 1024, rec: 600, label: 'Channel post' } },
        ratios: ['1:1', '16:9'], hashtags: { rec: 2, max: 5 }, links: true, emoji: true,
        style: 'Telegram Ads sponsored messages are text-only up to 160 characters with one link. Channel posts can be longer with formatting.',
        ctas: ['Join channel', 'Learn more', 'Shop now', 'Start bot'] }
    },
    // Claims that need proof or are restricted on most ad platforms. Checked case-insensitively.
    risk: {
      guarantees: ['guaranteed', 'guarantee', '100%', 'risk-free', 'risk free', 'no risk', 'money back', 'cure', 'cures', 'miracle', 'instant results', 'overnight', 'lose weight fast', 'get rich', 'double your money', 'passive income', 'best in the world', '#1', 'number one', 'number 1', 'clinically proven', 'doctor recommended', 'scientifically proven', 'free forever'],
      personal: ['are you overweight', 'are you depressed', 'your debt', 'your bad credit', 'are you single', 'your disability', 'your religion', 'your race'],
      restricted: { 'financial / crypto': ['crypto', 'bitcoin', 'forex', 'trading signals', 'investment returns', 'loan', 'credit card', 'binary option'], 'health / medical': ['weight loss', 'diet pill', 'supplement', 'prescription', 'treatment', 'medical', 'pharmacy'], 'alcohol': ['beer', 'wine', 'vodka', 'whisky', 'alcohol', 'liquor'], 'gambling': ['betting', 'casino', 'jackpot', 'sportsbook', 'lottery'], 'dating': ['dating', 'singles', 'hookup'], 'streaming rights': ['iptv', 'live channels', 'premium channels', 'pay-per-view'] },
      prohibited: ['weapons for sale', 'firearm', 'ammunition', 'explosive', 'counterfeit', 'replica designer', 'fake id', 'hack account', 'spyware', 'tobacco', 'vape', 'cannabis', 'cocaine', 'escort']
    }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = RULES; else root.ST_AD_RULES = RULES;
})(typeof self !== 'undefined' ? self : this);
