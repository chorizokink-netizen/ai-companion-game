"""Blender 4.3: MakeHuman scalp -> combed Curves -> mobile alpha ribbons.

From repo root:
  blender -b assets-src/characters/humanoid.blend --factory-startup \
    --python assets-src/characters/groom_hair_v8.py -- /tmp/companion-grooms
The .blend retains the actual 3D strand grooms in excluded QA collections.
The GLBs contain only the matching cards: colored alpha, tangent-space normal,
and no opaque scalp or silhouette mesh. Generated atlases are original CC0.
"""
import bpy
import math as m
import numpy as np
from random import Random
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from pathlib import Path
import sys, json

P=m.pi
T=m.tau
N=10
TW=72
TH=160
W=TW*4
H=TH*3
DRY_FEMALE='--dry-female-v16' in sys.argv
V10_HAIRLINE=DRY_FEMALE or '--feathered-hairline' in sys.argv
SOFT_HAIRLINE=V10_HAIRLINE or '--soft-hairline' in sys.argv
OUT=Path(sys.argv[sys.argv.index('--')+1]);OUT.mkdir(parents=True,exist_ok=True)
def mix(a,b,t):return a+(b-a)*t
def sm(a,b,x):
    t=min(1.,max(0.,(x-a)/(b-a)))
    return t*t*(3-2*t)
def ga(x,s):return m.exp(-(x/s)**2)
def angle(a):return m.atan2(m.sin(a),m.cos(a))
def world(x,y,z):return Vector((x,-z,y))

# Canonical cross sections of twelve UV strand swatches. We sweep this
# same stratified fiber population through the card families to grow the
# 3D curves. The atlas is a flattened supersampled projection of the curves,
# with a height-gradient normal and tapered coverage for scattered ends.
templates={}
def template(j):
    R=Random(6619+j*41); layer=j//4
    return [(R.uniform(.020,.980),R.uniform(.93,1.09) if layer<2 else R.uniform(.86,1.04),
             R.uniform(.0028,.0066)*(1 if layer<2 else .82),R.uniform(-.075,.075),
             R.uniform(.33,.75),R.uniform(0,T)) for _ in range((74,63,39)[layer])]
def swatch(f,v,layer):
    u,end,w,b,val,ph=f
    return .50+(u-.50)*(1-.18*v)+b*v*v+.013*np.sin(7*v+ph)+.005*np.sin(17*v+ph), end,w,val
for i in range(12):templates[i]=template(i)

