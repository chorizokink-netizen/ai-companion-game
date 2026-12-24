#!/usr/bin/env python3
"""Mira R2 review: landmark-registered skin and open-eye restoration from the original portrait.
No generated skin/eye pixels, no invented catchlights or teeth, preserve mouth animation and blinking.
"""
import argparse, pathlib, os, json, math, subprocess as sp
import cv2,numpy as np,mediapipe as mp
from mediapipe.tasks.python import vision,BaseOptions
from scipy.spatial import Delaunay
cv2.setNumThreads(1)
W,H=720,1280
# MediaPipe eye contours, left/right in image coordinates; iris landmarks are deliberately excluded.
EYES=[[33,246,161,160,159,158,157,173,133,155,154,153,145,144,163,7], [362,398,384,385,386,387,388,466,263,249,390,373,374,380,381,382]]
CORNERS=[(33,133,159,145,468),(362,263,386,374,473)]
INNER=[78,191,80,81,82,13,312,311,310,415,308,324,318,402,317,14,87,178,88,95]
MOUTH=[61,185,40,39,37,0,267,269,270,409,291,375,321,405,314,17,84,181,91,146]
OVAL=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
BROWS=[[70,63,105,66,107,55,65,52,53,46],[336,296,334,293,300,285,295,282,283,276]]
# Local face ROI, enough margin for natural movement.
X0,Y0,X1,Y1=170,135,550,610

def smooth(x):
 x=np.clip(x,0.,1.);return x*x*(3-2*x)

def detect(det,img):
 b=det.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=cv2.cvtColor(img,cv2.COLOR_BGR2RGB)))
 if not b.face_landmarks:return None,None
 pts=np.array([(z.x*W-X0,z.y*H-Y0) for z in b.face_landmarks[0]],np.float32)
 blend={x.category_name:x.score for x in b.face_blendshapes[0]}
 return pts,blend

def poly_mask(shape,pts,indices,margin=0,feather=3):
 m=np.zeros(shape,np.uint8);cv2.fillPoly(m,[np.round(pts[indices]).astype(np.int32)],255)
 if margin>0:m=cv2.dilate(m,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(2*margin+1,2*margin+1)))
 elif margin<0:m=cv2.erode(m,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(1-2*margin,1-2*margin)))
 return cv2.GaussianBlur(m.astype(np.float32)/255,(0,0),feather)

def warp_mesh(source,ref_pts,target_pts,tri):
 dst=np.zeros_like(source);coverage=np.zeros(source.shape[:2],np.uint8)
 for ix in tri:
  a=ref_pts[ix];b=target_pts[ix]
  # Skip folded/degenerate triangles rather than introduce phantom features.
  if abs(cv2.contourArea(a))<.6 or abs(cv2.contourArea(b))<.6:continue
  rx,ry,rw,rh=cv2.boundingRect(b);x=max(rx,0);y=max(ry,0);x2=min(rx+rw,source.shape[1]);y2=min(ry+rh,source.shape[0]);w=x2-x;h=y2-y
  if w<=0 or h<=0:continue
  matrix=cv2.getAffineTransform(a,(b-[x,y]).astype(np.float32));warped=cv2.warpAffine(source,matrix,(w,h),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT_101)
  mask=np.zeros((h,w),np.uint8);cv2.fillConvexPoly(mask,np.round(b-[x,y]).astype(np.int32),255)
  dst[y:y2,x:x2][mask>0]=warped[mask>0];coverage[y:y2,x:x2][mask>0]=255
 return dst,coverage

def opening(p,eye):
 a,b,u,l,_=eye;return float(np.linalg.norm(p[u]-p[l])/max(1,np.linalg.norm(p[a]-p[b])))
def irispos(p,eye):
 a,b,_,_,i=eye;v=p[b]-p[a];return float(np.dot(p[i]-p[a],v)/np.dot(v,v))
def eye_roll(p):
 a=(p[33]+p[133])/2;b=(p[362]+p[263])/2;return math.degrees(math.atan2(float(b[1]-a[1]),float(b[0]-a[0])))

def mouth_projection(p):
 a=p[78];b=p[308];v=b-a;length=float(np.linalg.norm(v));u=v/max(1,length);vv=np.array([-u[1],u[0]],np.float32);c=(a+b)*.5;scale=120/max(1,length)
 return np.array([[u[0]*scale,u[1]*scale,80-np.dot(u,c)*scale],[vv[0]*scale,vv[1]*scale,56-np.dot(vv,c)*scale]],np.float32)

def mouth_canonical(roi,p):
 m=mouth_projection(p);q=cv2.transform(p[None,:,:],m)[0];patch=cv2.warpAffine(roi,m,(160,120),flags=cv2.INTER_CUBIC,borderMode=cv2.BORDER_REFLECT_101)
 mask=np.zeros((120,160),np.uint8);cv2.fillPoly(mask,[np.round(q[INNER]).astype(np.int32)],255)
 return patch,mask,m,q

