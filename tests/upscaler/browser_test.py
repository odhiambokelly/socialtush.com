"""End-to-end test of the AI Image Upscaler in Chromium: real images, real model, output checked against a Python reference run."""
import sys, io, time, numpy as np, onnxruntime as ort
from PIL import Image
from playwright.sync_api import sync_playwright
sys.path.insert(0, '/home/claude/socialtush.com/tests/upscaler')
from esr_reference import upscale, psnr, ssim, sharp
IMG = '/home/claude/socialtush.com/tests/upscaler/images/'
MODEL = '/home/claude/socialtush.com/assets/models/esrgan/'
res = []; errs = []
def check(n, c, x=''): res.append(bool(c)); print(('PASS ' if c else 'FAIL ') + n, '' if c else x, flush=True)
def run(pg, path, scale='2', noise='medium', sharpen='off', fmt='png', timeout=400000):
    pg.set_input_files('#up-file', path); pg.wait_for_timeout(400)
    pg.check('#up-scale-' + scale, force=True); pg.check('input[name=up-noise][value=%s]' % noise, force=True)
    pg.check('input[name=up-sharpen][value=%s]' % sharpen, force=True); pg.check('input[name=up-format][value=%s]' % fmt, force=True)
    t = time.time(); pg.click('#up-go')
    pg.wait_for_function("document.querySelector('#up-status').classList.contains('ok') || document.querySelector('#up-status').classList.contains('bad')", timeout=timeout)
    return time.time() - t
def download(pg):
    with pg.expect_download() as d: pg.click('#up-download')
    return Image.open(d.value.path()), d.value.suggested_filename, d.value