def atlas():
    pix=np.zeros((H,W,4),dtype=np.float32); nor=np.zeros_like(pix)
    U=(np.arange(TW)+.5)[None,:]/TW
    V=(np.arange(TH)+.5)[:,None]/TH
    for j,fs in templates.items():
        L=j//4; q=(slice((j//4)*TH,(j//4+1)*TH),slice((j%4)*TW,(j%4+1)*TW))
        density=np.zeros((TH,TW),np.float32);value=density.copy();height=density.copy()
        for f in fs:
            X,end,w,shade=swatch(f,V,L)
            taper=1.0-np.clip((V-(end-.10))/.10,0.,1.)
            a=np.exp(-((U-X)/(w*(.82+.18*taper)+.0018))**2)*taper
            density+=a;value+=a*shade
            height=np.maximum(height,a*shade)
        # Layered alpha uses broad, continuous coverage on the root and mid
        # cards. The feather layer rounds off by group instead of sparse,
        # independent needles, especially under a single-sample mobile view.
        tip=np.clip((1.-V)/(.105 if L<2 else .157),0.,1.)
        w=(.490-.086*V**4) if L<2 else (.487-.155*V**2)
        edge=np.clip((w-np.abs(U-.50)) / (.092 if L<2 else .127),0.,1.)
        edge=edge*edge*(3-2*edge)
        if SOFT_HAIRLINE:
            # UV zero is physically at the forehead on reverse-combed cards.
            # Vary penetration across the strand bundle, not per pixel:
            # this breaks up the rectangular feet without fraying the crown.
            ripple=(.52+.22*np.sin(U*45+j*2.7)+.15*np.sin(U*75-j*1.1)
                    +.095*np.cos(U*112+j*.78))
            root=np.clip((V-(.016 if V10_HAIRLINE else .032)*ripple)
                         /((.076+.047*ripple) if V10_HAIRLINE else (.036+.040*ripple)),0.,1.)
            root=root*root*(3-2*root)
            edge*=root
            tip=tip*tip*(3-2*tip)
            if V10_HAIRLINE:
                # Spread short, uneven filament endings across several texture
                # samples before they reach the depth-writing core threshold.
                tip=tip*(.40+.60*np.clip((1.-V)/(.037+.083*ripple),0.,1.))
        # Extra low-frequency coverage gives dry interior volume; outer
        # edge/tip alpha stays feathered and each native card remains visible.
        floor_alpha=((.993,.86,.46) if DRY_FEMALE else (.985,.76,.35))[L]*edge*tip
        gain=((6.7,5.25,2.7) if DRY_FEMALE else (6.4,4.7,2.4))[L]
        alpha=np.maximum((1.-np.exp(-density*gain))*edge*tip,floor_alpha)
        dry=np.clip(value/(density+.001),.32,.68)
        if DRY_FEMALE:
            # Cotton-matte fiber sheen is encoded in the directional
            # diffuse texture, not the specular lobe: braid groups remain
            # readable even in chestnut room light and at phone size.
            wave=.074*np.sin(19*U+.82*np.sin(V*6+j))+.031*np.cos(36*U+.53*np.sin(V*7+j*2))
            br=np.clip((.414+.43*dry+wave)*(1+.070*V)-.057*np.exp(-V*9),.40,.79)
        else:
            waves=.047*np.sin(9*U+.64*np.sin(V*7+j))+.034*np.cos(24*U+j)
            br=np.clip((.27+.55*dry+waves)*(1+.11*V)-.075*np.exp(-V*9),.24,.79)
        pix[q]=np.stack((br,br,br,alpha),axis=-1)
        dy,dx=np.gradient(height*(.21 if DRY_FEMALE else .31))
        z=np.sqrt(np.maximum(.001,1.-dx*dx-dy*dy))
        nor[q]=np.stack((.5-dx*.5,.5-dy*.5,.5+z*.5,np.ones_like(z)),axis=-1)
    def save(name,data,linear):
        im=bpy.data.images.new(name,W,H,alpha=name=='Groom_Alpha')
        im.colorspace_settings.name='Non-Color' if linear else 'sRGB'
        im.pixels.foreach_set(data.reshape(-1))
        im.filepath_raw=str(OUT/(name+'.png'));im.file_format='PNG';im.save();im.pack()
        return im
    albedo=save('Groom_Alpha',pix,False); normal=save('Groom_Normal',nor,True)
    material=bpy.data.materials.new('Hair_V8_Pigment')
    material.diffuse_color=(.17,.102,.069,1)
    material.use_nodes=True;material.use_backface_culling=False
    n=material.node_tree.nodes;l=material.node_tree.links;p=n.get('Principled BSDF')
    p.inputs['Roughness'].default_value=.91
    p.inputs['Specular IOR Level'].default_value=.09
    t=n.new('ShaderNodeTexImage');t.image=albedo
    bump=n.new('ShaderNodeTexImage');bump.image=normal
    norm=n.new('ShaderNodeNormalMap');norm.inputs['Strength'].default_value=.18
    v=n.new('ShaderNodeVertexColor');v.layer_name='LockTint'
    shade=n.new('ShaderNodeMixRGB');shade.blend_type='MULTIPLY';shade.inputs[0].default_value=1
    l.new(t.outputs['Color'],shade.inputs[1]);l.new(v.outputs['Color'],shade.inputs[2])
    l.new(shade.outputs['Color'],p.inputs['Base Color'])
    l.new(t.outputs['Alpha'],p.inputs['Alpha'])
    l.new(bump.outputs['Color'],norm.inputs['Color']);l.new(norm.outputs['Normal'],p.inputs['Normal'])
    return material

