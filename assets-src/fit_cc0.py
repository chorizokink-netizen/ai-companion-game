"""Fit selected CC0 MakeHuman clothing/hair to original-index morphed bodies in Blender."""
import os, re, json, zipfile, pathlib, sys, tempfile, math
from collections import defaultdict
import bpy, bmesh, numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from build_wardrobe import meshobj,use_weights,skin_source,garment,hairstyle,MODELS,HAIRS,material,fabric
args=sys.argv[sys.argv.index('--')+1:]
pack, morph, output=args[:3]
archive=zipfile.ZipFile(pack)
coords=json.load(open(morph))
style_map={
 'F':['female_casualsuit02','male_casualsuit01','female_elegantsuit01','female_sportsuit01'],
 'M':['male_casualsuit06','male_casualsuit01','male_casualsuit03','female_sportsuit01']}
hair_map=['short02','short04','bob01','ponytail01']
cache={}
used=set()
def loadfile(path):
    used.add(path)
    return archive.read(path)
def tex(path,imgkind,folder):
    if (path,imgkind) in cache:return cache[path,imgkind]
    content=loadfile(path)
    filename=os.path.join(folder,os.path.basename(path))
    with open(filename,'wb') as f:f.write(content)
    im=bpy.data.images.load(filename)
    im.name=path.replace('/','_')
    if imgkind=='normal':im.colorspace_settings.name='Non-Color'
    lim=768 if imgkind=='cloth' else 512
    w,h=im.size
    if max(w,h)>lim:im.scale(round(w*lim/max(w,h)),round(h*lim/max(w,h)))
    if imgkind=='hair':
        a=np.empty(im.size[0]*im.size[1]*4,dtype=np.float32);im.pixels.foreach_get(a);a=a.reshape((-1,4))
        gray=(a[:,0]*.25+a[:,1]*.62+a[:,2]*.13)
        a[:,0]=np.minimum(1,gray*1.04);a[:,1]=gray*.89;a[:,2]=gray*.74
        im.pixels.foreach_set(a.ravel());im.update()
    # Persist downsizing in Blender packed image, not original file.
    im.filepath_raw=filename;im.file_format='PNG';im.save();im.pack()
    cache[path,imgkind]=im
    return im

def material_for(rel,tag,folder,kind):
    lines=loadfile(rel.rsplit('.',1)[0]+'.mhmat').decode().splitlines()
    m=material(tag,(.23,.20,.17) if kind=='hair' else (.3,.28,.24),.66 if kind=='hair' else .82)
    m.use_backface_culling=False
    n=m.node_tree.nodes; l=m.node_tree.links; p=n['Principled BSDF']
    if kind=='hair':p.inputs['Roughness'].default_value=.59
    else:p.inputs['Sheen Weight'].default_value=.18
    kv=dict(x.split(None,1) for x in lines if x.split() and x.split()[0] in ('diffuseTexture','normalmapTexture'))
    prefix=rel.rsplit('/',1)[0]+'/'
    if 'diffuseTexture' in kv:
        t=n.new('ShaderNodeTexImage');t.image=tex(prefix+kv['diffuseTexture'],kind,folder)
        l.new(t.outputs['Color'],p.inputs['Base Color'])
        if kind=='hair':
            a=n.new('ShaderNodeMath');a.operation='GREATER_THAN';a.inputs[1].default_value=.36
            l.new(t.outputs['Alpha'],a.inputs[0]);l.new(a.outputs[0],p.inputs['Alpha'])
    if kind!='hair' and 'normalmapTexture' in kv:
        t=n.new('ShaderNodeTexImage');t.image=tex(prefix+kv['normalmapTexture'],'normal',folder)
        norm=n.new('ShaderNodeNormalMap');norm.inputs['Strength'].default_value=.57
        l.new(t.outputs['Color'],norm.inputs['Color']);l.new(norm.outputs['Normal'],p.inputs['Normal'])
    return m

