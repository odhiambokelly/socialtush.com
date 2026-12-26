"""Store IS-Net weights as float16 (Cast back to float32 inside the graph), so the model fits GitHub Pages' 100 MB file limit.
All computation stays float32; only storage precision changes."""
import onnx, numpy as np
from onnx import numpy_helper, helper, TensorProto
m = onnx.load('isnet-general-use.onnx')
g = m.graph; new_inits = []; casts = []
for init in list(g.initializer):
    if init.data_type == TensorProto.FLOAT and np.prod(init.dims) > 256:
        arr = numpy_helper.to_array(init)
        h = numpy_helper.from_array(arr.astype(np.float16), init.name + '__fp16')
        new_inits.append(h)
        casts.append(helper.make_node('Cast', [init.name + '__fp16'], [init.name], to=TensorProto.FLOAT, name='cast_' + init.name))
        g.initializer.remove(init)
g.initializer.extend(new_inits)
nodes = list(g.node); del g.node[:]; g.node.extend(casts + nodes)
onnx.checker.check_model(m)
onnx.save(m, 'isnet-general-use-fp16w.onnx')
print('casts', len(casts))