def tooth_bands(patch,mask,q):
 # Locate pixels which actually look like enamel in the already exposed cavity.
 lab=cv2.cvtColor(patch,cv2.COLOR_BGR2LAB).astype(np.float32);l=lab[:,:,0];red=lab[:,:,1]-128
 inside=cv2.erode(mask,np.ones((3,3),np.uint8))>0
 if inside.sum()<12:return [None,None]
 hi=float(np.percentile(l[inside],90));lo=float(np.percentile(l[inside],30));threshold=max(104,lo+16,hi-28)
 # Preserve red tongue and lips; no bright band is created in a dark cavity.
 enamel=(l>threshold)&(red<23)&inside
 ymid=float((q[13,1]+q[14,1])*.5); yy,xx=np.mgrid[:120,:160];res=[]
 for band in [enamel&(yy<=ymid+1),enamel&(yy>ymid+1)]:
  # Drop single-pixel compression speckles without removing real interdental shading.
  m=(band.astype(np.uint8)*255);m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((2,3),np.uint8))
  n,lbl,st,c=cv2.connectedComponentsWithStats(m,8);good=np.zeros_like(m)
  for i in range(1,n):
   if st[i,cv2.CC_STAT_AREA]>=7:good[lbl==i]=255
  if np.count_nonzero(good)<14:res.append(None);continue
  x,y,w,h=cv2.boundingRect(good)
  if w<7 or h<2:res.append(None);continue
  res.append((x,y,w,h,good))
 return res

def donor_teeth(det,donor):
 p,_=detect(det,donor);assert p is not None
 roi=donor[Y0:Y1,X0:X1];patch,mask,m,q=mouth_canonical(roi,p);bands=tooth_bands(patch,mask,q)
 result=[]
 for band in bands:
  if band is None:result.append(None);continue
  x,y,w,h,mm=band;result.append(patch[y:y+h,x:x+w].copy())
 return result

def refine_mouth(roi,result,refwarped,refpts,p,donors):
 shape=roi.shape[:2];a=roi.astype(np.float32);b=refwarped.astype(np.float32)
 outer=poly_mask(shape,p,MOUTH,margin=4,feather=2.2);inner=poly_mask(shape,p,INNER,margin=1,feather=1.15)
 # Reintroduce original lip microtexture and nasolabial/corner texture but not a reference mouth pose.
 surround=poly_mask(shape,p,MOUTH,margin=19,feather=4.5)*(1-inner)
 da=a-cv2.GaussianBlur(a,(0,0),3.0);db=b-cv2.GaussianBlur(b,(0,0),3.0)
 delta=np.clip(db-da,-20,20);rim=(surround*.68+outer*(1-inner)*.16).clip(0,1)
 result=result+delta*rim[:,:,None]
 # Same-identity donor enamel only where source already reveals enamel; no new oral cavity geometry.
 patch,mask,m,q=mouth_canonical(roi,p);bands=tooth_bands(patch,mask,q);changed=patch.astype(np.float32).copy();alpha=np.zeros(mask.shape,np.float32);count=0
 width=np.linalg.norm(p[78]-p[308]);gap=np.linalg.norm(p[13]-p[14]);ratio=gap/max(1,width)
 if ratio<.075:return result,0
 for j,band in enumerate(bands):
  if band is None or donors[j] is None:continue
  x,y,w,h,mm=band
  if h<3 or w<10:continue
  # Fit independent upper/lower source tooth patches to the observed visible field, NOT entire mouth.
  # Warp size tracks the voiced aperture. Avoid large extrapolation at very tiny tooth exposures.
  sample=cv2.resize(donors[j],(w,h),interpolation=cv2.INTER_AREA if w<donors[j].shape[1] else cv2.INTER_CUBIC).astype(np.float32)
  src=patch[y:y+h,x:x+w].astype(np.float32);visible=mm[y:y+h,x:x+w]>0
  if np.count_nonzero(visible)<14:continue
  # Same lighting/pigment; retain the donor's small natural interdental shadows and tooth contours.
  targetmed=np.median(src[visible],axis=0);donormed=np.median(sample.reshape(-1,3),axis=0)
  sample=np.clip(sample+np.clip(targetmed-donormed,-26,20),0,255)
  # Exact source visibility remains; feather only into immediately adjacent tooth contact shadow.
  local=cv2.GaussianBlur(cv2.dilate(mm,np.ones((2,2),np.uint8)).astype(np.float32)/255,(0,0),.7)[y:y+h,x:x+w]
  local*=mask[y:y+h,x:x+w].astype(np.float32)/255
  # Guard against painting teeth over a true dark oral cavity or pink tongue.
  lab=cv2.cvtColor(patch[y:y+h,x:x+w],cv2.COLOR_BGR2LAB).astype(np.float32);local*=smooth((lab[:,:,0]-75)/30)*smooth((33-(lab[:,:,1]-128))/12)
  gate=float(smooth((ratio-.06)/.065)*smooth((h-2)/3)*smooth((np.count_nonzero(visible)-14)/22));wt=(.96*local*gate).clip(0,.94);changed[y:y+h,x:x+w]=src*(1-wt[:,:,None])+sample*wt[:,:,None];alpha[y:y+h,x:x+w]=np.maximum(alpha[y:y+h,x:x+w],wt);count+=1
 # Visible red tissue: only recover present low-amplitude texture, no painted tongue shape.
 lab=cv2.cvtColor(patch,cv2.COLOR_BGR2LAB).astype(np.float32);yy,xx=np.mgrid[:120,:160];lower=(yy>(q[13,1]+q[14,1])*.5+.5)&(yy<q[14,1]-1.5)
 tissue_mask=(cv2.erode(mask,np.ones((3,3),np.uint8))>0)&lower&(lab[:,:,1]>143)&(lab[:,:,0]>45)&(lab[:,:,0]<143)&(alpha<.2)
 if np.any(tissue_mask):
  tm=cv2.GaussianBlur(tissue_mask.astype(np.float32),(0,0),.8)*.38
  high=patch.astype(np.float32)-cv2.GaussianBlur(patch.astype(np.float32),(0,0),1.2)
  changed+=np.clip(high,-9,9)*tm[:,:,None]
 if count or np.any(tissue_mask):
  inv=cv2.invertAffineTransform(m);change=(changed-patch.astype(np.float32));back=cv2.warpAffine(change,inv,(shape[1],shape[0]),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT)
  result=result+back
 return result,count

