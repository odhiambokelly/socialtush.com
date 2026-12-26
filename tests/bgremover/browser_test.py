"""End-to-end test of the AI Background Remover in Chromium with real photos; masks compared with the Python reference run of the same model."""
import sys, numpy as np, onnxruntime as ort, time
from PIL import Image
from playwright.sync_api import sync_playwright
sys.path.insert(0, '/home/claude/socialtush.com/tests/bgremover')
import bg_reference as R
IMG = '/home/claude/socialtush.com/tests/bgremover/images/'
MODEL = '/home/claude/bg/isnet-general-use-fp16w.onnx'
R.CFG['m'] = R.CFG['isnet-general-use']; REF = ort.InferenceSession(MODEL)
res = []; errs = []
def check(n, c, x=''): res.append(bool(c)); print(('PASS ' if c else 'FAIL ') + n, '' if c else x, flush=True)
def wait_done(pg, t=400000): pg.wait_for_function("/ ok| bad| warn/.test(document.querySelector('#bg-status').className)", timeout=t)
def dl(pg):
    pg.wait_for_timeout(300); pg.wait_for_function("!document.getElementById('bg-download').hasAttribute('aria-disabled')", timeout=20000)
    with pg.expect_download() as d: pg.click('#bg-download')
    return Image.open(d.value.path()), d.value.suggested_filename