def fit(body,rig,g,source,kind,out_name,folder):
    prefix=('hair/' if kind=='hair' else 'clothes/')+source+'/'+source
    mh=loadfile(prefix+'.mhclo').decode().splitlines()
    obj=loadfile(prefix+'.obj').decode().splitlines()
    vmap={};s=[1,1,1];target=coords['Female' if g=='F' else 'Male'];t=[Vector(v) for v in target['verts']]
    deleting=set(); mode=None
    for line in mh:
        a=line.split()
        if not a or a[0]=='#':continue
        if a[0] in ('x_scale','y_scale','z_scale'):
            i=('x_scale','y_scale','z_scale').index(a[0]);axis=(0,2,1)[i]
            s[i]=abs(t[int(a[1])][axis]-t[int(a[2])][axis])/float(a[3])
        if a[0]=='verts':mode='verts';continue
        if a[0]=='material':continue
        if a[0]=='delete_verts':mode='delete';continue
        if a[0].isdecimal():
            if mode=='verts':
                if len(a)==1:vmap[len(vmap)]=t[int(a[0])].copy()
                elif len(a)==9:
                    j=list(map(int,a[:3]));u=list(map(float,a[3:]))
                    vmap[len(vmap)]=sum((t[i]*w for i,w in zip(j,u[:3])),Vector())+Vector((u[3]*s[0],-u[5]*s[2],u[4]*s[1]))
                else:raise ValueError((source,a))
            if mode=='delete':
                for p in re.finditer(r'(\d+)(?:\s*-\s*(\d+))?',line):
                    k=int(p[1]);kk=int(p[2]) if p[2] else k;deleting.update(range(k,kk+1))
        elif a[0]!='verts': mode=None
    vs=[vmap[i] for i in range(len(vmap))]
    fs=[];uvs=[];uv=[]
    if not vs:raise ValueError(f'No coordinates fitted for {source}')
    for line in obj:
        a=line.split()
        if not a:continue
        if a[0]=='vt':uvs.append(tuple(map(float,a[1:3])))
        if a[0]=='f':
            parse=[part.split('/') for part in a[1:]]
            fs.append(tuple(int(p[0])-1 for p in parse))
            uv.append(tuple(uvs[int(p[1])-1] for p in parse))
    mat=material_for(prefix+'.mhclo',('Hair_' if kind=='hair' else 'Clothing_')+source,folder,kind)
    o=meshobj(out_name,vs,fs,[mat]);lay=o.data.uv_layers.new(name='TexCoord')
    for p,p_uv in zip(o.data.polygons,uv):
        for li,coord in zip(p.loop_indices,p_uv):lay.data[li].uv=coord
    if kind=='hair':
        weights=[[('Head',1)]]*len(vs)
    else:
        pos,ww=skin_source(body);kd=KDTree(len(pos))
        for i,v in enumerate(pos):kd.insert(v,i)
        kd.balance();weights=[]
        for v in vs:
            found=kd.find_n(v,4);total=defaultdict(float)
            for _,i,d in found:
                for n,w in ww[i]:total[n]+=w/max(.002,d)**2
            weights.append(list(total.items()))
    if source=='male_casualsuit01' or (kind=='hair' and len(fs)>2200):
        bpy.context.view_layer.objects.active=o
        mod=o.modifiers.new('Phone triangle budget','DECIMATE');mod.ratio=(.32 if kind!='hair' else .50);mod.use_collapse_triangulate=True
        # Apply after binding, so interpolated skin weights remain part of the simplified mesh.
        use_weights(o,rig,weights)
        bpy.ops.object.modifier_apply(modifier=mod.name)
    else:use_weights(o,rig,weights)
    return o, deleting

def connected_components(mesh):
    graph=defaultdict(set)
    for e in mesh.edges:
        a,b=e.vertices;graph[a].add(b);graph[b].add(a)
    available=set(range(len(mesh.vertices)));out=[]
    while available:
        i=available.pop();st=[i];group={i}
        while st:
            a=st.pop();new=graph[a]&available
            st.extend(new);group.update(new);available.difference_update(new)
        out.append(group)
    return out

def top_component(o,vg):
    return min(o.data.vertices[i].co.z for i in vg)>.71 and max(o.data.vertices[i].co.z for i in vg)>.99

def keep_part(o,upper):
    delv=set()
    for c in connected_components(o.data):
        # The mesh islands are physically separate at the top/bottom hems.
        if top_component(o,c)!=upper:delv.update(c)
    bm=bmesh.new();bm.from_mesh(o.data);bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm,geom=[bm.verts[i] for i in delv],context='VERTS')
    bm.to_mesh(o.data);bm.free()

def set_knit(o,g):
    knit=fabric.copy();knit.name='Clothing_Knit_'+g;knit.diffuse_color=(.25,.126,.075,1) if g=='F' else (.086,.233,.190,1)
    inp=knit.node_tree.nodes.get('Principled BSDF').inputs
    inp['Base Color'].default_value=knit.diffuse_color;inp['Roughness'].default_value=.94
    inp['Sheen Weight'].default_value=.32
    # Regular stitched chevrons in tangent space. Texture only encodes microgeometry.
    name='Knit stitches'
    im=bpy.data.images.get(name)
    if not im:
        im=bpy.data.images.new(name,256,256,alpha=False);im.colorspace_settings.name='Non-Color'
        yy,xx=np.mgrid[0:256,0:256];u=xx/16;v=yy/13;peak=np.abs((u%1)*2-1)
        dx=.10*np.sin(u*2*np.pi)+.04*np.sin((v+peak*.68)*2*np.pi)
        dy=.135*np.cos((v+peak*.68)*2*np.pi)
        img=np.stack((.5+dx*.5,.5+dy*.5,(1+np.sqrt(1-dx*dx-dy*dy))*.5,np.ones_like(dx)),axis=-1)
        im.pixels.foreach_set(img.astype(np.float32).ravel());im.update();im.pack()
    for node in knit.node_tree.nodes:
        if node.type=='TEX_IMAGE':node.image=im
        if node.type=='NORMAL_MAP':node.inputs['Strength'].default_value=.49
    o.data.materials.append(knit)
    top=set().union(*(c for c in connected_components(o.data) if top_component(o,c)))
    uv=o.data.uv_layers.active
    for p in o.data.polygons:
        if all(i in top for i in p.vertices) or (not top and sum(o.data.vertices[i].co.z for i in p.vertices)/len(p.vertices) > .987):
            p.material_index=len(o.data.materials)-1
            for li in p.loop_indices:
                q=o.data.vertices[o.data.loops[li].vertex_index].co
                uv.data[li].uv=(math.atan2(q.y+.027,q.x)*.91,q.z*5)