def mapped_iris(refp,p,eye):
 # Map reference pupil position along the current lid axis; central aim stays modest and preserves asymmetry.
 a,b,_,_,_=eye;v=p[b]-p[a];rel=irispos(refp,eye);target=p[a]+rel*v
 # reference pupil has a vertical offset which must follow the actual upper/lower lids.
 refa,refb,u,l,idx=eye;rv=refp[refb]-refp[refa];rvn=np.array([-rv[1],rv[0]])/np.linalg.norm(rv);vn=np.array([-v[1],v[0]])/np.linalg.norm(v)
 dy=np.dot(refp[idx]-(refp[refa]+rel*rv),rvn);target=target+vn*dy*np.linalg.norm(v)/np.linalg.norm(rv)
 desired=.5+(.22*(irispos(p,eye)-.5))
 delta=(desired-rel)*v
 norm=np.linalg.norm(delta)
 if norm>2.65:delta*=2.65/norm
 return target,delta

def center_eye(src,p,refp,eye,gate):
 at,delta=mapped_iris(refp,p,eye);delta*=gate
 yy,xx=np.mgrid[:src.shape[0],:src.shape[1]].astype(np.float32)
 d=np.sqrt((xx-at[0])**2+(yy-at[1])**2)
 w=smooth((15-d)/8)
 return cv2.remap(src,xx-delta[0]*w,yy-delta[1]*w,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT_101),float(np.linalg.norm(delta))

def init(ref,det):
 pts,bl=detect(det,ref);assert pts is not None
 tri=Delaunay(pts[:468]).simplices
 return ref[Y0:Y1,X0:X1],pts,tri,bl

