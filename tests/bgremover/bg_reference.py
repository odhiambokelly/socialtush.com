import numpy as np, onnxruntime as ort, time
from PIL import Image
CFG = {'u2netp': (320, (0.485, 0.456, 0.406), (0.229, 0.224, 0.225)), 'u2net_human_seg': (320, (0.485, 0.456, 0.406), (0.229, 0.224, 0.225)),
       'isnet-general-use': (1024, (0.485, 0.456, 0.406), (1.0, 1.0, 1.0))}
def mask(sess, name, img):
    size, mean, std = CFG[name]
    im = img.convert('RGB').resize((size, size), Image.LANCZOS)
    a = np.asarray(im, np.float32); a = a / max(a.max(), 1e-6)
    a = (a - np.array(mean, np.float32)) / np.array(std, np.float32)
    x = a.transpose(2, 0, 1)[None].astype(np.float32)
    out = sess.run(None, {sess.get_inputs()[0].name: x})[0][0, 0]
    out = (out - out.min()) / max(out.max() - out.min(), 1e-6)
    return Image.fromarray((out * 255).astype(np.uint8)).resize(img.size, Image.LANCZOS)
if __name__ == '__main__':
    import sys
    imgs = ['rb-girl-1.jpg', 'rb-car-1.jpg', 'rb-animal-1.jpg', 'children-alpha.png']
    for name in ['u2netp', 'isnet-general-use', 'u2net_human_seg']:
        s = ort.InferenceSession(name + '.onnx')
        for f in imgs:
            img = Image.open('/home/claude/esr/img/' + f)
            t = time.time(); m = mask(s, name, img); dt = time.time() - t
            info = ''
            if f == 'children-alpha.png':
                gt = np.asarray(img.split()[-1]) > 127; pr = np.asarray(m) > 127
                info = 'IoU vs real alpha %.3f' % ((gt & pr).sum() / (gt | pr).sum())
            rgb = img.convert('RGB'); white = Image.new('RGB', img.size, 'white'); white.paste(rgb, (0, 0), m)
            white.save('out-%s-%s.png' % (name, f.split('.')[0]))
            print(name, f, '%.2fs' % dt, info)