def home_shirt(o,g):
    m=o.data.materials[0].copy(); m.name='Clothing_Home_Tee_'+g
    col=(.225,.285,.221,1) if g=='F' else (.365,.432,.480,1)
    p=m.node_tree.nodes['Principled BSDF']
    for link in list(p.inputs['Base Color'].links):m.node_tree.links.remove(link)
    p.inputs['Base Color'].default_value=col
    p.inputs['Roughness'].default_value=.91
    m.diffuse_color=col
    o.data.materials.append(m)
    top=set().union(*(c for c in connected_components(o.data) if top_component(o,c)))
    for p in o.data.polygons:
        if all(i in top for i in p.vertices):
            p.material_index=len(o.data.materials)-1

def mask_skin(body,rig,g,style,deleting,external,outfit):
    clone=body.copy();clone.data=body.data.copy();bpy.context.collection.objects.link(clone)
    clone.name='Skin_'+g+'_'+style
    bm=bmesh.new();bm.from_mesh(clone.data);bm.verts.ensure_lookup_table()
    if external:
        t=coords['Female' if g=='F' else 'Male']['verts']
        k=KDTree(len(t))
        for i,v in enumerate(t):k.insert(v,i)
        k.balance()
        candidates={v.index for v in bm.verts if k.find(clone.matrix_world@v.co)[1] in deleting}
    else:
        s=[outfit.matrix_world@v.co for v in outfit.data.vertices];k=KDTree(len(s))
        for i,v in enumerate(s):k.insert(v,i)
        k.balance();candidates={v.index for v in bm.verts if k.find(clone.matrix_world@v.co)[2]<.019 and v.co.z<1.46}
    # Keep one ring at the silhouette edge and small UV islands; this only removes buried skin.
    faces=[p for p in bm.faces if all(v.index in candidates for v in p.verts)]
    if faces:bmesh.ops.delete(bm,geom=faces,context='FACES')
    bm.to_mesh(clone.data);bm.free()
    return clone
os.makedirs(os.path.dirname(output),exist_ok=True)
with tempfile.TemporaryDirectory(prefix='companion-cc0-') as tmp:
    for body_name,g in [('Female_Body','F'),('Male_Body','M')]:
        body=bpy.data.objects[body_name];rig=next(m.object for m in body.modifiers if m.type=='ARMATURE')
        for style,asset in zip(MODELS,style_map[g]):
            if asset:o,mask=fit(body,rig,g,asset,'cloth',f'Outfit_{g}_{style}',tmp)
            else:o,mask=garment(body,rig,g,style),set()
            if style=='home':home_shirt(o,g)
            if style=='sweater':set_knit(o,g)
            if style=='sport' and g=='M':
                keep_part(o,False)
                upper,m2=fit(body,rig,g,'male_casualsuit06','cloth','Temp_sports_tee',tmp)
                keep_part(upper,True)
                sport=material_for('clothes/male_casualsuit06/male_casualsuit06.mhclo','Clothing_Sport_Tee',tmp,'cloth')
                upper.data.materials[0]=sport
                pe=sport.node_tree.nodes['Principled BSDF']
                pe.inputs['Base Color'].default_value=(.117,.174,.26,1)
                for link in list(pe.inputs['Base Color'].links):sport.node_tree.links.remove(link)
                bpy.ops.object.select_all(action='DESELECT');o.select_set(True);upper.select_set(True)
                bpy.context.view_layer.objects.active=o;bpy.ops.object.join()
                t=coords['Male']['verts'];mask={i for i in mask if t[i][2]<1.0}|{i for i in m2 if t[i][2]>=.94}
            mask_skin(body,rig,g,style,mask,bool(asset),o)
        for style,asset in zip(HAIRS,hair_map):
            o,_=fit(body,rig,g,asset,'hair',f'Hair_{g}_{style}',tmp)
    bpy.ops.wm.save_as_mainfile(filepath=output,compress=True)
with open(output+'.sources.json','w') as f:json.dump(sorted(used),f,indent=2)
