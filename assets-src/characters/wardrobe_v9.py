"""Tailor and simulate the v9 lounge capsules in Blender 4.3.
Invocation: blender -b assets-src/characters/humanoid.blend --python wardrobe_v9.py -- WORK
WORK prepared by pack-wardrobe-v9.mjs extract; see WARDROBE-V9.md.
"""
import json, sys, math
from collections import Counter
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from math import sin,cos,pi,exp,sqrt

work=Path(sys.argv[sys.argv.index('--')+1]); scene=bpy.context.scene
rig=next(o for o in bpy.data.objects if o.type=='ARMATURE')
rig.data.pose_position='REST'
bpy.ops.object.select_all(action='DESELECT')
for ob in scene.objects:
    if ob.type=='MESH': ob.hide_render=True
scene.render.engine='CYCLES'; scene.cycles.samples=1
scene.gravity=(0,0,-9.81)
metrics={}

def create(name,vs,fs):
    m=bpy.data.meshes.new(name);m.from_pydata(vs,[],fs);m.update()
    o=bpy.data.objects.new(name,m);scene.collection.objects.link(o)
    for p in m.polygons:p.use_smooth=True
    return o

def shader(name,color,im=None,rough=.84,sheen=.15):
    m=bpy.data.materials.new(name);m.use_nodes=True;m.diffuse_color=(*color,1)
    n=m.node_tree.nodes;l=m.node_tree.links;p=n['Principled BSDF']
    p.inputs['Base Color'].default_value=(*color,1)
    p.inputs['Roughness'].default_value=rough
    p.inputs['Sheen Weight'].default_value=sheen
    if im:
        tex=n.new('ShaderNodeTexImage');tex.image=im
        nm=n.new('ShaderNodeNormalMap');nm.inputs['Strength'].default_value=.67
        l.new(tex.outputs['Color'],nm.inputs['Color']);l.new(nm.outputs['Normal'],p.inputs['Normal'])
    return m

def bake(style):
    # A true tangent-space Blender bake from UV height microstructure on a flat swatch.
    # Macro folds are simulated geometry, not painted lighting or a diffuse texture.
    tile=create('Bake swatch',[(0,0,0),(1,0,0),(1,1,0),(0,1,0)],[(0,1,2,3)])
    layer=tile.data.uv_layers.new()
    for uv,v in zip(layer.data,tile.data.vertices):uv.uv=v.co.xy
    m=shader('Swatch source',(0.55,.55,.55));tile.data.materials.append(m)
    n=m.node_tree.nodes;l=m.node_tree.links
    uv=n.new('ShaderNodeTexCoord')
    w=n.new('ShaderNodeTexWave');w.wave_type='BANDS';w.bands_direction='X';w.inputs['Scale'].default_value=11 if style=='sweater' else 19
    a=n.new('ShaderNodeTexWave');a.wave_type='BANDS';a.bands_direction='Y';a.inputs['Scale'].default_value=19 if style=='sweater' else 23
    for node in (w,a):l.new(uv.outputs['UV'],node.inputs['Vector'])
    mul=n.new('ShaderNodeMath');mul.operation='MULTIPLY'
    l.new(w.outputs['Color'],mul.inputs[0]);l.new(a.outputs['Color'],mul.inputs[1])
    bump=n.new('ShaderNodeBump');bump.inputs['Distance'].default_value=.003 if style=='sweater' else .0012
    bump.inputs['Strength'].default_value=.40 if style=='sweater' else .33
    l.new(mul.outputs[0],bump.inputs['Height']);l.new(bump.outputs['Normal'],n['Principled BSDF'].inputs['Normal'])
    raw=bpy.data.images.new('Lounge_Normal_'+style,160,160,alpha=False)
    raw.colorspace_settings.name='Non-Color'
    im=n.new('ShaderNodeTexImage');im.image=raw;n.active=im
    bpy.ops.object.select_all(action='DESELECT');tile.select_set(True);bpy.context.view_layer.objects.active=tile
    bpy.ops.object.bake(type='NORMAL',save_mode='INTERNAL',margin=0,normal_space='TANGENT')
    raw.pack()
    bpy.data.objects.remove(tile,do_unlink=True)
    return raw

bakes={style:bake(style) for style in ('home','sweater','hoodie')}