def restore(frame,p,blend,ref,donors):
 r,refp,tri,refblend=ref;roi=frame[Y0:Y1,X0:X1];shape=roi.shape[:2]
 # Build the reference mesh aligned to the current face. Eyes follow eye contours, not the current
 # iris landmarks, so original optical iris/catchlights remain in camera-oriented reference position.
 src,cov=warp_mesh(r,refp,p,tri)
 a=roi.astype(np.float32);b=src.astype(np.float32)
 face=poly_mask(shape,p,OVAL,margin=-5,feather=5)*smooth(cv2.distanceTransform(cov,cv2.DIST_L2,3)/4)
 # Mouth and the mobile nostril region stay unchanged; eyelids have a separate dynamic gate.
 mouth=poly_mask(shape,p,MOUTH,margin=10,feather=4)
 skin=face*(1-mouth)
 for e in EYES:skin*=1-poly_mask(shape,p,e,margin=6,feather=4)
 for e in BROWS:skin*=1-poly_mask(shape,p,e,margin=4,feather=3)
 # Preserve phone light at large scales, recover genuine small-scale texture and pigmentation
 # from original same-identity portrait. Restrict changes to skin, bounded endpoints.
 alo=cv2.GaussianBlur(a,(0,0),4.8);blo=cv2.GaussianBlur(b,(0,0),4.8)
 high=np.clip((b-blo)-(a-alo),-35,35)
 amid=cv2.GaussianBlur(a,(0,0),14);bmid=cv2.GaussianBlur(b,(0,0),14)
 mid=np.clip((blo-bmid)-(alo-amid),-15,15)
 # A gentle color adaptation only, not a beauty filter or directional fake lighting.
 colour=np.clip((bmid-amid),-14,14)*.23
 confidence=smooth((45-np.max(np.abs(bmid-amid),axis=2))/25)
 sw=(skin*confidence)[:,:,None]
 result=a+sw*(high*.93+mid*.64+colour)
 weights=[];gaze_shifts=[]
 for n,e in enumerate(EYES):
  refopen=opening(refp,CORNERS[n]);op=opening(p,CORNERS[n]);blink=blend['eyeBlinkRight' if n==0 else 'eyeBlinkLeft']
  # Full original eye texture when the source eye is open; reject closed eyes and intentional
  # gaze excursions. Partial blend retains the animated performance and micro-saccades.
  gate=float(smooth((op/refopen-.48)/.42)*smooth((.48-blink)/.30)*smooth((.15-abs(irispos(p,CORNERS[n])-irispos(refp,CORNERS[n])))/.11))
  mask=poly_mask(shape,p,e,margin=1,feather=1.3)*face
  # Match the source eye patch's lighting using the surrounding skin ring only, not iris or sclera.
  ring=poly_mask(shape,p,e,margin=6,feather=1.4)-poly_mask(shape,p,e,margin=2,feather=1.4)
  valid=(ring>.55)&(cov>0)
  correction=np.clip(np.median((a-b)[valid],axis=0),-16,16) if valid.any() else np.zeros(3)
  eye,shift=center_eye(np.clip(b+correction,0,255).astype(np.float32),p,refp,CORNERS[n],gate);gaze_shifts.append(shift)
  ew=(mask*gate*.80)[:,:,None]
  result=result*(1-ew)+eye*ew
  weights.append(gate)
 result,teeth=refine_mouth(roi,result,src,refp,p,donors)
 output=frame.copy();output[Y0:Y1,X0:X1]=np.clip(result,0,255).astype(np.uint8)
 return output,weights,gaze_shifts,teeth

def run(src,portrait,out,model,report,donor_path):
 opt=vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=str(model)),output_face_blendshapes=True)
 stats=[];reference=cv2.imread(str(portrait));assert reference.shape[:2]==(H,W)
 with vision.FaceLandmarker.create_from_options(opt) as d:
  ref=init(reference,d);donors=donor_teeth(d,cv2.imread(str(donor_path)));p=sp.Popen(['ffmpeg','-v','error','-threads','1','-i',str(src),'-map','0:v:0','-f','rawvideo','-pix_fmt','bgr24','-'],stdout=sp.PIPE)
  q=sp.Popen(['ffmpeg','-v','error','-y','-threads','1','-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r','25','-i','-','-map','0:v:0','-c:v','libx264','-preset','fast','-crf','18','-threads','2','-pix_fmt','yuv420p','-movflags','+faststart',str(out)],stdin=sp.PIPE)
  frame=0;lastpts=None
  while True:
   data=p.stdout.read(W*H*3)
   if not data:break
   assert len(data)==W*H*3
   f=np.frombuffer(data,np.uint8).reshape((H,W,3));pts,bl=detect(d,f)
   if pts is None:res=f;gates=[0,0];roll=None;shifts=[0,0];teeth=0;mouth_gap=None;gaze=None
   else:
    # Conservative temporal stabilization of landmark location, not the head or expression.
    if lastpts is not None:pts=pts*.82+lastpts*.18
    lastpts=pts.copy();res,gates,shifts,teeth=restore(f,pts,bl,ref,donors);roll=eye_roll(pts);mouth_gap=float(np.linalg.norm(pts[13]-pts[14])/np.linalg.norm(pts[78]-pts[308]));gaze=[irispos(pts,e) for e in CORNERS]
   q.stdin.write(res.tobytes());stats.append({'frame':frame,'eye_transfer_gates':gates,'head_eye_line_deg':roll,'eye_shift_px':shifts,'tooth_bands_restored':teeth,'mouth_gap_normalized':mouth_gap,'original_iris_rel':gaze});frame+=1
  q.stdin.close();assert p.wait()==0 and q.wait()==0
 report.write_text(json.dumps({'reference':str(portrait.name),'source':str(src.name),'frames':stats},indent=2)+'\n')
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('source',type=pathlib.Path);p.add_argument('portrait',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);p.add_argument('model',type=pathlib.Path);p.add_argument('report',type=pathlib.Path);p.add_argument('donor',type=pathlib.Path);a=p.parse_args();run(a.source,a.portrait,a.output,a.model,a.report,a.donor)
