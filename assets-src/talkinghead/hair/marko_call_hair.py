"""Blender modeling for Marko's two live-swappable call grooms.

Usage:
  node assets-src/talkinghead/transport.mjs prepare public/avatars/marko.glb /tmp/marko-rest.glb
  blender -b --python assets-src/talkinghead/marko_call_hair.py -- /tmp/marko-rest.glb OUT [--preview]
  node assets-src/talkinghead/hair/pack_call_hair.mjs OUT/marko-hair-side-sweep.glb public/avatars/marko-hair-side-sweep.glb
  node assets-src/talkinghead/hair/pack_call_hair.mjs OUT/marko-hair-brushed-back.glb public/avatars/marko-hair-brushed-back.glb

Each groom uses the production resting head's measured scalp, capped over the
ears and above the collar. Styling is geometry only: closed opaque scalp,
curved shell relief, hand-directed clumps and slender tapering accent fibers.
The unskinned replacement retains the original avatar's resting world space;
the game binds its scene to Head through the avatar's inverse bind matrix.
"""
import math
import random
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

P = math.pi
CENTRE = Vector((0, -.076, 1.646))
BASE_HAIR = {'Hair_M_Crop', 'Marko_Crop_Soft_Edge', 'Marko_Scalp_Lining'}
# Polar seam as seen from the scalp's axis: central forelock, temple, shortened
# sideburn, ear clearance, then below the occipital bulge and above the collar.
SEAM = [(0,64),(18,64),(37,65),(53,67),(70,75),(86,83),
        (97,85),(105,80),(113,77),(124,82),(138,96),(152,101),
        (169,103),(180,103)]

def clamp(x, lo=0., hi=1.):
    return min(hi, max(lo, x))

def smooth(lo, hi, x):
    x=clamp((x-lo)/(hi-lo))
    return x*x*(3-2*x)

def radians(a):
    return a*P/180

def interp(x, pts):
    for i,((a,l),(b,r)) in enumerate(zip(pts,pts[1:])):
        if x<=b:
            t=clamp((x-a)/(b-a))
            ml=(r-pts[i-1][1])/(b-pts[i-1][0]) if i else 0
            mr=(pts[i+2][1]-l)/(pts[i+2][0]-a) if i+2<len(pts) else 0
            return (2*t**3-3*t*t+1)*l+(t**3-2*t*t+t)*(b-a)*ml+(-2*t**3+3*t*t)*r+(t**3-t*t)*(b-a)*mr
    return pts[-1][1]

def seam(style, a, sculpt_edge=True):
    deg=a*180/P
    b=interp(abs(deg),SEAM)
    if style=='side-sweep':
        # The sweep favors Marko's left, away from the crown part, and extends
        # lower over the forehead without covering the brow.
        b+=8.7*math.exp(-((deg-30)/26)**2)-3.4*math.exp(-((deg+28)/18)**2)
        # Recess alternating gaps where the short bundles separate, with a
        # few falling tips toward the long side. Only the forehead rim changes.
        if sculpt_edge:
            fringe=(1-smooth(47,73,abs(deg)))
            b+=fringe*(1.20*math.sin(22*a-.55+.47*math.sin(8*a))
                       +.68*math.sin(36*a+1.6)+.41*math.sin(51*a+.4))
            for at,amplitude,spread in [(-29,1.6,4.0),(-8,1.55,3.8),(9,2.0,4.5),
                                         (27,2.35,3.7),(41,1.45,4.1),(54,1.7,4.2)]:
                b+=amplitude*math.exp(-((deg-at)/spread)**2)
    else:
        b-=3.9*math.exp(-(deg/59)**2)
        temple=smooth(39,59,abs(deg))*(1-smooth(71,90,abs(deg)))
        b-=temple*(1.6+.6*math.sin(17*a-.8)+.39*math.sin(31*a+1.8))
        # Clip the deepest part of the continuous temple silhouette, then
        # hand it off to separate, very short stubble laid on the scalp.
        soft_corner=math.exp(-((abs(deg)-91)/12.6)**2)
        b-=soft_corner*(2.55+.67*math.sin(34*a)+.46*math.sin(49*a+1.6))
    b+=.47*math.sin(11*a+.5)+.29*math.sin(19*a+.6)
    return radians(b)

