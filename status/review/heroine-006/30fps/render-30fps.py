#!/usr/bin/env python3
"""Reproduce final review interpolation. Python/numpy/onnxruntime/FFmpeg; supply the verified model and 1080p24 source."""
import argparse,hashlib,subprocess as sp,tempfile
from pathlib import Path
import numpy as np
import onnxruntime as rt
p=argparse.ArgumentParser();p.add_argument('source',type=Path);p.add_argument('model',type=Path);p.add_argument('output',type=Path);p.add_argument('--threads',type=int,default=3);args=p.parse_args()
assert hashlib.sha256(args.model.read_bytes()).hexdigest()=='b210fbec2bdf94dd37eb255b96035c2d2a16dab3576c484822bbe72351b6cf4d'
w,h,pw,ph=540,960,544,960
sopt=rt.SessionOptions();sopt.intra_op_num_threads=args.threads;sopt.inter_op_num_threads=1;sopt.graph_optimization_level=rt.GraphOptimizationLevel.ORT_ENABLE_ALL
s=rt.InferenceSession(str(args.model),sess_options=sopt,providers=['CPUExecutionProvider']);name=s.get_inputs()[0].name
A=np.frombuffer(sp.check_output(['ffmpeg','-v','error','-threads','2','-i',str(args.source),'-vf','scale=540:960:flags=lanczos:in_color_matrix=bt709:out_range=pc,format=rgb24','-f','rawvideo','-pix_fmt','rgb24','-threads','1','-']),dtype=np.uint8).reshape(-1,h,w,3);assert len(A)==121
X,Y=np.meshgrid(np.linspace(-1,1,pw,dtype=np.float32),np.linspace(-1,1,ph,dtype=np.float32));inp=np.zeros((1,11,ph,pw),dtype=np.float32);inp[0,7]=X;inp[0,8]=Y;inp[0,9]=2/(pw-1);inp[0,10]=2/(ph-1)
def infer(i):
 l=(i*4)//5;f=(i*4%5)/5
 if not f:return A[l]
 for k in range(2):inp[0,3*k:3*k+3]=np.pad(A[l+k],((0,0),(0,pw-w),(0,0)),mode='edge').transpose(2,0,1)/255.0
 inp[0,6]=f;out=s.run(None,{name:inp})[0];return np.clip(np.round(out[0,:,:h,:w].transpose(1,2,0)*255),0,255).astype(np.uint8)
with tempfile.TemporaryDirectory() as tmp:
 lossless=Path(tmp)/'interpolated.mkv';cmd=['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','540x960','-r','30','-i','-','-an','-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-color_range','tv','-c:v','ffv1','-threads','2',str(lossless)];proc=sp.Popen(cmd,stdin=sp.PIPE)
 for i in range(151):proc.stdin.write(infer(i).tobytes())
 proc.stdin.close();assert proc.wait()==0
 common=['ffmpeg','-v','error','-y','-i',str(lossless),'-an','-map','0:v:0','-vf','addroi=x=137:y=116:w=304:h=480:qoffset=-0.10','-c:v','libx264','-preset','slow','-tune','grain','-b:v','930k','-maxrate','1000k','-bufsize','2000k','-g','60','-pix_fmt','yuv420p','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-color_range','tv','-threads','2','-passlogfile',str(Path(tmp)/'pass')]
 sp.run(common+['-pass','1','-f','null','/dev/null'],check=True);sp.run(common+['-pass','2','-movflags','+faststart',str(args.output)],check=True)
