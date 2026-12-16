"""Rebuild the V18 male crop only, from the pinned CC0 humanoid Blender file."""
import json
import math as m
from pathlib import Path
from random import Random
import sys
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

OUT = Path(sys.argv[sys.argv.index('--') + 1])
OUT.mkdir(parents=True, exist_ok=True)
P, T = m.pi, m.tau
TW, TH, NC, NR = 96, 112, 4, 3
W, H = TW * NC, TH * NR
R = Random(88520)
C = Vector((0, -.043, 1.636))

def mix(a, b, t): return a + (b-a)*t
def sm(a,b,x):
    t = np.clip((x-a)/(b-a),0,1) if isinstance(x,np.ndarray) else min(1,max(0,(x-a)/(b-a)))
    return t*t*(3-2*t)
def ga(x,s): return m.exp(-(x/s)**2)
def ang(a): return m.atan2(m.sin(a),m.cos(a))

# The undercoat is sampled from the actual adult skull rather than a sphere.
body = bpy.data.objects['Male_Body']
bvh = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get(), deform=False)
radii = np.zeros((99,181))
def radial(a,t): return Vector((.078*m.sin(a)*m.sin(t),-.108*m.cos(a)*m.sin(t),.114*m.cos(t)))
for i in range(99):
    for j in range(181):
        d = radial(j*T/180,max(.0001,i*.023))
        h,_,_,_ = bvh.ray_cast(C,d.normalized(),.24)
        radii[i,j] = min(1.14,max(.85,(h-C).length/d.length)) if h is not None else 1.
for _ in range(3):
    prev = radii.copy()
    for i in range(1,98):
        for j in range(180):
            med = float(np.median([prev[i-1,j],prev[i+1,j],prev[i,(j-1)%180],prev[i,(j+1)%180]]))
            radii[i,j] = min(med+.024,max(med-.024,prev[i,j]))
    radii[:,180] = radii[:,0]
# Ear/crown hits in a radial ray trace can produce narrow fins.
# Use a broader robust median *only* along the sideburn-on-temple patch
# and only to nudge isolated outward deviations; leave forehead fit exact.
prev = radii.copy()
for i in range(40,78):
    for j in range(180):
        s = abs(ang(T*j/180))
        w=sm(.78,.97,s)*(1-sm(1.48,1.67,s))*sm(.95,1.10,i*.023)*(1-sm(1.50,1.72,i*.023))
        if w>0:
            med=float(np.median([prev[ii,jj%180] for ii in range(i-3,i+4) for jj in range(j-3,j+4)]))
            radii[i,j]=mix(prev[i,j],min(med+.009,prev[i,j]),w)
radii[:,180]=radii[:,0]

def scalp(a,t,lift):
    q = min(97.999,max(.0001,t/.023))
    u = (a%T)*180/T
    i,j = int(q),int(u)
    r = mix(mix(radii[i,j],radii[i+1,j],q-i),mix(radii[i,j+1],radii[i+1,j+1],q-i),u-j)
    d = radial(a,t)
    return C+d*r+d.normalized()*lift

def hairline(a):
    s = abs(ang(a))
    return (1.041+.482*sm(.32,1.44,s)+.39*sm(1.42,2.88,s)
            -.068*ga(s-.65,.27)-.052*ga(s-1.11,.26)+.030*m.sin(6*a+.6)*ga(s,1.5)
            +.022*m.sin(16*a-.2)*ga(s,1.7)+.018*m.sin(27*a+.3))

def strand_template(tile):
    rr=Random(9671+57*tile)
    layer=tile//4
    return [(rr.uniform(.055,.945),rr.uniform(.94,1.07) if layer==0 else rr.uniform(.78,1.035),
             rr.uniform(.0031,.0100),rr.uniform(-.135,.135),rr.uniform(.3,.91),rr.uniform(0,T))
             for _ in range((74,64,45)[layer])]

