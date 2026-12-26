"""Convert Real-ESRGAN realesr-general(-wdn)-x4v3 (SRVGGNetCompact, BSD-3) to ONNX without PyTorch.
Reads the .pth zip/pickle directly and rebuilds the exact network graph:
conv3x3(3->64)+PReLU, 32 x [conv3x3(64->64)+PReLU], conv3x3(64->48), PixelShuffle(4), + nearest-upsampled input."""
import zipfile, pickle, numpy as np, onnx, sys
from onnx import helper, TensorProto, numpy_helper

def load_pth(path):
    z = zipfile.ZipFile(path); prefix = z.namelist()[0].split('/')[0]
    class Storage:
        def __init__(self, key, dtype): self.key, self.dtype = key, dtype
    def rebuild(storage, offset, size, stride, *a):
        raw = np.frombuffer(z.read(f'{prefix}/data/{storage.key}'), dtype=storage.dtype)
        arr = np.lib.stride_tricks.as_strided(raw[offset:], shape=size, strides=[s * raw.itemsize for s in stride]) if size else raw[offset:offset + 1].reshape(())
        return np.array(arr)
    class U(pickle.Unpickler):
        def find_class(self, mod, name):
            if name == '_rebuild_tensor_v2': return rebuild
            if name == 'OrderedDict': import collections; return collections.OrderedDict
            if name.endswith('Storage'): return {'FloatStorage': np.float32, 'HalfStorage': np.float16, 'LongStorage': np.int64}[name]
            return super().find_class(mod, name)
        def persistent_load(self, pid):
            _, dtype, key, loc, n = pid
            return Storage(key, dtype)
    d = U(z.open(f'{prefix}/data.pkl')).load()
    return d.get('params', d.get('params_ema', d))

def build(sd, out_path):
    keys = sorted({int(k.split('.')[1]) for k in sd}, key=int)
    nodes, inits = [], []
    def init(name, arr): inits.append(numpy_helper.from_array(arr.astype(np.float32), name)); return name
    x = 'input'; i = 0; idx = keys
    cur = x
    for k in idx:
        w = sd[f'body.{k}.weight']
        if w.ndim == 4:   # conv
            b = sd[f'body.{k}.bias']
            out = f'conv{k}'
            nodes.append(helper.make_node('Conv', [cur, init(f'w{k}', w), init(f'b{k}', b)], [out], pads=[1, 1, 1, 1], kernel_shape=[3, 3]))
            cur = out
        else:              # PReLU (num_parameters=64)
            out = f'prelu{k}'
            nodes.append(helper.make_node('PRelu', [cur, init(f'a{k}', w.reshape(-1, 1, 1))], [out]))
            cur = out
    nodes.append(helper.make_node('DepthToSpace', [cur], ['ps'], blocksize=4, mode='CRD'))
    nodes.append(helper.make_node('Resize', ['input', '', init('scales', np.array([1, 1, 4, 4], np.float32))], ['base'], mode='nearest'))
    nodes.append(helper.make_node('Add', ['ps', 'base'], ['output']))
    g = helper.make_graph(nodes, 'realesr_general_x4v3', [helper.make_tensor_value_info('input', TensorProto.FLOAT, [1, 3, 'h', 'w'])],
                          [helper.make_tensor_value_info('output', TensorProto.FLOAT, [1, 3, 'H', 'W'])], inits)
    m = helper.make_model(g, opset_imports=[helper.make_opsetid('', 13)], producer_name='socialtush-esrgan-converter')
    m.ir_version = 8
    onnx.checker.check_model(m); onnx.save(m, out_path)
    return len(nodes)

a = load_pth('realesr-general-x4v3.pth'); b = load_pth('realesr-general-wdn-x4v3.pth')
print('keys', len(a), list(a)[:4], a['body.0.weight'].shape, a['body.1.weight'].shape, a[list(a)[-1]].shape)
print('nodes', build(a, 'esrgan-general-x4v3.onnx'))
# noise reduction like Real-ESRGAN's --denoise_strength: interpolate weights (DNI) between the two official models
mid = {k: 0.5 * a[k] + 0.5 * b[k] for k in a}
build(mid, 'esrgan-general-x4v3-dn50.onnx')
build(b, 'esrgan-general-wdn-x4v3.onnx')
