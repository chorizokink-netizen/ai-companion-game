import r3_restore as r
import cv2,numpy as np,mediapipe as mp
from mediapipe.tasks.python import vision,BaseOptions
opt=vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path='face_landmarker.task'),output_face_blendshapes=True)
cap=cv2.VideoCapture('yawn.mp4');best=(-1,None,None)
with vision.FaceLandmarker.create_from_options(opt) as d:
 n=0
 while True:
  ok,a=cap.read()
  if not ok:break
  p,_=r.detect(d,a)
  if p is not None:
   patch,mask,m,q=r.mouth_canonical(a[r.Y0:r.Y1,r.X0:r.X1],p);bands=r.tooth_bands(patch,mask,q)
   scores=[0 if b is None else int((b[-1]>0).sum()) for b in bands]
   score=sum(scores)+min(scores)*2
   if score>best[0]:best=(score,n,a.copy())
  n+=1
cap.release()
assert best[0]>0
cv2.imwrite('mira2-enamel.png',best[2]);print('donor frame',best[1],'score',best[0])
