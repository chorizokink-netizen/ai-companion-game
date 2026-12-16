"""Remove only sparse hot Cycles pixels, then apply a native-grid soft filter."""
import bpy,sys,numpy as np
from pathlib import Path
src,dst=map(Path,sys.argv[sys.argv.index('--')+1:][:2])
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
sc.render.engine='CYCLES';sc.cycles.samples=1
bpy.ops.object.camera_add();sc.camera=bpy.context.object
sc.render.threads_mode='FIXED';sc.render.threads=2
src_image=bpy.data.images.load(str(src))
w,h=src_image.size
sc.render.resolution_x=w;sc.render.resolution_y=h;sc.render.resolution_percentage=100
sc.view_settings.view_transform='Standard';sc.view_settings.look='None';sc.view_settings.exposure=0
sc.render.image_settings.file_format='PNG';sc.render.image_settings.color_mode='RGB'
sc.use_nodes=True;nt=sc.node_tree;nd=nt.nodes;nd.clear();ln=nt.links
original=np.empty((h,w,4),dtype=np.float32);src_image.pixels.foreach_get(original.ravel())
raw=original[:,:,:3]
pad=np.pad(raw,((2,2),(2,2),(0,0)),mode='reflect')
out=raw.copy()
hot_count=0
for y in range(0,h,64):
    m=min(64,h-y)
    tiles=np.stack([pad[y+j:y+j+m,i:i+w,:] for j in range(5) for i in range(5)],axis=0)
    ref=np.median(tiles,axis=0)
    d=np.max(raw[y:y+m]-ref,axis=2)
    chroma=(raw[y:y+m, :, 0]-raw[y:y+m, :, 1])-(ref[:,:,0]-ref[:,:,1])
    v=np.clip((np.maximum(d,.72*chroma)-.030)/.086,0,1)
    v=v*v*(3.-2.*v)
    out[y:y+m] += (ref-out[y:y+m])*v[:,:,None]
    hot_count+=int((v>.5).sum())
original[:,:,:3]=out
src_image.pixels.foreach_set(original.ravel());src_image.update()
print(f'Native Cycles hot-sample pixels filtered: {hot_count}/{w*h}')
im=nd.new('CompositorNodeImage');im.image=src_image
blur=nd.new('CompositorNodeBlur');blur.filter_type='GAUSS';blur.use_extended_bounds=False
blur.size_x=blur.size_y=2 if w==390 else 5
output=nd.new('CompositorNodeComposite')
ln.new(im.outputs['Image'],blur.inputs['Image']);ln.new(blur.outputs['Image'],output.inputs['Image'])
sc.render.filepath=str(dst)
bpy.ops.render.render(write_still=True)