def cloth(vs,faces,body,style):
    # Welded seam topology lets physical shear and bending propagate across the imported UV islands.
    cage=create('Cut and pinned cloth',vs,faces)
    body_c=create('Body collision form',[body.matrix_world@v.co for v in body.data.vertices],[tuple(p.vertices) for p in body.data.polygons])
    body_c.hide_render=True;body_c.modifiers.new('Skin collider','COLLISION')
    body_c.collision.thickness_outer=.004
    group=cage.vertex_groups.new(name='Shoulder and cuff pins')
    boundary=Counter(tuple(sorted((a,b))) for tri in faces for a,b in zip(tri,tri[1:]+tri[:1]))
    rim={j for edge,n in boundary.items() if n==1 for j in edge}
    for i,(x,y,z) in enumerate(vs):
        flank=exp(-((abs(x)-.13)/.098)**2-((z-1.42)/.10)**2)
        wrist=max(0,min(1,(abs(x)-.39)/.08))
        # Soft tension preserves wear ease; strongest at neckline/shoulders and cuffs.
        pin=max(.015,.99*flank,.99*wrist,.94 if i in rim and z>1.40 else 0)
        if z<1.04 and i in rim:pin=max(pin,.86)
        group.add([i],pin,'REPLACE')
    mod=cage.modifiers.new('Gravity, tension and collision','CLOTH');s=mod.settings;c=mod.collision_settings
    s.mass={'home':.22,'sweater':.38,'hoodie':.49}[style]
    s.quality=7;s.tension_stiffness=19;s.compression_stiffness=13;s.shear_stiffness=9
    s.bending_stiffness={'home':.28,'sweater':.55,'hoodie':.74}[style]
    s.vertex_group_mass=group.name;s.pin_stiffness=20;s.air_damping=3
    c.distance_min=.004;c.use_self_collision=False;c.collision_quality=4
    mod.point_cache.frame_start=1;mod.point_cache.frame_end=32
    scene.frame_set(1)
    for frame in range(2,25):
        scene.frame_set(frame)
        deps=bpy.context.evaluated_depsgraph_get();bpy.context.view_layer.update()
        if frame==24: final=[p.co.copy() for p in cage.evaluated_get(deps).data.vertices]
    deviations=[(a-b).length for a,b in zip(final,vs)]
    print(style,'cloth mean/peak mm',round(np.mean(deviations)*1000,2),round(max(deviations)*1000,2),flush=True)
    if max(deviations)<.002:raise RuntimeError('Cloth evaluation did not move')
    bvh=BVHTree.FromPolygons([body.matrix_world@v.co for v in body.data.vertices],[tuple(p.vertices) for p in body.data.polygons])
    shell=[]
    for p,orig in zip(final,vs):
        dv=p-orig
        # Fitted v8 skin and animations are already verified. Limit outliers at seams to 20 mm.
        if dv.length>.019: p=orig+dv.normalized()*.019
        q,n,i,d=bvh.find_nearest(p); signed=(p-q).dot(n)
        if d<.03 and signed<.005:p+=n*(.005-signed)
        shell.append(p)
    bpy.data.objects.remove(cage,do_unlink=True);bpy.data.objects.remove(body_c,do_unlink=True);scene.frame_set(1)
    return shell, [float(np.mean(deviations)),max(deviations)]

