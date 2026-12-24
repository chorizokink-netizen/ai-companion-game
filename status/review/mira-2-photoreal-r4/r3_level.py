import json,sys,subprocess as sp,statistics,math,pathlib
import numpy as np,cv2
cv2.setNumThreads(1)
W,H=720,1280
src=pathlib.Path(sys.argv[1]);metrics=pathlib.Path(sys.argv[2]);out=pathlib.Path(sys.argv[3]);audio=sys.argv[4] if len(sys.argv)>4 else None
rows=json.loads(metrics.read_text())['frames'];roll=[x['head_eye_line_deg'] for x in rows if x['head_eye_line_deg'] is not None];median=statistics.median(roll)
# A fixed camera-leveling correction, not a head mesh warp. Preserve natural dynamic movement.
angle=0 if abs(median)<.25 else max(-2.5,min(2.5,median*.9));rad=abs(angle)*math.pi/180
scale=max(1.,math.cos(rad)+(H/W)*math.sin(rad),math.cos(rad)+(W/H)*math.sin(rad))+.002 if angle else 1.
tmp=out.with_suffix('.silent.mp4') if audio else out
if angle:
 p=sp.Popen(['ffmpeg','-v','error','-threads','1','-i',str(src),'-map','0:v:0','-f','rawvideo','-pix_fmt','bgr24','-'],stdout=sp.PIPE)
 q=sp.Popen(['ffmpeg','-v','error','-y','-threads','1','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r','25','-i','-','-map','0:v:0','-c:v','libx264','-preset','fast','-crf','17','-threads','2','-pix_fmt','yuv420p','-movflags','+faststart',str(tmp)],stdin=sp.PIPE)
 m=cv2.getRotationMatrix2D((W/2,H/2),angle,scale)
 while True:
  b=p.stdout.read(W*H*3)
  if not b:break
  assert len(b)==W*H*3
  a=np.frombuffer(b,np.uint8).reshape((H,W,3));res=cv2.warpAffine(a,m,(W,H),flags=cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE);q.stdin.write(res.tobytes())
 q.stdin.close();assert p.wait()==0 and q.wait()==0
else:
 import shutil;shutil.copy2(src,tmp)
if audio:
 sp.run(['ffmpeg','-v','error','-y','-i',str(tmp),'-i',audio,'-map','0:v:0','-map','1:a:0','-c','copy','-movflags','+faststart',str(out)],check=True);tmp.unlink()
print(src.name,'source median eye-line roll',round(median,3),'fixed camera correction',round(angle,3),'scale',round(scale,4))
(out.with_suffix('.level.json')).write_text(json.dumps({'source_median_screen_eye_line_deg':median,'camera_rotation_deg':angle,'scale':scale,'not_3d_head_pose_edit':True},indent=2)+'\n')