def fiber(f,v,layer):
    u,e,w,b,shade,ph=f
    return .5+(u-.5)*(1-(.11+.42*layer)*v**1.6)+b*v**2+.005*np.sin(10*v+ph)+.005*np.sin(21*v+ph)

patterns=[strand_template(i) for i in range(NC*NR)]
def atlas():
    pix=np.zeros((H,W,4),dtype=np.float32); nor=np.zeros_like(pix)
    U=(np.arange(TW)+.5)[None,:]/TW
    V=(np.arange(TH)+.5)[:,None]/TH
    for tile,fs in enumerate(patterns):
        L=tile//NC
        q=(slice(L*TH,(L+1)*TH),slice((tile%NC)*TW,(tile%NC+1)*TW))
        den=np.zeros((TH,TW),np.float32); vden=den.copy(); height=den.copy()
        for f in fs:
            _,e,w,_,val,_=f
            taper=1-sm(e-.115,e,V)
            sig=np.exp(-((U-fiber(f,V,L))/(.0018+w*(.57+.43*taper)))**2)*taper
            den+=sig;vden+=sig*val
            height=np.maximum(height,sig*val)
        # Directional fibers and a broad internal light band, avoiding a
        # polished specular helmet. Outer layers are real taper, not clipped rectangles.
        root=sm(.01,.13,V)
        ripple=(.024*np.cos(U*27+tile)+.017*np.sin(U*43-tile*2))
        end=(.991,.982,.966)[L]+ripple
        tip=1-sm(end-(.105,.157,.252)[L],end,V)
        rad=(.482-(.05,.10,.19)[L]*V**1.36)
        edge=sm(0,(.075,.116,.13)[L],rad-np.abs(U-.50-.034*np.sin(V*2.7+tile)*V))
        floor=(.995,.93,.53)[L]*root*tip*edge
        alpha=np.maximum((1-np.exp(-(6.4,4.2,2.8)[L]*den))*root*tip*edge,floor)
        shade=(vden/(den+.08))
        low=(.42,.49,.43)[L]
        br=np.clip(low+.46*shade+.16*np.sin(18*U+1.6*np.sin(V*3.1+tile)*V)
                    +.056*np.cos(34*U+.4*tile+V*3)+.059*V-.094*np.exp(-V*6),.25,.98)
        pix[q]=np.stack((br,br,br,alpha),axis=-1)
        dy,dx=np.gradient(height*.75)
        z=np.sqrt(np.maximum(.001,1.-dx*dx-dy*dy))
        nor[q]=np.stack((.5-dx*.5,.5-dy*.5,.5+z*.5,np.ones_like(z)),axis=-1)
    def save(name,data,linear):
        im=bpy.data.images.new(name,W,H,alpha=not linear)
        im.colorspace_settings.name='Non-Color' if linear else 'sRGB'
        im.pixels.foreach_set(data.reshape(-1))
        im.filepath_raw=str(OUT/(name+'.png'));im.file_format='PNG';im.save();im.pack()
        return im
    albedo=save('Crop_Alpha_V18',pix,False); normal=save('Crop_Normal_V18',nor,True)
    material=bpy.data.materials.new('Hair_V18_Crop_Pigment')
    material.use_nodes=True;material.use_backface_culling=False
    n=material.node_tree.nodes;l=material.node_tree.links;p=n.get('Principled BSDF')
    p.inputs['Roughness'].default_value=.91
    p.inputs['Specular IOR Level'].default_value=.09
    t=n.new('ShaderNodeTexImage');t.image=albedo
    bump=n.new('ShaderNodeTexImage');bump.image=normal
    norm=n.new('ShaderNodeNormalMap');norm.inputs['Strength'].default_value=.34
    l.new(t.outputs['Color'],p.inputs['Base Color'])
    l.new(t.outputs['Alpha'],p.inputs['Alpha'])
    l.new(bump.outputs['Color'],norm.inputs['Color']);l.new(norm.outputs['Normal'],p.inputs['Normal'])
    return material

