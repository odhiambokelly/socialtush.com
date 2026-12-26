#!/usr/bin/env python3
"""Cover images for the blog (1200x630, used for cards and social sharing). Usage: python3 tools/build-blog-covers.py"""
import os, sys, math, random
from PIL import Image, ImageDraw, ImageFont, ImageFilter
sys.path.insert(0, os.path.dirname(__file__))
from blog_posts import POSTS, TAGS
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GF = '/usr/share/fonts/truetype/google-fonts/'
W, H = 1200, 630
def serif(size):
    f = ImageFont.truetype(GF + 'Lora-Variable.ttf', size)
    try: f.set_variation_by_name('Bold')
    except Exception: pass
    return f
sans = lambda size: ImageFont.truetype(GF + 'Poppins-Medium.ttf', size)
PALETTES = {'website-health': ((4, 26, 25), (10, 74, 70)), 'ownership': ((12, 20, 34), (28, 52, 82)), 'local-search': ((24, 18, 8), (82, 58, 20)),
            'ten-rules': ((6, 30, 29), (14, 90, 84)), 'email': ((22, 12, 30), (64, 32, 82)), 'deliverability': ((10, 18, 30), (20, 60, 70)), 'live-chat': ((28, 10, 18), (90, 34, 48))}
def motif(d, kind, gold):
    random.seed(kind)
    if kind == 'website-health':   # status bars
        for i in range(30):
            x = 690 + i * 15; h_ = 26
            c = (34, 197, 94, 255) if i not in (11, 22) else (239, 68, 68, 255)
            d.rounded_rectangle([x, 470, x + 10, 470 + h_], 3, fill=c)
        for r in (120, 170, 220): d.ellipse([1010 - r, 200 - r, 1010 + r, 200 + r], outline=(255, 255, 255, 26), width=2)
    elif kind == 'ownership':        # keys / nodes
        pts = [(880, 150), (1040, 230), (960, 380), (1100, 420), (820, 330)]
        for a in pts:
            for b in pts: d.line([a, b], fill=(255, 255, 255, 22), width=2)
        for p in pts: d.ellipse([p[0] - 9, p[1] - 9, p[0] + 9, p[1] + 9], fill=gold)
    elif kind == 'local-search':     # map pin + rings
        cx, cy = 1000, 260
        for r in (60, 120, 180, 240): d.ellipse([cx - r, cy - r * .55, cx + r, cy + r * .55], outline=(255, 255, 255, 30), width=2)
        d.ellipse([cx - 34, cy - 120, cx + 34, cy - 52], fill=gold); d.polygon([(cx - 30, cy - 76), (cx + 30, cy - 76), (cx, cy - 10)], fill=gold)
        d.ellipse([cx - 13, cy - 99, cx + 13, cy - 73], fill=(24, 18, 8, 255))
    elif kind == 'ten-rules':        # big serif 10
        d.text((1150, 300), '10', font=serif(330), fill=(255, 255, 255, 24), anchor='rm')
    elif kind == 'email':            # envelope
        x0, y0, x1, y1 = 860, 140, 1110, 310
        d.rounded_rectangle([x0, y0, x1, y1], 14, outline=gold, width=5); d.line([(x0 + 6, y0 + 8), ((x0 + x1) / 2, y0 + 100), (x1 - 6, y0 + 8)], fill=gold, width=5)
def motif2(d, kind, gold):
    if kind == 'deliverability':     # inbox tray with a check mark
        x0, y0 = 860, 150
        d.rounded_rectangle([x0, y0, x0 + 240, y0 + 170], 16, outline=gold, width=5)
        d.line([(x0, y0 + 100), (x0 + 70, y0 + 100), (x0 + 90, y0 + 130), (x0 + 150, y0 + 130), (x0 + 170, y0 + 100), (x0 + 240, y0 + 100)], fill=gold, width=5)
        d.line([(x0 + 85, y0 + 50), (x0 + 112, y0 + 76), (x0 + 160, y0 + 28)], fill=(34, 197, 94, 255), width=9)
    elif kind == 'live-chat':        # two chat bubbles
        d.rounded_rectangle([830, 140, 1060, 250], 26, fill=(255, 255, 255, 40)); d.polygon([(870, 248), (900, 248), (860, 285)], fill=(255, 255, 255, 40))
        d.rounded_rectangle([930, 280, 1130, 370], 26, fill=gold); d.polygon([(1080, 368), (1110, 368), (1118, 400)], fill=gold)
        for i in range(3): d.ellipse([985 + i * 32, 316, 1001 + i * 32, 332], fill=(28, 10, 18, 255))
def wrap(d, text, font, width):
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if d.textlength(t, font=font) <= width: cur = t
        else: lines.append(cur); cur = w
    lines.append(cur); return lines
gold = (214, 178, 96, 255)
for p in POSTS:
    a, b = PALETTES[p['cover']]
    im = Image.new('RGBA', (W, H))
    px = im.load()
    for yy in range(H):
        for xx in range(0, W, 4):
            t = (xx / W) * .55 + (yy / H) * .45
            c = tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3)) + (255,)
            for k in range(4): px[xx + k, yy] = c
    glow = Image.new('RGBA', (W, H), (0, 0, 0, 0)); gd = ImageDraw.Draw(glow)
    gd.ellipse([700, -260, 1400, 380], fill=(214, 178, 96, 60)); glow = glow.filter(ImageFilter.GaussianBlur(90)); im = Image.alpha_composite(im, glow)
    lay = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(lay)
    motif(d, p['cover'], gold); motif2(d, p['cover'], gold)
    d.rectangle([72, 96, 72 + 56, 100], fill=gold)
    d.text((72, 118), TAGS[p['tag']].upper(), font=sans(24), fill=gold, spacing=4)
    title = p['title'].split('?')[0] + ('?' if '?' in p['title'] else '') if len(p['title']) > 60 else p['title']
    size = 64
    while True:
        f = serif(size); lines = wrap(d, title, f, 700)
        if len(lines) <= 4 or size <= 44: break
        size -= 4
    y = 175
    for ln in lines: d.text((72, y), ln, font=f, fill=(255, 255, 255, 255)); y += int(size * 1.18)
    d.text((72, H - 78), 'SocialTush', font=sans(26), fill=(255, 255, 255, 230))
    d.text((72 + d.textlength('SocialTush', font=sans(26)) + 14, H - 78), '·  socialtush.com/blog', font=sans(22), fill=(255, 255, 255, 140))
    im = Image.alpha_composite(im, lay).convert('RGB')
    im.save(os.path.join(ROOT, 'assets/images/blog', p['slug'] + '.jpg'), quality=86, optimize=False, progressive=True)
    im.resize((600, 315), Image.LANCZOS).save(os.path.join(ROOT, 'assets/images/blog', p['slug'] + '-600.jpg'), quality=84, progressive=True)
print('covers built', len(POSTS))