def sampler(male):
    obj=bpy.data.objects['Male_Body' if male else 'Female_Body']
    # Unposed MakeHuman shell, exact directions taken about the original crown.
    deps=bpy.context.evaluated_depsgraph_get();b=BVHTree.FromObject(obj,deps,deform=False)
    C=world(0,1.636,.043)
    radii=np.empty((43,97),dtype=float)
    for it in range(43):
      t=max(.00001,it*.05)
      for j in range(97):
        a=T*j/96
        d=world(.078*m.sin(a)*m.sin(t),.114*m.cos(t),.108*m.cos(a)*m.sin(t))
        ray=d.normalized()
        # BVH outward ray starting inside the skull. Ear lobes are not scalp;
        # clamp isolated radius spikes outside the cranium to stop notch fins.
        h,n,i,distance=b.ray_cast(C,ray,.22)
        radii[it,j]=min(1.13,max(.87,(h-C).length/d.length)) if h is not None else 1.
    for _ in range(3):
      prev=radii.copy()
      for it in range(3,42):
        for j in range(96):
          neighbors=[prev[it-1,j],prev[it+1,j],prev[it,(j-1)%96],prev[it,(j+1)%96]]
          mid=float(np.median(neighbors))
          radii[it,j]=min(mid+.022,max(mid-.022,prev[it,j]))
      radii[:,96]=radii[:,0]
    def scalp(a,t,lift):
      aa=(a%T)*96/T;i=int(aa);s=aa-i
      at=min(41.9999,max(.0001,t*20));j=int(at);v=at-j
      r=mix(mix(radii[j,i],radii[j,i+1],s),mix(radii[j+1,i],radii[j+1,i+1],s),v)
      return world(0,1.636,.043)+world((.078*r+lift)*m.sin(a)*m.sin(t),(.114*r+lift)*m.cos(t),(.108*r+lift)*m.cos(a)*m.sin(t))
    return obj, scalp