def make(key,sex,body,style):
    src=json.loads((work/f'shell-{key}.json').read_text())
    # glTF -> Blender right-handed Z-up, retain original skin weights and cut.
    pos=np.array(src['POSITION']).reshape(-1,3)
    normals=np.array(src['NORMAL']).reshape(-1,3)
    index=np.array(src['indices']).reshape(-1,3)
    uv=np.array(src['TEXCOORD_0']).reshape(-1,2)
    joints=np.array(src['JOINTS_0']).reshape(-1,4)
    wg=np.array(src['WEIGHTS_0']).reshape(-1,4)
    jnames=src['joints']
    weld={};src_indices=[];vs=[]
    for x,z,my in pos:
        value=(float(x),float(-my),float(z));keypos=tuple(round(t,5) for t in value)
        if keypos not in weld:weld[keypos]=len(vs);vs.append(Vector(value))
        src_indices.append(weld[keypos])
    step=[];faces=set()
    for tri in index:
        t=tuple(src_indices[i] for i in tri)
        k=tuple(sorted(t))
        if len(set(t))==3 and k not in faces:faces.add(k);step.append(t)
    drape,sim=cloth(vs,step,body,style)
    skin=BVHTree.FromPolygons([body.matrix_world@v.co for v in body.data.vertices],[tuple(p.vertices) for p in body.data.polygons])
    # Lay the old fold-over collar flat over the actual neck, then sew in
    # a shallow crew profile below. Never leave stiff points near the shoulders.
    def skinfront(x,z):
        hit,_,_,_=skin.ray_cast(Vector((x,-.55,z)),Vector((0,1,0)),1)
        return hit.y if hit else -.038
    for p in drape:
        x,y,z=p
        if abs(x)<.128 and z>1.405 and y<.015:
            t=max(0,min(1,(z-1.405)/.041))*max(0,min(1,(.128-abs(x))/.041))
            if t>0:
                by=skinfront(x,z)
                target=by-.007
                if y<target:p.y=y+(target-y)*.95*t

    outv=[]; outf=[]; tags=[]; outw=[]; outuv=[]; seen={}
    def point(p,w,tc,tag):
        k=tuple(round(c,6) for c in p),tuple(round(c,5) for c in tc),tuple(sorted((b,round(v,5)) for b,v in w if v>.00001)),tag
        if k not in seen:
            seen[k]=len(outv);outv.append(p);outw.append(w);outuv.append(tc)
        return seen[k]
    def face(items,material):
        f=tuple(point(*v,material) for v in items)
        if len(set(f))==len(f):outf.append(f);tags.append(material)
    def vert(i,offset=0):
        x,z,my=normals[i]; n=Vector((x,-my,z)).normalized()
        return (drape[src_indices[i]]+n*offset,[(jnames[j],w) for j,w in zip(joints[i],wg[i]) if w>0],(float(uv[i][0]),float(1-uv[i][1])))
    def mix(a,b,t):
        w={}
        for factor,weights in ((1-t,a[1]),(t,b[1])):
            for joint,v in weights:w[joint]=w.get(joint,0)+factor*v
        return (a[0].lerp(b[0],t),list(w.items()),tuple(x+(y-x)*t for x,y in zip(a[2],b[2])))
    def clip(points,threshold,sign,positive):
        def distance(q):
            x,y,z=q[0];return sign*x+.38*max(-.06,min(.09,z-1.31))+.10*(y+.055)-threshold
        con=[];rim=[]
        for a,b in zip(points,points[1:]+points[:1]):
            x,y=distance(a),distance(b)
            if (x>=0)==positive:con.append(a)
            if (x<0)!=(y<0):
                p=mix(a,b,x/(x-y));con.append(p);rim.append(p)
        return con,rim
    def trim(points,fn):
        output=[]
        for a,b in zip(points,points[1:]+points[:1]):
            x,y=fn(a[0]),fn(b[0])
            if x>=0:output.append(a)
            if (x<0)!=(y<0):output.append(mix(a,b,x/(x-y)))
        return output
    def shelltrim(points):
        points=trim(points,lambda p:p.z-1.050)
        # Cut away the folded raised neckline, keeping the outer shoulder.
        return trim(points,lambda p:1.445+.023*min(1,(abs(p.x)/.105)**2)+
                    .090*max(0,min(1,(abs(p.x)-.111)/.048))-p.z)
    for ids in index:
        if style=='home':
            pts=shelltrim([vert(i) for i in ids]); sign=1 if sum(q[0].x for q in pts)>=0 else -1
            base,_=clip(pts,.27,sign,True)
            loose=shelltrim([vert(i,.0064) for i in ids])
            short,_=clip(loose,.258,sign,False)
            # Add material across the actual overlap and return thickness.
            lip,rim=clip(loose,.258,sign,True)
            cuff,_=clip(lip,.273,sign,False) if lip else ([],[])
            if len(base)>=3:face(base,1)
            if len(short)>=3:face(short,0)
            if len(cuff)>=3:face(cuff,2)
            _,edge=clip(lip,.273,sign,False) if lip else ([],[])
            if len(edge)==2:
                e=[]
                for p,w,t in edge:
                    q=p.copy()
                    # Fold return to inner sleeve, perpendicular to underarm.
                    q.z+=.002 if p.z<1.324 else -.002
                    e.append((q,w,t))
                face([edge[0],edge[1],e[1],e[0]],2)
        else:
            pts=shelltrim([vert(i,.003 if style=='hoodie' else 0) for i in ids])
            if len(pts)>=3:face(pts,0)

    # Body-rest surface queried in Blender for the sewn pocket and opening at the throat.
    surface=BVHTree.FromPolygons(drape,step)
    def front(x,z):
        hit,_,_,_=surface.ray_cast(Vector((x,-.55,z)),Vector((0,1,0)),1)
        return hit.y if hit else skinfront(x,z)-.009
    chest=[('Chest',.83),('Neck',.17)]; waist=[('Hips',.30),('Spine',.64),('Chest',.06)]
    def tube(line,r,weight,material):
        rings=[]
        for i,p in enumerate(line):
            tangent=(line[min(i+1,len(line)-1)]-line[max(i-1,0)]).normalized()
            a=tangent.cross(Vector((0,1,0))).normalized()
            if a.length<.05:a=tangent.cross(Vector((1,0,0))).normalized()
            b=tangent.cross(a)
            w=weight(p) if callable(weight) else weight
            rings.append([(p+r*(cos(j*pi/3)*a+sin(j*pi/3)*b),w,(j/6,i*.16)) for j in range(6)])
        for k in range(len(rings)-1):
            for j in range(6):
                a=(j+1)%6;face([rings[k][j],rings[k][a],rings[k+1][a],rings[k+1][j]],material)
    # New level sewn waistband, following the draped shell at the stitch line
    # and the full collision form below, not the pre-existing open sawtooth edge.
    band=[]
    for row in range(5):
        t=row/4;z=1.064-t*.098
        r=[]
        for j in range(56):
            a=2*pi*j/56;direction=Vector((cos(a),sin(a),0))
            c=Vector((0,.027,1.060))
            source,n,_,_=surface.ray_cast(c+direction*.40,-direction,.42)
            if not source:source=c+direction*.15
            c.z=z
            contact,n,_,_=skin.ray_cast(c+direction*.42,-direction,.45)
            fill=contact+direction*.031 if contact else c+direction*.145
            fall=Vector((source.x,source.y,z)).lerp(fill,t*.71)
            vband=fall+direction*(.0047+.0016*sin(pi*t)-.003*t*t)
            r.append((vband,waist,((j+(.5 if row==4 else 0))/56,t)))
        band.append(r)
    for k in range(4):
        for j in range(56):
            n=(j+1)%56;face([band[k][j],band[k+1][j],band[k+1][n],band[k][n]],2 if k>1 else 0)

    # Smooth front collar insert with a shallow crew profile and a soft bound edge.
    neck_w=.112 if key=='F' else .112
    neck_z=1.450 if key=='F' else 1.446
    crew=[]
    for row in range(8):
        t=row/7; r=[]
        for j in range(25):
            q=2*j/24-1;x=neck_w*q
            z=(neck_z+.020*q*q)*(1-t)+(1.386+.056*q*q)*t
            bulge=(1-t)*.001+sin(pi*t)*.001
            # At the join, tuck the bib beneath the torso, not over it.
            y=min(front(x,z)-.0007,skinfront(x,z)-.007)-bulge+.006*t**7
            r.append((Vector((x,y,z)),chest,(j/24,t)))
        crew.append(r)
    for k in range(7):
        for j in range(24):
            face([crew[k][j],crew[k+1][j],crew[k+1][j+1],crew[k][j+1]],0)
    tube([p[0] for p in crew[0]],.0026 if style=='home' else .0035,chest,2)

    if style=='hoodie':
        # Open, double-facing hood, rolled down behind the neck.  A true shaped throat
        # seam and folded rim identify it from both the front and back.
        zfit=.008 if key=='F' else 0
        hood=[]; width=.118 if key=='F' else .128
        rows,around=12,23
        for row in range(rows):
            t=row/(rows-1);r=[]
            for j in range(around):
                a=-1.60+3.20*j/(around-1); mid=cos(a)
                x=width*sin(a)*(.67+.33*sin(t*pi/2))
                y=.050+(.080+.046*sin(pi*t))*mid + .014*sin(pi*t)-.045*(1-mid)
                z=1.397+zfit+.092*t-.023*mid*sin(pi*t*.68)-.031*(1-mid)*t
                y+=.004*cos(a*7+t*4)*sin(pi*t)
                r.append((Vector((x,y,z)),[('Chest',.92-.24*t),('Neck',.08+.24*t)],(j/(around-1),t)))
            hood.append(r)
        for k in range(rows-1):
            for j in range(around-1):
                face([hood[k][j],hood[k+1][j],hood[k+1][j+1],hood[k][j+1]],0)
        tube([p[0] for p in hood[-1]],.0054,chest,2)
        for s in (-1,1):
            x0=.044*s;z0=1.43+zfit
            collar=[Vector((x0,front(x0,z0)-.014,z0)),Vector((s*.064,front(s*.064,z0+.011)-.011,z0+.011)),
                    Vector((s*.094,-.018,1.470+zfit)),hood[-1][0 if s<0 else -1][0]]
            tube(collar,.0054,chest,2)
            cord=[]
            for k in range(9):
                t=k/8;x=x0+s*(.011*sin(t*2.7)+.008*t);z=z0-(.135 if s<0 else .109)*t
                cord.append(Vector((x,front(x,z)-.014-.007*sin(pi*t),z)))
            tube(cord,.0019,chest,3);tube(cord[-2:],.0025,chest,2)
        # Kangaroo pocket, with shaped hand entrances and true raised binding.
        pocket=[]
        for row in range(5):
            t=row/4;z=1.048+t*.149;w=.111-.054*t
            r=[]
            for col in range(9):
                q=2*col/8-1;x=w*q
                y=front(x,z)-.004-.011*sin(pi*t)*(.56+.44*cos(q*pi/2))
                r.append((Vector((x,y,z-.015*abs(q)*t)),waist,(col/8,t)))
            pocket.append(r)
        for k in range(4):
            for j in range(8):face([pocket[k][j],pocket[k][j+1],pocket[k+1][j+1],pocket[k+1][j]],0)
        for j in (0,-1):tube([x[j][0] for x in pocket],.0037,waist,2)
    name=f'Wardrobe_{key}_{style}';ob=create(name,outv,outf)
    # Recompute geometric normals across exported UV seams by shared spatial position.
    # Material seams, e.g. rolled cuff, intentionally need not share normals.
    avg={}
    for p,w,n in zip(outv,outw,[v.normal for v in ob.data.vertices]):
        k=tuple(round(v,5) for v in p);avg[k]=avg.get(k,Vector())+n
    ob.data.normals_split_custom_set_from_vertices([avg[tuple(round(v,5) for v in p)].normalized() for p in outv])
    colors={'home':[(.32,.19,.22),(.64,.62,.56),(.23,.135,.16),(.3,.3,.3)],
            'sweater':[(.24,.32,.28),(.24,.32,.28),(.21,.28,.24),(.22,.22,.22)],
            'hoodie':[(.28,.32,.44),(.28,.32,.44),(.22,.25,.35),(.55,.53,.49)]}[style]
    for i,(suffix,c) in enumerate(zip(('Shell','Layer','Binding','Cord'),colors)):
        ma=shader(f'Clothing_Lounge_{style}_{suffix}',c,bakes[style],rough=.87 if style!='home' else .82)
        if style=='hoodie':ma.use_backface_culling=False
        ob.data.materials.append(ma)
    layer=ob.data.uv_layers.new()
    for poly,tag in zip(ob.data.polygons,tags):
        poly.material_index=tag
        for loop in poly.loop_indices:
            u,v=outuv[ob.data.loops[loop].vertex_index]
            layer.data[loop].uv=(u,v)
    group={}
    for i,ww in enumerate(outw):
        selected=sorted(ww,key=lambda p:-p[1])[:4];total=sum(y for x,y in selected)
        for bone,weight in selected:
            if bone not in group:group[bone]=ob.vertex_groups.new(name=bone)
            group[bone].add([i],weight/total,'REPLACE')
    ob.parent=rig; mod=ob.modifiers.new('Shared avatar skeleton','ARMATURE');mod.object=rig
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active=ob
    for n in (ob,rig):n.hide_set(False);n.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(work/f'outfit-{sex}-{style}.glb'),export_format='GLB',use_selection=True,
        export_animations=False,export_skins=True,export_morph=False,export_all_influences=False,export_texcoords=True,
        export_normals=True,export_tangents=False,export_image_format='AUTO')
    metrics[f'{sex}-{style}']={'simulationPeakMeters':sim[1],'simulationMeanMeters':sim[0],'triangles':sum(len(f)-2 for f in outf)}
    bpy.data.objects.remove(ob,do_unlink=True)
for k,sex,name in [('F','woman','Female_Body'),('M','man','Male_Body')]:
    for style in ('sweater','home','hoodie'):make(k,sex,bpy.data.objects[name],style)
(work/'wardrobe-metrics.json').write_text(json.dumps(metrics,indent=2)+'\n')