def plane(a,r):
    return Vector((r*math.sin(a),-r*math.cos(a)))

def srgb(c):
    return c/12.92 if c<=.04045 else ((c+.055)/1.055)**2.4

def pigment(style,value):
    rgb=(.240,.171,.133) if style=='side-sweep' else (.263,.191,.150)
    return (*[srgb(clamp(c*value)) for c in rgb],1.)

def fade_lock(q,style):
    a=math.atan2(q.x,-q.y)
    return smooth(-.033,.22,seam(style,a)-q.length)

class Groom:
    def __init__(self, style, skin):
        self.style=style
        self.skin=skin
        self.rng=random.Random(24313 if style=='side-sweep' else 81430)
        self.v=[]; self.f=[]; self.colors=[]
        self.cap_face_count=0
        self.combed_lanes=[]

    def trace_brushed_lanes(self):
        # Four control points per curl section in polar-disk space. A section
        # rides the head backwards in a shallow arc, not as a separate tube.
        widths=(.063,.078,.073,.093,.083,.090,.079,.090,.071,.061,.066,.059,.071,.052)
        tones=(.97,1.10,1.15,1.21,.98,1.12,1.05,1.24,1.16,.98,1.20,1.08,1.13,1.01)
        lengths=(84,96,86,103,92,87,102,97,81,91,97,83,90,82)
        angles=(-74,-63,-52,-41,-30,-19,-8,3,14,25,36,47,58,70)
        for j,deg in enumerate(angles):
            t=j/(len(angles)-1); a=radians(deg); s=seam(self.style,a)
            start=plane(a,s-(.038+.014*math.sin(12*t)))
            lift=math.sin(P*t)
            finish=plane(radians(231-108*t+5*math.sin(9*t)),radians(lengths[j]))
            b=Vector((start.x-.11+.037*math.sin(22*t),start.y+.38+.084*lift))
            c=Vector((finish.x-.16+.04*math.sin(15*t),finish.y-.38))
            track=[]
            for k in range(25):
                u=k/24; v=1-u
                q=start*v**3+3*b*v*v*u+3*c*v*u*u+finish*u**3
                if k>0:
                    last=track[-1][2:4] if len(track) else tuple(start)
                    dx,dy=q.x-last[0],q.y-last[1]
                    l=dx*dx+dy*dy
                    track.append((last[0],last[1],q.x,q.y,dx,dy,1/max(1e-10,l),k-1))
            self.combed_lanes.append((track,widths[j],tones[j],.0032+.0008*lift,j))

    def contour_brushed(self,q,edge_gap):
        x,y=q; relief=0.; pigment=0.; strokes=0.
        curtain=smooth(.008,.160,edge_gap)
        if curtain<.000001:return relief,pigment
        for line,width,tone,amplitude,j in self.combed_lanes:
            closest=.012; tau=0.; side=0.
            for x0,y0,x1,y1,dx,dy,i_length,index in line:
                if x < min(x0,x1)-.113 or x > max(x0,x1)+.113 or y < min(y0,y1)-.113 or y > max(y0,y1)+.113:continue
                vx=x-x0; vy=y-y0
                f=clamp((vx*dx+vy*dy)*i_length)
                ex=vx-f*dx; ey=vy-f*dy
                ds=ex*ex+ey*ey
                if ds<closest:
                    closest=ds; tau=(index+f)/24.; side=1. if dx*vy-dy*vx>=0 else -1.
            w=width*(.69+.38*smooth(0.,.24,tau))*(1-.64*smooth(.67,1.,tau))
            v=side*math.sqrt(closest)/w
            if abs(v)>1:continue
            base=max(0.,1-v*v)
            fade=curtain*smooth(.005,.235,tau)*(1-smooth(.70,1.0,tau))
            crest=base**1.58*fade
            fibre=math.sin(13.9*v+.52*math.sin(9*tau+j)+j*.66)
            grain=math.sin(20.3*v+1.5*tau+j*.72)
            relief=max(relief,amplitude*crest+.00028*crest*fibre)
            tone_height=crest*(.21+.46*(tone-.96))
            pigment=max(pigment,tone_height)
            strokes+=crest*(.060*fibre+.036*grain)
        return relief,pigment+strokes

    def scalp(self,q):
        a=math.atan2(q.x,-q.y); r=q.length
        d=Vector((math.sin(a)*math.sin(r),-math.cos(a)*math.sin(r),math.cos(r)))
        p,n,_,_=self.skin.ray_cast(CENTRE+d*.25,-d,.25)
        if p is None:
            raise RuntimeError(f'Missing scalp at azimuth {a}, polar {r}')
        # A ray, not a triangle normal, gives a continuous displacement across
        # welded UV seams and makes the silhouette orientation-independent.
        return a,r,d,p

    def comb_phase(self,q):
        x,y=q
        if self.style=='side-sweep':
            # Across the front and crown, the phase lines curve toward the
            # shorter temple; negative-X side stays under the crown part.
            f=y+.19*math.sin(1.7*x+.37)+.19*x
            g=y-.30*x+.14*math.sin(2*y)
            w=smooth(-.79,-.56,x)
            return f*w+g*(1-w)
        return x+.235*y*y-.10*y+.06*math.sin(4*y)

    def shell(self,q,delta=0.):
        a,r,d,p=self.scalp(q)
        s=seam(self.style,a)
        volume_edge=s
        if self.style=='side-sweep':
            original=seam(self.style,a,False)
            volume_edge=original+(s-original)*(1-smooth(.026,.105,original-r))
        fade=smooth(-.031,.252,volume_edge-r)
        top=math.exp(-((r/.96)**4))
        x,y=q
        if self.style=='side-sweep':
            quiff=.014*math.exp(-((x+.05)/.78)**2-((y+.73)/.58)**2)
            part=.0040*math.exp(-((x+.64+.115*y)/.077)**2)*smooth(.60,.1,y)
            volume=.0075*top+quiff-part
        else:
            quiff=.021*math.exp(-((x+.15)/.79)**2-((y+.70)/.53)**2)
            volume=.0118*top+quiff
        flow=self.comb_phase(q)
        # Multiple coherent, comb-aligned scales avoid parallel embossed grooves.
        ridge=.00072*math.sin(47*flow+.58*math.sin(6*x-4*y))
        ridge+=.00029*math.sin(113*flow+.9*math.sin(5*x+y))
        outside=max(0.,r-s)
        h=.00042+.00165*fade+(volume+ridge)*fade
        h-=.005*smooth(.0,.043,outside)
        pigment_shift=0.
        if self.combed_lanes:
            ridges,pigment_shift=self.contour_brushed(q,s-r)
            h+=ridges
        p=p+d*(h+delta)
        return p,d,flow,fade,pigment_shift

    def add(self,p,c):
        self.v.append(tuple(p));self.colors.append(c)
        return len(self.v)-1

    def cap(self):
        n,rings=(144,29) if self.style=='side-sweep' else (224,45)
        center=self.add(self.shell(Vector((0,0)))[0],pigment(self.style,.94))
        edges=[]
        for row in range(1,rings+1):
            t=row/rings
            edge=[]
            for j in range(n):
                a=2*P*j/n-P
                edge_at=seam(self.style,a)
                fixed=seam(self.style,a,False)
                q=plane(a,(fixed+.039)*t+(edge_at-fixed)*smooth(.9,1.,t))
                pos,d,flow,fade,comb_tone=self.shell(q)
                broad=math.sin(41*flow+math.sin(5*q.x+4*q.y))
                fine=math.sin(137*flow+1.1*math.sin(5*q.y)-.7*q.x)
                speck=self.rng.uniform(-.041,.041)
                strength=(.95+.069*broad+.048*fine+speck)*(.81+.19*fade)
                if self.style=='brushed-back':
                    # Opaque dark base between modeled sections; only gently
                    # patterned stubble shows at the feathered temple.
                    strength=(.84+.082*broad+.052*fine+speck)*(.89+.11*fade)+comb_tone
                edge.append(self.add(pos,pigment(self.style,strength)))
            edges.append(edge)
        for j in range(n):
            k=(j+1)%n; self.f.append((center,edges[0][j],edges[0][k]))
        for prev,next in zip(edges,edges[1:]):
            for j in range(n):
                k=(j+1)%n
                self.f.append((prev[j],next[j],next[k],prev[k]))
        # In-scape end ring already sinks under the model skin. A recessed
        # disk closes the scalp coverage solid, never creating a transparent rim.
        last=edges[-1]
        inset=[self.add(Vector(self.v[i]).lerp(CENTRE,.24),pigment(self.style,.68)) for i in last]
        for j in range(n):
            k=(j+1)%n;self.f.append((last[j],inset[j],inset[k],last[k]))
        bottom=self.add(CENTRE,pigment(self.style,.70))
        for j in range(n):
            self.f.append((inset[j],bottom,inset[(j+1)%n]))
        self.cap_face_count=len(self.f)

    def lock(self,p0,p1,p2,p3,width,lift,tone,steps=17,sides=5,accent=False):
        a,b,c,d=map(Vector,(p0,p1,p2,p3))
        phase=self.rng.uniform(-P,P)
        def mid(t):
            it=1-t
            fac=math.sin(t*P)
            q=a*it**3+3*b*it*it*t+3*c*it*t*t+d*t**3
            q.x+=.006*fac*math.sin(7*t+phase)
            q.y+=.004*fac*math.sin(7.5*t+phase)
            return q
        gr=[]
        for i in range(steps+1):
            t=i/steps; q=mid(t)
            tangent=mid(min(1,t+.005))-mid(max(0,t-.005))
            if tangent.length<.000001:return
            tangent.normalize()
            cross=Vector((-tangent.y,tangent.x))
            # Root rises gradually, one thick dry ridge, then feathered needle
            # end. Fine fibers can emerge closer to the underlying dark groom.
            taper=(.24+.76*smooth(0,.27,t))*(1-.98*smooth(.68,1,t))
            e=[]
            for j in range(sides):
                v=2*j/(sides-1)-1
                local=q+cross*(width*taper*v)
                a0=math.atan2(local.x,-local.y)
                edge_at=seam(self.style,a0)
                guard=smooth(radians(62),radians(77),abs(a0))
                # Hairline fibers may feather across the forehead but must
                # never cast onto or adhere to the actual ear ray hits.
                tail_start=edge_at-.071
                if guard and local.length>tail_start:
                    compressed=tail_start+.049*(1-math.exp(-(local.length-tail_start)/.049))
                    local*=((1-guard)*local.length+guard*compressed)/local.length
                beyond=max(0,local.length-edge_at)
                # Opaque fibers past the base are lifted off the forehead
                # only a fraction of a millimeter, minimizing visible sharp
                # shadows at temple and keeping the transition tight.
                scalp_clear=.00066*smooth(.0,.025,beyond)
                height=lift*(.07+.93*math.sin(P*t)**.7)
                height*=max(0.,1-v*v)**1.1
                edge=-.00078 if not accent else -.0004
                seam_strength=.79+.21*fade_lock(local,self.style)
                if not accent:height*=seam_strength
                delta=edge+height+.00507*smooth(.0,.043,beyond)+scalp_clear
                pos,n,flow,fade,comb_tone=self.shell(local,delta)
                stripe=.035*math.sin(167*flow+.7*math.sin(7*t+v))
                strength=tone*(.93+.092*(1-v*v)+stripe)*(.91+.09*smooth(0,.35,t))
                # Fibres remain tonal through the same baked comb cleaves.
                if self.combed_lanes:strength+=.53*comb_tone
                e.append(self.add(pos,pigment(self.style,strength)))
            gr.append(e)
        for e,f in zip(gr,gr[1:]):
            for j in range(sides-1):
                self.f.append((e[j],f[j],f[j+1],e[j+1]))

    def side_sweep(self):
        rng=self.rng
        # Front-to-back rows follow a shallow S from the left part and pivot
        # toward the right temple. Adjacent row endings are not uniform.
        for j in range(48):
            t=j/47
            y=-.91+1.71*t
            x=-.65-.115*y
            a=radians(18+96*t)
            q=plane(a,seam(self.style,a,False)+rng.uniform(-.052,.051)*(.97-.44*t))
            self.lock((x+rng.uniform(-.022,.028),y),
                      (x+.28,y-.27+.16*t),
                      (q.x-.26,q.y-.19+.13*t),q,
                      rng.uniform(.017,.041),rng.uniform(.00125,.00315),
                      rng.uniform(.89,1.14),steps=14)
        # Opposite short temple brushed down and back from the same part.
        for j in range(28):
            t=j/27; y=-.84+1.65*t
            x=-.661-.115*y
            a=radians(-41-88*t)
            q=plane(a,seam(self.style,a,False)+rng.uniform(-.041,.018))
            self.lock((x+rng.uniform(-.038,.018),y),
                      (x-.14,y+.05),
                      (q.x+.19,q.y-.14),q,
                      rng.uniform(.016,.032),rng.uniform(.0010,.0020),
                      rng.uniform(.81,1.07),steps=13)
        # Small lifted fibers orbit and visually soften the broad forehead edge.
        for j in range(20):
            t=j/19
            y=-.95+.51*t
            a=radians(11+56*t)
            q=plane(a,seam(self.style,a,False)+rng.uniform(.026,.079))
            self.lock((-.49-.14*y,y),(-.28,y-.15),(q.x-.18,q.y-.13),q,
                      rng.uniform(.007,.013),rng.uniform(.00072,.0019),
                      rng.uniform(.95,1.13),steps=14,sides=3,accent=True)
        self.back_fan(.0)
        self.feather_rim(-44,61,41,span=.064)

    def feather_rim(self,start,end,count,span=.039,temple=False):
        # Little forehead/temple bundles follow the skin, not billboard quads.
        # Their starts are inside the dense shell, their points taper flush
        # against the real production scalp just past the visible boundary.
        rng=self.rng
        for i in range(count):
            angle=radians(start+(end-start)*(i+rng.uniform(-.32,.32))/(count-1))
            s=seam(self.style,angle)
            room=span*rng.uniform(.36,1.)
            if abs(angle)>radians(77) and not temple:room*=.56
            if self.style=='side-sweep':
                lead=s-.105-rng.uniform(.035,.075)
                tilt=rng.uniform(-.15,-.065)
                halfwidth=rng.uniform(.005,.014)
                pigment_strength=rng.uniform(.93,1.08)
            else:
                lead=s-.056-rng.uniform(.022,.055)
                tilt=math.copysign(rng.uniform(-.097,-.037),angle)
                halfwidth=rng.uniform(.0025,.0085)
                pigment_strength=rng.uniform(.74,1.0)
            if temple:
                lead=s-rng.uniform(.046,.089)
                tilt=math.copysign(rng.uniform(.036,.090),angle)
                halfwidth=rng.uniform(.0018,.0068)
                pigment_strength=rng.uniform(.67,.96)
            rows=[]
            for j in range(9):
                t=j/8
                a=angle+tilt*(1-t)**1.11
                r=lead+(s+room-lead)*t
                width=halfwidth*(.43+.57*smooth(0,.31,t))*(1-.97*smooth(.53,1,t))
                row=[]
                for wing in (-1,0,1):
                    q=plane(a+wing*width,r)
                    angle_at=math.atan2(q.x,-q.y)
                    start_shell=seam(self.style,angle_at)
                    beyond=max(0.,r-start_shell)
                    degree=abs(math.degrees(angle_at))
                    # Actual ear opening is behind this region; it must not
                    # create dangling projected hairs when panning 60 degrees.
                    if degree>79:
                        reach=.017 if not temple else .056-.026*smooth(90,112,degree)
                        q*=min(r,start_shell+reach)/max(.001,r)
                        beyond=max(0.,q.length-start_shell)
                    closer=.00013+.00051*(1-abs(wing))*math.sin(P*t)**.52
                    delta=.00501*smooth(.0,.043,beyond)+closer
                    # Cast no extra ridges along the previously approved forelock.
                    if r<start_shell:
                        delta-=.00105*(1-smooth(-.068,.0,r-start_shell))
                    if t<.24:delta-=.00016*(1-t/.24)
                    pos,*_=self.shell(q,delta)
                    if temple and 86<degree<119 and (pos.z<1.653 or abs(pos.x)>.079):
                        # Stop a tuft before the projected ear, even if an
                        # extreme camera angle sees the back of the root.
                        if len(rows):
                            pos=Vector(self.v[rows[-1][1]]).lerp(pos,.091)
                        else:
                            pos.z+=.00063
                    strength=pigment_strength*(.88+.12*(1-abs(wing)))*(.87+.13*math.sin(P*t))
                    row.append(self.add(pos,pigment(self.style,strength)))
                rows.append(row)
            for e,f in zip(rows,rows[1:]):
                # The double-sided layered ribbons stay in shell-local space.
                self.f.extend([(e[0],f[0],f[1],e[1]),(e[1],f[1],f[2],e[2])])

    def brushed_back(self):
        rng=self.rng
        # Layer narrow hairs under loose backflow locks, so creases remain
        # colored rather than exposing bare scalp at a grazing camera angle.
        for j in range(29):
            t=j/28
            a=radians(-78+157*t)
            start=plane(a,seam(self.style,a)+rng.uniform(-.018,.013))
            finish=plane(radians(237-114*t),
                         radians(78+19*math.sin(P*t)+rng.uniform(-9,6)))
            self.lock(start,
                       (start.x+.08*(1-2*t)-.19,start.y+.42),
                       (finish.x-.21,finish.y-.46),finish,
                       rng.uniform(.009,.021),rng.uniform(.00083,.00130),
                       rng.uniform(.81,1.18),steps=19)
        for j in range(26):
            t=j/25; a=radians(-72+145*t)
            start=plane(a,seam(self.style,a)+rng.uniform(-.021,.031))
            finish=plane(radians(230-102*t),radians(70+18*math.sin(P*t)+rng.uniform(-12,10)))
            self.lock(start,(start.x-.14,start.y+.42),(finish.x-.15,finish.y-.46),finish,
                       rng.uniform(.0045,.009),rng.uniform(.00078,.0017),
                       rng.uniform(.86,1.22),steps=19,sides=3,accent=True)
        self.back_fan(.21)
        self.feather_rim(-86,-42,51)
        self.feather_rim(42,86,51)
        self.feather_rim(-114,-74,64,span=.080,temple=True)
        self.feather_rim(74,114,64,span=.080,temple=True)
        self.feather_rim(-41,40,47,span=.028)

    def back_fan(self,sweep):
        rng=self.rng
        # Wrap to the nape in short irregular successions, above hoodie/collar.
        for j in range(45):
            t=j/44
            ang=radians(110+140*t)
            start=plane(ang-sweep-rng.uniform(-.14,.12),radians(rng.uniform(38,63)))
            end=plane(ang,seam(self.style,ang)+rng.uniform(-.041,.025))
            self.lock(start,start.lerp(end,.33)+Vector((.11,-.04)),
                      start.lerp(end,.72)+Vector((.061,.012)),end,
                      rng.uniform(.014,.028),rng.uniform(.00086,.00185),
                      rng.uniform(.82,1.05),steps=13)

    def build(self):
        if self.style=='brushed-back':self.trace_brushed_lanes()
        self.cap()
        if self.style=='side-sweep':self.side_sweep()
        else:self.brushed_back()
        # Explicit faces put each raised ribbon only on the outside. All face
        # normals on the cap are recalculated as one closed, coherent mesh.
        name='Marko_Hair_'+self.style.replace('-','_')
        data=bpy.data.meshes.new(name)
        data.from_pydata(self.v,[],self.f)
        data.update()
        bm=bmesh.new();bm.from_mesh(data)
        # Layered ribbons retain distinct sheets; recalc normals only for cap.
        bmesh.ops.recalc_face_normals(bm,faces=[f for f in bm.faces if f.index<self.cap_face_count])
        bm.to_mesh(data);bm.free()
        for p in data.polygons:p.use_smooth=True
        attr=data.color_attributes.new(name='Fiber',type='BYTE_COLOR',domain='POINT')
        for d,c in zip(attr.data,self.colors):d.color=c
        obj=bpy.data.objects.new(name,data);bpy.context.scene.collection.objects.link(obj)
        mat=bpy.data.materials.new(name.replace('_',' '));mat.use_nodes=True
        mat.diffuse_color=pigment(self.style,1.)
        nodes=mat.node_tree.nodes
        bsdf=nodes.get('Principled BSDF')
        bsdf.inputs['Roughness'].default_value=.77
        bsdf.inputs['Specular IOR Level'].default_value=.23
        col=nodes.new('ShaderNodeVertexColor');col.layer_name='Fiber'
        mat.node_tree.links.new(col.outputs['Color'],bsdf.inputs['Base Color'])
        obj.data.materials.append(mat)
        return obj