def iou(a, b): a = a > 127; b = b > 127; return (a & b).sum() / max((a | b).sum(), 1)
with sync_playwright() as p:
    br = p.chromium.launch()
    ctx = br.new_context(viewport={'width': 1366, 'height': 900}, accept_downloads=True)
    ctx.route(lambda u: not u.startswith('http://localhost'), lambda r, q=None: r.abort())
    pg = ctx.new_page(); pg.on('pageerror', lambda e: (errs.append(str(e)), print('   JSERR at', len(res), getattr(e, 'stack', ''))))
    net = []; pg.on('request', lambda r: net.append((r.method, r.url)))
    pg.goto('http://localhost:8765/ai-background-remover.html', wait_until='domcontentloaded'); pg.wait_for_timeout(800)
    pg.set_input_files('#bg-file', IMG + 'fake.jpg'); pg.wait_for_timeout(500)
    check('rejects a non-image renamed to .jpg', 'not a PNG, JPG or WEBP' in pg.inner_text('#bg-status'))
    pg.set_input_files('#bg-file', IMG + 'food-6000px.jpg'); pg.wait_for_timeout(2500)
    check('rejects images over 4,096 px', '4,096 pixels per side' in pg.inner_text('#bg-status'), pg.inner_text('#bg-status'))
    for name, kind in [('rb-girl-1.jpg', 'portrait'), ('food-product.jpg', 'product'), ('rb-car-2.jpg', 'car'), ('animal.webp', 'animal (WEBP)')]:
        t = time.time(); pg.set_input_files('#bg-file', IMG + name); wait_done(pg); dt = time.time() - t
        st = pg.inner_text('#bg-status')
        check('%s: background removed automatically (%.0fs)' % (kind, dt), 'Background removed' in st, st)
        out, fn = dl(pg); src = Image.open(IMG + name)
        check('%s: transparent PNG at full original resolution' % kind, out.mode == 'RGBA' and out.size == src.size and fn.endswith('-no-background.png'), (out.mode, out.size, fn))
        alpha = np.asarray(out.split()[-1]); ref = np.asarray(R.mask(REF, 'm', src))
        v = iou(alpha, ref)
        check('%s: browser mask matches the Python reference run of IS-Net (IoU %.3f)' % (kind, v), v > 0.95, v)
        cov = (alpha > 127).mean()
        check('%s: real segmentation, not a fake preview (subject %d%%, both transparent and opaque areas)' % (kind, cov * 100), 0.03 < cov < 0.9 and (alpha < 10).mean() > 0.05)
        if kind == 'portrait':
            # subject detail preserved: the original pixels are kept where the subject is
            rgb = np.asarray(out.convert('RGBA'))[..., :3].astype(int); orig = np.asarray(src.convert('RGB')).astype(int); m = alpha > 250
            check('portrait: subject pixels are the untouched originals', np.abs(rgb[m] - orig[m]).mean() < 2)
            pg.check('input[name=bg-bg][value=white]', force=True); o2, f2 = dl(pg)
            a2 = np.asarray(o2.convert('RGB')); corner = a2[:20, :20].reshape(-1, 3).mean(0)
            check('white background replacement', (corner > 245).all(), corner)
            pg.check('input[name=bg-bg][value=color]', force=True); pg.evaluate("const c=document.getElementById('bg-color'); c.value='#ff0000'; c.dispatchEvent(new Event('input'))")
            pg.check('input[name=bg-format][value=jpeg]', force=True); o3, f3 = dl(pg)
            c3 = np.asarray(o3.convert('RGB'))[:20, :20].reshape(-1, 3).mean(0)
            check('custom colour background, saved as JPG', o3.format == 'JPEG' and c3[0] > 200 and c3[1] < 60 and c3[2] < 60 and f3.endswith('.jpg'), (o3.format, c3, f3))
            pg.check('input[name=bg-bg][value=image]', force=True); pg.set_input_files('#bg-bgfile', IMG + 'rb-car-2.jpg'); pg.wait_for_timeout(1500)
            o4, _ = dl(pg); a4 = np.asarray(o4.convert('RGB')).astype(int)
            check('uploaded background image replaces the background', np.abs(a4[:30, :30] - orig[:30, :30]).mean() > 20 and np.abs(a4[m] - orig[m]).mean() < 3)
            pg.check('input[name=bg-bg][value=transparent]', force=True); pg.check('input[name=bg-format][value=jpeg]', force=True); pg.wait_for_timeout(600)
            check('transparent + JPG is saved as PNG with an explanation', 'cannot be transparent' in pg.inner_text('#bg-fmt-note'))
            pg.check('input[name=bg-format][value=png]', force=True)
            pg.check('input[name=bg-edge][value=crisp]', force=True); oc, _ = dl(pg)
            soft_mid = ((alpha > 20) & (alpha < 235)).mean(); ca = np.asarray(oc.split()[-1]); crisp_mid = ((ca > 20) & (ca < 235)).mean()
            check('crisp edges reduce semi-transparent pixels (%.4f -> %.4f)' % (soft_mid, crisp_mid), crisp_mid < soft_mid)
            pg.check('input[name=bg-edge][value=soft]', force=True)
            check('before/after comparison shows the original and the result', pg.locator('#bg-before').get_attribute('src').startswith('blob:') and pg.locator('#bg-after').get_attribute('src').startswith('blob:'))
            check('original preview shown', pg.locator('#bg-preview').get_attribute('src').startswith('blob:'))
    # transparent input keeps its own transparency combined with the mask
    pg.set_input_files('#bg-file', IMG + 'children-alpha.png'); wait_done(pg)
    o5, _ = dl(pg); a_in = np.asarray(Image.open(IMG + 'children-alpha.png').split()[-1]); a_out = np.asarray(o5.split()[-1])
    check('transparent PNG input: original transparency respected', (a_out[a_in == 0] == 0).all())
    ext = [u for m, u in net if m == 'POST']
    check('nothing is uploaded (no POST requests)', not ext, ext[:3])
    m = br.new_context(viewport={'width': 390, 'height': 860}); m.route(lambda u: not u.startswith('http://localhost'), lambda r, q=None: r.abort()); mp = m.new_page()
    mp.goto('http://localhost:8765/ai-background-remover.html', wait_until='domcontentloaded'); mp.wait_for_timeout(600)
    check('mobile 390px: no sideways scrolling', mp.evaluate('document.documentElement.scrollWidth') <= 391)
    pg.screenshot(path='/home/claude/uitest/bg-desktop.png', full_page=True)
    br.close()
check('no JavaScript errors', not errs, errs[:3])
print('%d/%d passed' % (sum(res), len(res)))