styles={
 'Hair_F_Crop':('f',.99,.16,.012,.17,-.55,'pixie',.66),
 'Hair_F_Sweep':('f',.96,.15,.008,.24,-.42,'sweep',.93),
 'Hair_F_Bob':('f',.99,.00,.007,.18,0.,'bob',.125),
 'Hair_F_Tied':('f',.93,.00,.005,.20,.11,'tied',-.43),
 'Hair_M_Crop':('m',1.075,.00,.0015,.09,-.09,'crop',.34),
 'Hair_M_Sweep':('m',1.025,.08,.019,.13,-.54,'part',1.06),
 'Hair_M_Bob':('m',1.16,.145,.012,.08,.14,'texture',.72),
 'Hair_M_Tied':('m',.983,.025,.023,.14,.12,'brush',-.50),
}
def groom(name, cfg, scalp, mat):
    gender,front,fringe,loft,nape,part,kind,flow=cfg
    long=kind=='bob';male=gender=='m'
    R=Random(sum(ord(c) for c in name)*7713)
    vertices=[]; uvs=[]; tint=[]; faces=[]; groom_positions=[]; counts=[]; layer_counts=[0,0,0]
    def endline(a):
        s=abs(angle(a)); side=sm(.29,1.40,s); rear=sm(1.40,2.88,s)
        # Cheek-facing styles narrow rather than forming square side walls.
        end=front+(.49 if male else .58)*side+(.39+nape)*rear
        end-=.07*ga(s-1.42,.24)
        if long:
            # The face opening closes toward the cheekpiece, not the eye.
            # From the front edge of the bob to the nape, the trim plane
            # stays level. No exterior cards are allowed to trail below it.
            Tcut=2.61
            hairline=1.075-.062*ga(s,.26)
            return hairline+(Tcut-hairline)*sm(.255,.903,s)
        if male:end-=.037*ga(s-.46,.18)
        if kind=='pixie':
            end+=.13*ga(angle(a+.42),.30)-.075*ga(angle(a-.34),.28)+.040*m.sin(11*a+.34)*ga(s,.93)
        if kind=='sweep':end+=.060*ga(angle(a+.6),.32)-.075*ga(angle(a-.39),.28)
        if kind=='tied':
            end+=.15*sm(1.47,2.38,s)+.08*ga(s-1.83,.24)-.041*ga(s-1.36,.16)
        if kind=='texture':end+=.049*m.sin(12*a-.6)*ga(s,.87)
        if kind=='brush':end+=.019*m.sin(6*a)*ga(s,.96)
        end+=fringe*ga(angle(a-part),.45)*(.78+.20*m.sin(11*a))
        return end
    def shell(a,t,lift):
        if not long or t<=1.50:return scalp(a,t,lift)
        e=t-1.50
        q=scalp(a,1.50,lift)
        ear=.011*ga(abs(angle(a))-1.55,.34)*ga(t-1.72,.38)
        # Loose, full drape outside the auricle, then a soft inward roll.
        # The physical hem is independent of head radius at each azimuth.
        q.x+=m.sin(a)*(.010*sm(.0,.54,e)-.009*sm(.59,1.11,e)+ear)
        q.y+=-.023*m.cos(a)*sm(.0,.61,e)-.018*max(0.,-m.cos(a))*sm(.27,.96,e)
        length=min(1.,e/1.11)
        q.z=mix(q.z,1.521,length)
        q=scalp(a,t,lift).lerp(q,sm(.0,.23,e))
        # Clear both visible outer eye corners and roll the cheek pieces
        # behind their edges. Keep this front opening symmetrical; the
        # rest of the hem remains on the same jaw-height trim plane.
        nearFront=sm(.045,.109,-q.y)*(1-sm(1.619,1.648,q.z))
        x=abs(q.x)
        if V10_HAIRLINE:
            q.x+=m.sin(a)*.008*nearFront
            q.y+=.010*nearFront*ga(abs(angle(a))-.72,.37)
        else:
            q.x=m.copysign(x+max(0.,.062-x)*nearFront,q.x)
            q.y+=.013*nearFront*ga(abs(angle(a))-.72,.37)
        return q
    def add(L,tile,path,rows=N,pigment=.83,opacity=None,front_feather=0.):
        # A bob is deliberately scissor-cut. Keep the dense UV cluster at
        # the same hem; preserve the naturally rounded outer feather.
        vmax=mix((.925,.946,.978)[L],1.,front_feather) if long else 1.
        layer_counts[L]+=1
        b=len(vertices)
        # Export one bent strip per group of groom strands, with center
        # curvature preserved and a shared single material/draw call.
        for v in np.linspace(0,1,rows+1):
            for u in (0.,1.):
                point=path(u,float(v))
                vertices.append(point)
                t=min(1.,pigment*(.88+.16*sm(.03,.63,v)-.017*(1-u)))
                coverage=1. if opacity is None else opacity(v)
                if V10_HAIRLINE and long:
                    # All foreground bob layers, including the hidden root
                    # cards, need the same continuously curved temple opening.
                    # Bake the coverage in the Blender card vertices, so a
                    # wide cheek card cannot leave a square corner on top of
                    # the newly feathered fringe. Leave the jaw hem opaque.
                    high=sm(1.603,1.717,point.z)
                    rim=.069*(1.-high**2)
                    distance=abs(point.x)-rim
                    face=(1.-sm(.007,.032,point.y))*sm(1.544,1.582,point.z)
                    coverage*=mix(1.,sm(-.012,.013,distance),face)
                tint.extend((t,t,t,coverage))
                uvs.append(((tile%4*TW+.6+u*(TW-1.2))/W,(tile//4*TH+.6+v*vmax*(TH-1.2))/H))
        for i in range(rows):
            k=b+i*2
            faces.append((k,k+1,k+3,k+2))
        # Actual Blender hair-curve: traced roots/length/tip from the same
        # groom field and same kernel used for the UV alpha bake.
        for f in templates[tile][::2]:
            end=min(vmax-.001,f[1]);counts.append(rows+1)
            for k in range(rows+1):
                v=end*k/rows;u,*_=swatch(f,v,L)
                p=path(float(u),v/vmax)
                groom_positions.extend(p)
    for L,count in enumerate((82,61,55)):
      for j in range(count):
        raw=(j+(L*.37)+R.uniform(-.22,.22))*T/count
        tile=4*L+j%4
        a=raw
        f=max(0.,m.cos(a));side=abs(m.sin(a));rear=max(0.,-m.cos(a))
        weight=R.random();phase=R.uniform(0,T)
        start=R.uniform(.000,.024) if L==0 else R.uniform(.048,.29) if L==1 else R.uniform(.26,.64)
        end=endline(a)+R.uniform(-.035,.035)+(0.009 if L==0 else R.uniform(.008,.066))
        if SOFT_HAIRLINE and kind=='brush' and f>.33:
            end=endline(a)+.012+.012*m.sin(19*a+.6)+.006*m.sin(37*a)
        if L==2 and kind=='texture':end+=R.uniform(-.010,.061)*f
        if long:
            # Centre/outer cards finish within 2 mm of the inner trim;
            # the same long tail texture is never used for the bob.
            end=endline(a)-(.012 if L==2 else .005 if L==1 else 0)+R.uniform(-.008,.005)
        if L==2 and kind in ('crop','tied','brush','sweep'):end-=.043
        width=(.242,.190,.158)[L]*R.uniform(.88,1.17)
        if DRY_FEMALE and kind=='tied':width*=1.11 if L<2 else 1.04
        if male and kind=='crop':loftScale=.37
        else:loftScale=1
        # Root pattern is staggered, not co-located at a single comb.
        # Crown volume peaks off the geometric pole. Front is swept
        # differently from the sides/rear, with coherent groups plus variation.
        def path(u,v,a=a,f=f,side=side,rear=rear,phase=phase,weight=weight,start=start,end=end,width=width,L=L):
            d=(u-.5)*width*(1.12-.25*sm(.65,1,v)+.15*m.sin(P*v))
            if long:d*=1+.08*sm(.54,.91,v)
            # The front sections of brushed hair have their roots at the
            # hairline and are combed up/back. Stagger the short root
            # clusters; maintain continuous coverage using middle layers.
            reverse=(kind=='brush' and f>.33)
            travel=1-v if reverse else v
            z=mix(start,end,travel)
            if V10_HAIRLINE and not male:
                # The rectangular ribbon ends in a plane, but the boundary
                # of the scalp does not. Re-evaluate the perimeter at each
                # side of the ribbon to remove the shelf between thick locks.
                bend=(endline(a+d)-endline(a))*ga(abs(angle(a))-.34,.67)
                z+=bend*sm(.61,1.,travel)
            if SOFT_HAIRLINE and reverse:
                z+=(.016*m.sin(u*P*2+phase)+.014*m.sin(P*u))*ga(v,.115)

            turn=flow*m.sin(a-part)*(m.sin(P*v)**1.11)*(.34+.22*f)+flow*.29*f*m.sin(P*v)*(.81+.19*weight)
            if kind=='brush':turn=.24*m.sin(a+.33)*m.sin(P*travel)-.17*f*m.sin(P*travel)+.085*f*m.sin(2*P*travel)
            if kind=='texture':turn+=.155*m.sin(a*4+phase)*m.sin(P*v)
            if kind=='bob':turn=.11*m.sin(a)*m.sin(P*v)
            b=a-turn+d+(.017 if long else .031)*(.5+L)*m.sin(v*8.3+phase)*m.sin(P*v)
            if long:b+=m.copysign(.11,b)*ga(abs(angle(b))-.64,.31)*sm(1.16,1.69,z)
            rise=loft*(.49+.51*f)*ga(v-.53,.32)
            if kind=='brush':rise+=.014*ga(travel-.60,.22)*f*ga(angle(a+.34),1.2)
            if kind=='part':rise+=.012*ga(v-.46,.30)*f*ga(angle(a-.48),.98)
            lumps=(.0028+.003*(kind in ('texture','sweep','brush')))*weight*m.sin(P*v)*(L+1)/2.
            cut=sm(.70,1,travel)
            spill=(.0010+.0026*(L/2))*m.sin(v*6.2+phase)*cut
            lock=(.003+.0025*L)*(1+(.71*m.sin(a*7+.7)+.21*m.sin(17*a+L)))*ga(travel-.65,.32)
            if kind in ('pixie','part','brush','texture'):
                lock+=.013*(.6+.4*m.cos(a+part))*ga(travel-.52,.25)*f*max(0,m.cos(a*4+.55))
            if kind in ('tied','sweep','bob'):lock*=.43
            lift=(.0021,.0042,.0061)[L]+rise*loftScale+lumps+spill+lock+.0010*m.sin(P*u)*m.sin(P*v)
            # Preserve the hairline root contact and grow hair outward.
            lift*=.62+.38*sm(.0,.30,v)
            if kind=='crop':lift*=.57
            if kind=='sweep':lift=min(.0115,lift)
            if kind=='bob':lift*=.72
            if DRY_FEMALE and kind=='tied':lift+=.0023*ga(v-.53,.30)
            return shell(b,min(z,2.613) if long else z,lift)
        pigment=(.70,.83,.94)[L]+(.048+.025*L)*m.sin(a*(6 if kind!='crop' else 13)+part)+.015*m.sin(19*a+.3)+.024*(2*weight-1)
        # Only the chin-length hem uses shortened UVs. Forehead strands
        # must retain the full fading tip of the atlas, including its
        # final transparent texels rather than ending with visible alpha.
        forehead=(1.-sm(.57,.84,abs(angle(a)))) if V10_HAIRLINE and long else 0.
        add(L,tile,path,8 if long else 7,max(.55,min(.99,pigment)),front_feather=forehead)
    if V10_HAIRLINE:
        # A low-opacity transition card goes from the dense roots to the
        # shorter flyaways. It follows the real scalp tangent, never a plate
        # projected over the forehead. Non-uniform short overlaps break the
        # strip outline without changing any of the authored hairstyles.
        for j in range(22):
            a=mix(-1.06,1.06,(j+.44)/22)
            if long and abs(a)>.408:continue
            w=.115+.020*m.cos(j*2.731)
            stop=endline(a)
            if kind=='brush':stop+=.016
            short=.047+.019*m.sin(j*1.713)+.012*m.sin(j*2.347)
            def baby(u,v,a=a,w=w,short=short,stop=stop):
                b=a+(u-.5)*w*(1.-.20*v)+flow*.029*v
                edge=mix(endline(b),stop,.42)+.026*m.cos((u-.25)*P)
                if kind=='brush':edge+=.014
                t=edge-.113+(.113+short)*v
                return scalp(b,t,.00165+.00105*m.sin(P*v))
            def opacity(v):return (.36+.07*m.sin(j*1.92))*(1.-sm(.57,1.0,v))
            add(2,8+j%4,baby,3,.79,opacity)
    # Short, overlapping crown root cards cross the primary radial seams.
    # This second undercoat remains close to the head and cannot make spikes.
    for j in range(46):
        a=T*(j+.45)/46
        w=.39+.060*m.sin(j*.72)
        def crown(u,v,a=a,w=w):
            t=.002+(.70+.04*m.cos(a*4))*v
            b=a+(u-.5)*w+.078*m.sin(P*v)*m.sin(a+.4)
            lift=.0028+.0018*m.sin(P*v)
            return scalp(b,t,lift)
        add(0,j%4,crown,4,.73+.042*m.sin(j*.86))
    # Offset a partial middle undercoat across the side seams. Its ends are
    # buried under the authored perimeter, without any opaque scalp patch.
    for j in range(28):
        a=T*(j+.28)/28
        stop=endline(a)
        def support(u,v,a=a,stop=stop):
            t=mix(.52,stop-.035,v)
            b=a+(u-.5)*.341*(1-.15*v)+.072*m.sin(P*v)*m.sin(a)
            return shell(b,t,.0031+.0021*m.sin(P*v))
        add(0,j%4,support,5,.70+.033*m.sin(j*.7))
    # Face framing feathers with visible length separation, combed in the
    # reverse direction for brushed back, avoiding a cut-out straight edge.
    if kind not in ('crop','tied','bob','sweep'):
      for j in range(8 if not male else 7):
        a=R.uniform(-1.26,1.28);r=R.uniform(.06,.135);w=R.uniform(.046,.095)
        end=endline(a)+R.uniform(-.008,.048)
        if kind=='brush':end=endline(a)+R.uniform(-.075,.006)
        def fringePath(u,v,a=a,r=r,w=w,end=end):
            t=end-r*(1-v)-.12*(1-v)
            b=a+(u-.5)*w+flow*.145*m.sin(v*2)+r*.22*m.sin(v*7)
            h=.006+.005*m.sin(P*v)
            if kind=='brush':h+=.007*m.sin(P*v)
            return shell(b,t,h)
        add(2,8+j%4,fringePath,7,.80+.14*R.random())
    if kind=='tied':
      # Knot and cascade are cards too. The stem joins the back of the scalp,
      # then flares and closes through varied feathered lengths.
      for L,c in enumerate((18,21,24)):
        for j in range(c):
          a=j*T/c; bend=R.uniform(.88,1.13); span=R.uniform(.27,.49)
          group=1+(j%5);tilt=R.uniform(-.026,.018);fall=R.uniform(.87,1.13)
          if DRY_FEMALE:
            # Wider, overlapping locks fill the core of the same low tie.
            # Keep fine layers at the ends; do not make a solid tail shell.
            span*=1.16 if L<2 else 1.08
            tilt*=.69
          def tied(u,v,a=a,bend=bend,span=span,L=L,group=group,tilt=tilt,fall=fall):
            q=a+(u-.5)*span+v*.54
            radius=((.014+.027*m.sin(P*v)**.9)*(1-v*.60) if DRY_FEMALE else (.012+.025*m.sin(P*v)**.9)*(1-v*.77))+.002*L
            return world(.006+.014*v*v+radius*m.sin(q)+tilt*v*v,
                         1.670-(.173*bend)*v+radius*m.cos(q)*.37,
                         -.057-.069*m.sin(v*(1.85+.082*group))-(.020*fall*v)+radius*m.cos(q))
          add(L,4*L+j%4,tied,8,(.77 if DRY_FEMALE else .67)+(.15 if DRY_FEMALE else .25)*R.random())
      for j in range(18):
        a=T*j/18
        def tie(u,v,a=a):
          q=a+(u-.5)*.49+.10*v
          r=.016+.0025*m.sin(P*v)
          return world(.006+r*m.sin(q),1.657-.019*v+.50*r*m.cos(q),-.085-.016*v+r*m.cos(q))
        add(0,j%4,tie,6,.45)
    # Assemble the displayable source Curves and the lightweight compiled
    # geometry separately, so guide strands never enter the mobile GLB.
    cg=bpy.data.hair_curves.new(name+'_CURVES')
    cg.add_curves(counts);cg.attributes['position'].data.foreach_set('vector',groom_positions)
    rad=cg.attributes.new('radius','FLOAT','POINT')
    rad.data.foreach_set('value',np.concatenate([np.linspace(.00019,.000025,n,dtype=np.float32) for n in counts]))
    strands=bpy.data.objects.new(name+'_Groom',cg);strandColl.objects.link(strands)
    strands.hide_render=True
    mesh=bpy.data.meshes.new(name+'_Cards')
    mesh.from_pydata(vertices,[],faces);mesh.update()
    colors=mesh.color_attributes.new(name='LockTint',type='BYTE_COLOR',domain='POINT')
    colors.data.foreach_set('color',tint)
    mesh.color_attributes.active_color=colors
    uv=mesh.uv_layers.new(name='StrandAtlas')
    for loop in mesh.loops:uv.data[loop.index].uv=uvs[loop.vertex_index]
    for poly in mesh.polygons:poly.use_smooth=True
    ob=bpy.data.objects.new(name,mesh);cardColl.objects.link(ob)
    ob.data.materials.append(mat)
    ob['groom_curves']=len(counts);ob['cards_by_layer']=layer_counts
    ob['source']='Companion Hair v8 Blender groom (CC0)'
    return ob, {'strands':len(counts),'cards':sum(layer_counts),'triangles':len(faces)*2,'layers':layer_counts}

sc=bpy.context.scene
cardColl=bpy.data.collections.new('Hair v8 • mobile cards');sc.collection.children.link(cardColl)
strandColl=bpy.data.collections.new('Hair v8 • Blender strand grooms');sc.collection.children.link(strandColl)
mat=atlas()
objects={};meta={}
for gender in ('f' if DRY_FEMALE else 'fm'):
    head,scalp=sampler(gender=='m')
    for name,cfg in styles.items():
        if cfg[0]!=gender:continue
        objects[name],meta[name]=groom(name,cfg,scalp,mat)
    bpy.ops.object.select_all(action='DESELECT')
    for name,obj in objects.items():
        if styles[name][0]==gender:obj.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(OUT/('groom-'+gender+'.glb')),export_format='GLB',use_selection=True,
                             export_animations=False,export_extras=True,export_yup=True,export_vertex_color='ACTIVE')
strandColl.hide_render=True;strandColl.hide_viewport=True
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/('strand-grooms-v16.blend' if DRY_FEMALE else 'strand-grooms-v10.blend' if V10_HAIRLINE else 'strand-grooms-v9.blend' if SOFT_HAIRLINE else 'strand-grooms-v8.blend')),compress=True)
(OUT/'groom-metrics.json').write_text(json.dumps(meta,indent=2)+'\n')