vertices=[];uvs=[];tint=[];faces=[];guides=[];counts=[];layer_counts=[0,0,0]
def ribbon(layer,tile,path,rows,pigment):
    layer_counts[layer]+=1
    base=len(vertices)
    cross = (0., 1.) if layer==0 else (0., .50, 1.)
    for k in range(rows+1):
        v=k/rows
        for u in cross:
            pt=path(u,v);vertices.append(pt)
            br=max(.28,min(1.,pigment*(.78+.22*sm(.04,.66,v))*(.82+.18*m.sin(P*u))))
            tint.extend((br,br,br,1.))
            uvs.append(((tile%NC*TW+.6+u*(TW-1.2))/W,(tile//NC*TH+.6+v*(TH-1.2))/H))
    for k in range(rows):
        for j in range(len(cross)-1):
            q=len(cross);x=base+k*q+j;faces.append((x,x+1,x+q+1,x+q))
    for f in patterns[tile][::2]:
        counts.append(rows+1)
        for k in range(rows+1):
            v=min(.998,f[1])*k/rows
            u=float(min(.998,max(.002,fiber(f,v,layer))))
            guides.extend(path(u,v))

# Hidden interleaved cap: three independent directions on all scalp regions.
for ring,(n,rows,width) in enumerate(((45,4,.265),(47,4,.224),(60,3,.184))):
    for j in range(n):
        a=T*(j+.41*ring+R.uniform(-.18,.18))/n
        w=width*R.uniform(.91,1.085)
        start=(.003,.37,.67)[ring]+R.uniform(0,.044)
        stop=(.71,1.17,hairline(a)+R.uniform(-.022,.028))[ring]
        if ring!=2:stop=min(stop,hairline(a)-.014)
        def lining(u,v,a=a,w=w,start=start,stop=stop,ring=ring):
            b=a+(u-.5)*w+.064*m.sin(P*v)*m.cos(a-.52)
            t=mix(start,stop,v)+(hairline(b)-hairline(a))*sm(.64,1,v)*(ring==2)
            return scalp(b,t,.0029+.00086*m.sin(P*v)+.00033*ring+.00064*m.sin(P*u))
        ribbon(0,j%4,lining,rows,.56+.093*R.random())

# In the aspherical crown, different lengths and heights make the comb flow
# readable as overlapping locks. Bases lie beneath the next row; only beveled,
# tapered sections lift off. The shorter sides follow the round cranial slope.
for j in range(12):
    a=T*(j+.5)/12
    def polar(u,v,a=a):
        return scalp(a+(u-.5)*.81+.21*m.sin(P*v),.001+.46*v,.0035+.0009*m.sin(P*v))
    ribbon(0,j%4,polar,4,.58+.056*m.sin(j*.77))

for row,(n,rows) in enumerate(((31,5),(35,5),(32,4))):
    for j in range(n):
        a=ang((j+.36*row+R.uniform(-.30,.30))*T/n)
        f=sm(-.38,.86,m.cos(a))
        w=R.uniform(.140,.261)*(1+.18*f)
        frontstop=hairline(a)+R.uniform(-.046,.075)
        if row==0: start=.025+R.uniform(0,.24);stop=.68+R.uniform(-.08,.16)
        elif row==1: start=.30+R.uniform(-.04,.165);stop=min(frontstop+.019,1.19+R.uniform(-.08,.068))
        else: start=frontstop-R.uniform(.23,.48);stop=frontstop
        phase=R.uniform(0,T);bulge=R.uniform(.48,1.37)
        def top(u,v,a=a,f=f,phase=phase,w=w,start=start,stop=stop,bulge=bulge,row=row):
            shift=(.085+.155*f)*(1.02+row*.14)
            shift*=mix(.71,1.14,sm(-1.5,.57,a))
            b=a-shift*(1-v)**.89+(u-.5)*w*(1-.66*v**1.7)
            b+=.027*m.sin(P*v)*m.sin(phase)
            t=mix(start,stop,v)+(.033*m.sin(u*P*1.52+.34))*v*v
            if row==2:t+=(hairline(b)-hairline(a))*.49*sm(.5,1,v)
            h=.0013+bulge*(.0038+.0047*f)*(m.sin(P*v)**1.17)
            h*=1. if row==0 else .87 if row==1 else .68+.21*f
            h+=(.0021+.0018*f)*m.sin(P*u)*m.sin(P*v)
            h+=.0010*sm(.76,1,v)*m.cos(v*3.1+phase)
            # The physical crown and silhouetted temple remain tight.
            # Front-facing locks keep their ridges above that close bed.
            h*= .27+.73*sm(.20,.75,t)*sm(.26,.85,f)
            if row==2:h*=.63+.37*f
            return scalp(b,t,h)
        ribbon(1,j%4+4,top,rows,.76+.22*R.random())

# Loose individual micro-locks, narrowly tapered. Some overlap the hairline
# by a few millimetres, breaking the mask edge while keeping scalp covered.
for j in range(29):
    a=R.uniform(-1.30,1.38) if j<17 else R.uniform(-P,P)
    end=hairline(a)+R.uniform(.013,.052)*(1-.65*ga(abs(a)-1.15,.31))
    start=end-R.uniform(.18,.37)
    w=R.uniform(.035,.087);curl=R.uniform(.077,.158);height=R.uniform(.0015,.0031)
    def wisps(u,v,a=a,end=end,start=start,w=w,curl=curl,height=height):
        b=a-curl*(1-v)+(u-.5)*w*(1-.6*v)+.021*m.sin(P*v)
        t=mix(start,end,v)+.021*m.sin(P*u)*v
        return scalp(b,t,.0019+height*m.sin(P*v)**.86+.0008*m.sin(P*u)*m.sin(P*v))
    ribbon(2,j%4+8,wisps,4,.74+.21*R.random())

# The actual authored Blender curves are saved for replay; only ribbons export.
scene=bpy.context.scene
cards=bpy.data.collections.new('V18 crop mobile cards');scene.collection.children.link(cards)
strands=bpy.data.collections.new('V18 crop Blender guide strands');scene.collection.children.link(strands)
cg=bpy.data.hair_curves.new('Crop_M_V18_Guides')
cg.add_curves(counts);cg.attributes['position'].data.foreach_set('vector',guides)
radius=cg.attributes.new('radius','FLOAT','POINT')
radius.data.foreach_set('value',np.concatenate([np.linspace(.00019,.000022,n,dtype=np.float32) for n in counts]))
go=bpy.data.objects.new('Hair_M_Crop_Guides',cg);strands.objects.link(go)
strands.hide_render=True;strands.hide_viewport=True

mesh=bpy.data.meshes.new('Hair_M_Crop_Cards_V18')
mesh.from_pydata(vertices,[],faces);mesh.update()
colors=mesh.color_attributes.new(name='LockTint',type='BYTE_COLOR',domain='POINT');colors.data.foreach_set('color',tint)
mesh.color_attributes.active_color=colors
uv=mesh.uv_layers.new(name='StrandAtlas')
for loop in mesh.loops:uv.data[loop.index].uv=uvs[loop.vertex_index]
for p in mesh.polygons:p.use_smooth=True
crop=bpy.data.objects.new('Hair_M_Crop',mesh);cards.objects.link(crop)
crop.data.materials.append(atlas())
metrics=dict(strands=len(counts),cards=sum(layer_counts),triangles=len(faces)*2,layers=layer_counts)
crop['groomMetrics']=metrics
crop['source']='Companion v18 Blender male crop, CC0'
bpy.ops.object.select_all(action='DESELECT');crop.select_set(True)
bpy.context.view_layer.objects.active=crop
bpy.ops.export_scene.gltf(filepath=str(OUT/'crop.glb'),export_format='GLB',use_selection=True,
    export_animations=False,export_extras=True,export_yup=True,export_vertex_color='ACTIVE')
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'crop-v18.blend'),compress=True)
(OUT/'groom-metrics.json').write_text(json.dumps(metrics,indent=2)+'\n')