def preview(obj, destination):
    sc=bpy.context.scene
    for o in bpy.data.objects:
        if o.name in BASE_HAIR:o.hide_render=True
    sc.render.engine='CYCLES';sc.cycles.samples=28;sc.cycles.use_denoising=False
    sc.render.resolution_x=360;sc.render.resolution_y=480;sc.render.resolution_percentage=100
    sc.world=bpy.data.worlds.new('Groom preview')
    sc.world.use_nodes=True
    sc.world.node_tree.nodes.get('Background').inputs[0].default_value=(.23,.25,.28,1)
    sc.world.node_tree.nodes.get('Background').inputs[1].default_value=.34
    sc.view_settings.view_transform='AgX'
    at=Vector((0,-.045,1.638))
    for name,power,location,color in [
        ('Front softbox',9,(-.30,-.46,1.95),(1,.89,.76)),
        ('Window fill',7,(.29,-.31,1.81),(.78,.89,1.)),
        ('Rim',9,(.05,.26,1.90),(1.,.75,.54))]:
        l=bpy.data.lights.new(name,'AREA');l.energy=power;l.shape='DISK';l.size=.31;l.color=color
        o=bpy.data.objects.new(name,l);sc.collection.objects.link(o);o.location=location
        o.rotation_euler=(at-o.location).to_track_quat('-Z','Y').to_euler()
    ca=bpy.data.cameras.new('Hair review');cam=bpy.data.objects.new('Hair review',ca);sc.collection.objects.link(cam);sc.camera=cam
    ca.lens=60
    for angle in (0,-60,60):
        a=radians(angle)
        cam.location=at+Vector((.54*math.sin(a),-.54*math.cos(a),.013))
        cam.rotation_euler=(at-cam.location).to_track_quat('-Z','Y').to_euler()
        sc.render.filepath=str(destination/f'{obj.name}-{angle}.png')
        bpy.ops.render.render(write_still=True)
    for o in list(bpy.data.objects):
        if o.type in {'LIGHT','CAMERA'}:bpy.data.objects.remove(o,do_unlink=True)

def main():
    args=sys.argv[sys.argv.index('--')+1:]
    source,out=map(Path,args[:2]);out.mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source.resolve()))
    body=bpy.data.objects['Skin_M_sport']
    # Use raw positions in avatar world space, not the evaluated import armature.
    mesh=body.data
    skin=BVHTree.FromPolygons([body.matrix_world@v.co for v in mesh.vertices],
                              [list(p.vertices) for p in mesh.polygons],all_triangles=True)
    styles=('side-sweep','brushed-back')
    if '--style' in args:
        style=args[args.index('--style')+1]
        if style not in styles:raise ValueError(f'Unsupported style: {style}')
        styles=(style,)
    for style in styles:
        obj=Groom(style,skin).build()
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True);bpy.context.view_layer.objects.active=obj
        target=out/f'marko-hair-{style}.glb'
        bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',use_selection=True,
                                  export_animations=False,export_yup=True,export_texcoords=False)
        print(f'{target}: {len(obj.data.vertices)} vertices, {len(obj.data.polygons)} faces, minimum Z={min(v.co.z for v in obj.data.vertices):.4f}',flush=True)
        if '--preview' in args:preview(obj,out)
        bpy.data.objects.remove(obj,do_unlink=True)

if __name__=='__main__':main()
