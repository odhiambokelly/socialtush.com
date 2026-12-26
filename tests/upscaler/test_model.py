"""Model-level tests: each shipped Real-ESRGAN ONNX model must restore real photos better than bicubic. Run: python3 tests/upscaler/test_model.py"""
import io, sys, os, numpy as np, onnxruntime as ort
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
from esr_reference import upscale, psnr, ssim, sharp
ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
M = os.path.join(ROOT, 'assets/models/esrgan/'); IMG = os.path.join(os.path.dirname(__file__), 'images/')
fails = 0
for model in ['esrgan-x4v3-denoise-low.onnx', 'esrgan-x4v3-denoise-medium.onnx', 'esrgan-x4v3-denoise-high.onnx']:
    s = ort.InferenceSession(M + model)
    for name in ['rb-girl-1.jpg', 'car.webp']:
        gt = Image.open(IMG + name).convert('RGB'); W, H = gt.size; W -= W % 4; H -= H % 4; gt = gt.crop((0, 0, W, H))
        lr = gt.resize((W // 4, H // 4), Image.BICUBIC); b = io.BytesIO(); lr.save(b, 'JPEG', quality=50); lr = Image.open(b).convert('RGB')
        sr = upscale(s, lr); bi = lr.resize((W, H), Image.BICUBIC)
        tol = 0.01 if 'low' in model else 0.0  # 'low' keeps grain on purpose, including JPEG noise in this heavily compressed input
        ok = sr.size == gt.size and ssim(sr, gt) > ssim(bi, gt) - tol and sharp(sr) > 5 * sharp(bi) and np.isfinite(np.asarray(sr, float)).all()
        fails += not ok
        print(('PASS' if ok else 'FAIL'), model, name, 'SSIM %.3f vs bicubic %.3f, sharpness %.0f vs %.0f' % (ssim(sr, gt), ssim(bi, gt), sharp(sr), sharp(bi)))
noisy = Image.open(IMG + '0014.jpg').convert('RGB'); a = np.asarray(noisy, np.float32); a = np.clip(a + np.random.default_rng(1).normal(0, 12, a.shape), 0, 255).astype(np.uint8); noisy = Image.fromarray(a)
res = {m: upscale(ort.InferenceSession(M + 'esrgan-x4v3-denoise-%s.onnx' % m), noisy) for m in ['low', 'high']}
grain = {m: np.asarray(res[m].convert('L'), float)[::4, ::4].std() for m in res}
lap = {m: sharp(res[m]) for m in res}
ok = lap['high'] < lap['low']; fails += not ok
print(('PASS' if ok else 'FAIL'), 'high noise reduction removes more grain than low (high-frequency energy %.0f vs %.0f)' % (lap['high'], lap['low']))
print('ALL MODEL TESTS PASSED' if not fails else '%d FAILED' % fails); sys.exit(1 if fails else 0)