with sync_playwright() as p:
    br = p.chromium.launch(args=['--enable-unsafe-webgpu'])
    ctx = br.new_context(viewport={'width': 1366, 'height': 900}, accept_downloads=True)
    ctx.route(lambda u: not u.startswith('http://localhost'), lambda r, q=None: r.abort())
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    net = []; pg.on('request', lambda r: net.append((r.method, r.url)))
    pg.goto('http://localhost:8765/ai-image-upscaler.html?engine=cpu', wait_until='domcontentloaded')
    pg.wait_for_function("!document.getElementById('up-engine').textContent.includes('Checking')", timeout=15000)
    print('   engine:', pg.inner_text('#up-engine'))
    # invalid inputs
    pg.set_input_files('#up-file', IMG + 'fake.png'); pg.wait_for_timeout(500)
    check('rejects a non-image renamed to .png (checked by content)', 'not a PNG, JPG or WEBP' in pg.inner_text('#up-status'))
    pg.set_input_files('#up-file', IMG + 'too-big.png'); pg.wait_for_timeout(800)
    check('rejects or limits an image too large for this device', pg.is_disabled('#up-go') and ('works up to' in pg.inner_text('#up-plan') or 'largest side' in pg.inner_text('#up-status')), pg.inner_text('#up-plan'))
    # 1) 4x on a real JPEG, compared with the Python reference of the same model
    dt = run(pg, IMG + '0014.jpg', scale='4', noise='medium')
    check('JPEG 4x completes with a real status', 'Done: upscaled 4x' in pg.inner_text('#up-status'), pg.inner_text('#up-status'))
    out, name, _ = download(pg)
    src = Image.open(IMG + '0014.jpg').convert('RGB')
    check('4x output is exactly 4x the size, same aspect ratio', out.size == (src.width * 4, src.height * 4), out.size)
    ref = upscale(ort.InferenceSession(MODEL + 'esrgan-x4v3-denoise-medium.onnx'), src)
    bi = src.resize(out.size, Image.BICUBIC)
    pr = psnr(out.convert('RGB'), ref)
    check('browser result matches the Python reference run of the model (PSNR %.1f dB)' % pr, pr > 38, pr)
    check('AI result is not a plain resize: differs from bicubic and is much sharper (sharpness %.0f vs %.0f)' % (sharp(out), sharp(bi)), psnr(out.convert('RGB'), bi) < 33 and sharp(out) > 3 * sharp(bi))
    check('download name and format', name.endswith('-upscaled-4x.png') and out.format == 'PNG', name)
    check('resolution and file size shown', '716 × 716' in pg.inner_text('#up-result') and 'KB' in pg.inner_text('#up-result'))
    check('before/after slider present with both images', pg.locator('#up-before').get_attribute('src').startswith('blob:') and pg.locator('#up-after').get_attribute('src').startswith('blob:'))
    pg.fill('#up-range', '20'); check('slider moves the divider', pg.evaluate("getComputedStyle(document.getElementById('up-cmp')).getPropertyValue('--pos').trim()") == '20%')
    print('   4x 179x179 took %.1fs' % dt)
    # 2) 2x on a real photo, JPG output, sharpening
    dt = run(pg, IMG + 'rb-girl-1.jpg', scale='2', noise='low', sharpen='light', fmt='jpeg')
    out2, name2, _ = download(pg); s2 = Image.open(IMG + 'rb-girl-1.jpg')
    check('JPEG photo 2x + sharpening, saved as JPG: exact 2x size', out2.size == (s2.width * 2, s2.height * 2) and out2.format == 'JPEG' and name2.endswith('.jpg'), (out2.size, out2.format))
    check('2x result is sharper than a plain bicubic 2x', sharp(out2) > 1.5 * sharp(s2.convert('RGB').resize(out2.size, Image.BICUBIC)))
    print('   2x 600x399 took %.1fs' % dt)
    # 3) WEBP input and WEBP output
    run(pg, IMG + 'car.webp', scale='2', noise='high', fmt='webp')
    out3, name3, _ = download(pg); s3 = Image.open(IMG + 'car.webp')
    check('WEBP input works, saved as WEBP at 2x', out3.size == (s3.width * 2, s3.height * 2) and out3.format == 'WEBP', (out3.size, out3.format))
    # 4) transparent PNG keeps its alpha
    run(pg, IMG + 'children-alpha.png', scale='2')
    out4, _, _ = download(pg); s4 = Image.open(IMG + 'children-alpha.png')
    a_in = np.asarray(s4.split()[-1]); a_out = np.asarray(out4.convert('RGBA').split()[-1])
    check('transparent PNG keeps its transparency', out4.mode == 'RGBA' and (a_out < 10).mean() > 0.5 * (a_in < 10).mean() and (a_in < 10).mean() > 0.01, ((a_in < 10).mean(), (a_out < 10).mean()))
    # 5) greyscale JPEG
    run(pg, IMG + 'wolf_gray.jpg', scale='2')
    check('greyscale JPEG works', 'Done' in pg.inner_text('#up-status'))
    # 6) noise levels really differ
    outs = {}
    for lvl in ['low', 'high']:
        run(pg, IMG + '0014.jpg', scale='2', noise=lvl); outs[lvl] = download(pg)[0].convert('RGB')
    check('noise reduction levels produce different results', psnr(outs['low'], outs['high']) < 40)
    # 7) cancel
    pg.set_input_files('#up-file', IMG + 'rb-girl-1.jpg'); pg.wait_for_timeout(300); pg.check('#up-scale-2', force=True); pg.click('#up-go'); pg.wait_for_timeout(1500); pg.click('#up-cancel')
    pg.wait_for_function("document.querySelector('#up-status').classList.contains('warn')", timeout=60000)
    check('cancel stops processing', 'Cancelled' in pg.inner_text('#up-status'))
    # privacy: no request carried image data off the device
    ext = [u for m, u in net if not u.startswith('http://localhost') and m == 'POST']
    check('nothing is uploaded (no outgoing POST requests)', not ext, ext[:3])
    pg.screenshot(path='/home/claude/uitest/up-desktop.png', full_page=True)
    m = br.new_context(viewport={'width': 390, 'height': 860}); m.route(lambda u: not u.startswith('http://localhost'), lambda r, q=None: r.abort()); mp = m.new_page()
    mp.goto('http://localhost:8765/ai-image-upscaler.html', wait_until='domcontentloaded'); mp.wait_for_timeout(800)
    check('mobile 390px: no sideways scrolling', mp.evaluate('document.documentElement.scrollWidth') <= 391)
    br.close()
check('no JavaScript errors', not errs, errs[:3])
print('%d/%d passed' % (sum(res), len(res)))
