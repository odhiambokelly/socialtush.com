import numpy as np, onnxruntime as ort, io, time, sys
from PIL import Image
def upscale(sess, img, tile=128, pad=10):
    a = np.asarray(img.convert('RGB'), np.float32) / 255.0
    h, w, _ = a.shape; out = np.zeros((h * 4, w * 4, 3), np.float32)
    for y in range(0, h, tile):
        for x in range(0, w, tile):
            y0, x0, y1, x1 = max(0, y - pad), max(0, x - pad), min(h, y + tile + pad), min(w, x + tile + pad)
            t = a[y0:y1, x0:x1].transpose(2, 0, 1)[None]
            r = sess.run(None, {'input': t})[0][0].transpose(1, 2, 0)
            ty, tx = (y - y0) * 4, (x - x0) * 4
            hh, ww = min(tile, h - y) * 4, min(tile, w - x) * 4
            out[y * 4:y * 4 + hh, x * 4:x * 4 + ww] = r[ty:ty + hh, tx:tx + ww]
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8))
def psnr(a, b): m = np.mean((np.asarray(a, np.float64) - np.asarray(b, np.float64)) ** 2); return 10 * np.log10(255 ** 2 / m)
def ssim(a, b):
    x = np.asarray(a.convert('L'), np.float64); y = np.asarray(b.convert('L'), np.float64)
    from numpy.lib.stride_tricks import sliding_window_view as sw
    k = 8; X = sw(x, (k, k))[::4, ::4]; Y = sw(y, (k, k))[::4, ::4]
    mx, my = X.mean((-1, -2)), Y.mean((-1, -2)); vx, vy = X.var((-1, -2)), Y.var((-1, -2)); cxy = ((X - mx[..., None, None]) * (Y - my[..., None, None])).mean((-1, -2))
    c1, c2 = (0.01 * 255) ** 2, (0.03 * 255) ** 2
    return float(np.mean(((2 * mx * my + c1) * (2 * cxy + c2)) / ((mx ** 2 + my ** 2 + c1) * (vx + vy + c2))))
def sharp(img): g = np.asarray(img.convert('L'), np.float64); lap = g[1:-1, 1:-1] * 4 - g[:-2, 1:-1] - g[2:, 1:-1] - g[1:-1, :-2] - g[1:-1, 2:]; return lap.var()
if __name__ == '__main__':
    model = sys.argv[1] if len(sys.argv) > 1 else 'esrgan-x4v3-denoise-high.onnx'
    sess = ort.InferenceSession(model, providers=['CPUExecutionProvider'])
    for name in ['img/rb-animal-1.jpg', 'img/rb-girl-1.jpg', 'img/rb-car-1.jpg', 'img/OST_009.png']:
        gt = Image.open(name).convert('RGB'); W, H = gt.size; W -= W % 4; H -= H % 4; gt = gt.crop((0, 0, W, H))
        lr = gt.resize((W // 4, H // 4), Image.BICUBIC); buf = io.BytesIO(); lr.save(buf, 'JPEG', quality=50); lr = Image.open(buf).convert('RGB')
        t = time.time(); sr = upscale(sess, lr); dt = time.time() - t
        bi = lr.resize((W, H), Image.BICUBIC)
        print(f'{name:22s} {lr.size}->{sr.size} {dt:.2f}s | PSNR ai {psnr(sr, gt):.2f} bicubic {psnr(bi, gt):.2f} | SSIM ai {ssim(sr, gt):.3f} bicubic {ssim(bi, gt):.3f} | sharpness gt {sharp(gt):.0f} ai {sharp(sr):.0f} bicubic {sharp(bi):.0f}')
        if 'animal' in name: sr.save('out-ai.png'); bi.save('out-bicubic.png'); lr.save('out-lr.png'); gt.save('out-gt.png')
