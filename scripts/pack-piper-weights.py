"""Pack the upstream medium checkpoint as per-output-channel int8 weights.
Run with onnx==1.23.2 and numpy==2.5.0 or later, passing source and destination.
ORT folds each DequantizeLinear into float32 weights at session creation. This
changes the shipped download size, not the graph's float inference activations.
"""
import sys
import numpy as np
import onnx
from onnx import helper, numpy_helper, TensorProto
m=onnx.load(sys.argv[1])
print('IR',m.ir_version,[(a.domain,a.version) for a in m.opset_import])
g=m.graph
uses={}
for n in g.node:
 for i,inp in enumerate(n.input): uses.setdefault(inp,[]).append((n.op_type,i))
packed=[]
for w in list(g.initializer):
 if w.data_type!=TensorProto.FLOAT or np.prod(w.dims)<4096 or not w.name in uses: continue
 # Compress only learned affine kernels, not normalization or embeddings.
 if not all(i==1 and op in ['Conv','ConvTranspose','MatMul','Gemm'] for op,i in uses[w.name]): continue
 a=numpy_helper.to_array(w)
 typ=uses[w.name][0][0]
 if len(a.shape)<2:continue
 axis=1 if typ in ('ConvTranspose','MatMul') else 0
 reduction=tuple(i for i in range(a.ndim) if i!=axis)
 sc=np.maximum(np.max(np.abs(a),axis=reduction)/127,1e-10).astype(np.float32)
 shape=[1]*a.ndim;shape[axis]=-1
 q=np.rint(a/sc.reshape(shape)).clip(-127,127).astype(np.int8)
 g.initializer.remove(w)
 g.initializer.extend([numpy_helper.from_array(q,w.name+'.q'),numpy_helper.from_array(sc,w.name+'.scale'),numpy_helper.from_array(np.zeros_like(sc,dtype=np.int8),w.name+'.zero')])
 packed.append(helper.make_node('DequantizeLinear',[w.name+'.q',w.name+'.scale',w.name+'.zero'],[w.name],axis=axis,name=w.name+'.dequant'))
nodes=list(g.node); del g.node[:]; g.node.extend(packed+nodes)
onnx.checker.check_model(m)
onnx.save(m,sys.argv[2])
print(len(packed))
