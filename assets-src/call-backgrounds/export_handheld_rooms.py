"""Bake the #70 Blender scenes to one indexed, unlit draw per room.

Run the original mira_kitchen.py or marko_loggia.py with --handheld; both day
and evening must be selected. No stock or generated images. Bespoke meshes
extend the part of the room behind the original portrait camera.
"""
import json
import math
import struct
from array import array
from pathlib import Path

import bpy
from mathutils import Vector

ORIGIN = 4.05
ROOMS = {'kitchen': 'mira-kitchen', 'loggia': 'marko-loggia'}


def material(name, color, roughness=.8):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = roughness
    return m


def furniture(name, material, center, size, bevel=0, angle=0):
    # Author directly in floor-plan (Three) coordinates. Authoring root is the
    # standing actor at floor height. Convert to the room Blender frame.
    x, y, z = center
    sx, sy, sz = size
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, ORIGIN-z, y))
    obj = bpy.context.object
    obj.name = name
    obj.scale = sx, sz, sy
    obj.rotation_euler.z = -angle
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(material)
    if bevel:
        b = obj.modifiers.new('Softened furniture edge', 'BEVEL')
        b.width = bevel
        b.segments = 2
        obj.modifiers.new('Weighted normals', 'WEIGHTED_NORMAL')
    return obj


def extensions(room):
    mats = bpy.data.materials
    if room == 'kitchen':
        # Give the model’s natural walking arm swing clearance at the bench.
        # Move the original window / cabinet wall as one coordinated assembly,
        # not just the visible countertop. Keep the table in the open floor.
        wall_assembly=('Left wall','Right plaster wall','Plaster below window',
                       'Plaster above window','Window ','Cabinetry plinth','Sage inset cabinet',
                       'Raised door panel','Cast brass door pull','Oat quartz worktop',
                       'Grout substrate','Ceramic backsplash','Wheel-thrown herb pot','Soil in planted pot',
                       'Arched herb stem','Kitchen herb leaf','Enamel kettle body','Kettle lid',
                       'Walnut kettle lid knob','Black arch kettle handle','Gentle curved kettle spout',
                       'Kettle spout cuff','Rounded oak mug shelf','Soft-black shelf bracket',
                       'Cool soft window key','Pale daylight bounce')
        for obj in list(bpy.context.scene.objects):
            pts=obj.data.splines[0].bezier_points if obj.type=='CURVE' else None
            shelf_mug=(obj.name.startswith(('Hollow glazed mug','Glazed mug D-handle')) and
                       (pts[0].co.y if pts else obj.location.y)>4.4)
            if shelf_mug or obj.name.startswith(wall_assembly):
                obj.location.y+=.52
            if obj.name.startswith('Soft-black shelf bracket'):
                # Fastener just touches the shelf instead of cutting through.
                obj.location.z-=.012
            if obj.name.startswith(('Perimeter side wall','Limewash ceiling')):
                obj.location.y+=.26
                obj.scale.y*=1+.52/4.2
        # The camera in #70 never faced this direction. Close the kitchen and
        # put a window bench against the rear work area, clear of the aisle.
        plaster = mats['Chalk limewash']
        oak = mats['Oiled honey oak']
        ash = mats['Smoked oak trim']
        floor = mats['Parchment oak flooring']
        olive = mats['Muted olive cabinet paint']
        textile = material('Window bench loden textile',(.095,.132,.078))
        rust = material('Muted terracotta linen cushion',(.29,.103,.071))
        for x in (-2.80, 2.80):
            furniture('Front limewash return',plaster,(x,1.66,1.935),(.14,3.32,1.78))
            furniture('Oak wall base trim',oak,(x*.988,.087,1.34),(.045,.15,3.0),.005)
        furniture('Entry wall plaster',plaster,(0,1.66,2.81),(5.62,3.32,.15))
        furniture('Seamless kitchen loft ceiling',plaster,(0,3.34,1.94),(5.62,.12,1.83))
        furniture('Shaker trim, inner face',oak,(1.25,1.10,2.711),(1.04,2.20,.06),.018)
        furniture('Shaker kitchen door',olive,(1.25,1.10,2.669),(.89,2.12,.045),.016)
        furniture('Raised upper door field',olive,(1.25,1.55,2.636),(.70,.93,.018),.02)
        furniture('Raised lower door field',olive,(1.25,.48,2.636),(.70,.66,.018),.02)
        furniture('Warm brass door latch',mats['Aged brass'],(.91,1.05,2.58),(.091,.027,.077),.013)
        for i in range(32):
            x=-2.77+i*.175
            furniture('Continued oak plank',floor,(x,-.027,2.64),(.173,.055,.69),.001)
        furniture('Window bench ash frame',ash,(-.84,.22,-.74),(1.05,.37,.45),.026)
        furniture('Padded window bench broad seat',textile,(-.83,.431,-.69),(1.10,.09,.55),.042)
        furniture('Padded window bench back',textile,(-.83,.665,-.96),(1.09,.44,.101),.041)
        furniture('Hand-stitched cushion',rust,(-1.22,.67,-.873),(.31,.33,.13),.048,.09)
        # High breakfast console, top surface 1.105 m. Phone at (+.12,1.16,.74)
        # stays above its near edge without hiding the portrait shoulders.
        furniture('Breakfast console oak top',oak,(.56,1.08,.90),(1.09,.05,.51),.019)
        furniture('Breakfast console dark apron',olive,(.58,1.00,.92),(1.00,.14,.40),.016)
        for x in (.12,1.00):
            for z in (.734,1.074):
                furniture('Breakfast console tapered ash leg',ash,(x,.48,z),(.054,.97,.052),.009)
        # Move the existing #70 table as an intact furnishing, out of the way
        # of the west-side bench route.
        for obj in list(bpy.context.scene.objects):
            if obj.name.startswith(('Oval kitchen table','Shaped kitchen table','Linen table runner',
                                    'Shallow clay fruit bowl','Golden pear')):
                obj.location.x += .44
            if obj.name.startswith(('Hollow glazed mug','Glazed mug D-handle')) and (
                obj.location.y < 4.3 and ((obj.type=='MESH' and obj.location.y > 1) or
                (obj.type=='CURVE' and obj.data.splines[0].bezier_points[0].co.y < 4.3))):
                obj.location.x += .44
            if obj.name.startswith(('Recessed glowing','Folded brass pendant','Pendant brass cord',
                                    'Warm pendant pool','Warm shade wall spill','Soft simulated table')):
                obj.location.x += .44
    else:
        # Keep the glazed #70 back wall, city, beanbag, string lights and
        # handmade brick; extend the narrow entry physically.
        for obj in list(bpy.context.scene.objects):
            obj.location.x *= 1.9
            obj.scale.x *= 1.9
            if obj.name=='Sky beyond urban distance':
                # The narrow #70 portrait never aimed up through the glazing.
                # Cover the full solid angle with the original modeled sky.
                obj.scale.x*=1.34;obj.scale.z*=5.8
            if obj.name.startswith(('Rounded dark ash side table','Tapered round ash leg',
                                    'Unglazed terracotta bay pot','Clay pot rim','Earth inside pot',
                                    'Bay twig','Creased bay leaf','Leaf midrib')):
                obj.location.x -= .12
                obj.location.y += .23
                if not obj.name.startswith(('Rounded dark ash side table','Tapered round ash leg')):
                    obj.location.x+=.145
            if obj.name.startswith(('Hand-profiled fabric sack','Lower stitched beanbag seam','Upper outer beanbag welt')):
                # These author directly in room coordinates; narrow the seat
                # by 8% and bring its front inside the designated sit point.
                obj.scale.x *= .92
                obj.location.x -= .20
                obj.location.y -= .10
        plaster=mats['Unbleached sand lime plaster']
        ash=mats['Oiled smoked ash']
        ceiling=mats['Warm plaster overhead']
        steel=mats['Graphite powdercoat']
        colored=mats['Deep petrol blue woven beanbag']
        brick=mats['Russet brown stripped brick']
        grout=mats['Sandstone mortar']
        furniture('Front loggia brick substrate',grout,(-1.083,1.47,1.364),(.512,2.94,2.75))
        for row in range(22):
            y=.09+row*.118
            for col in range(11):
                z=.059+col*.241-(row%2)*.12
                if z<.015: continue
                furniture('Entry-side hand-laid return brick',brick,(-.809,y,z),(.059,.106,.227),.006)
        furniture('Front loggia plaster return',plaster,(1.218,1.47,1.62),(.36,2.94,2.91))
        furniture('Loggia entry plaster and door casing',plaster,(.092,1.31,2.99),(2.80,2.62,.15))
        furniture('Loggia entry continued ceiling',ceiling,(.07,2.59,2.13),(2.59,.12,1.98))
        furniture('Loggia entry continued deck',ash,(.095,.02,2.295),(2.85,.08,1.39))
        for j in range(10):
            furniture('Loggia entry deck seam',steel,(-1.159+j*.2736,.064,2.26),(.012,.003,1.44))
        furniture('Loggia entry door',colored,(-.105,1.10,2.89),(1.10,2.18,.08),.018)
        furniture('Loggia door lower panel',ash,(-.105,.517,2.829),(.91,.81,.053),.019)
        furniture('Loggia door upper panel',colored,(-.105,1.54,2.829),(.91,1.02,.051),.015)
        furniture('Door handle',steel,(.32,1.065,2.79),(.137,.033,.039),.01)
        # Narrow smoked-ash console wall shelf; top at 1.105 m, view clear.
        furniture('Phone-height smoked-ash console',ash,(-.446,1.08,.875),(.798,.05,.46),.016)
        for z in (.73,1.008):
            furniture('Wall console triangular bracket rail',steel,(-.755,.935,z),(.051,.29,.035),.008)
            furniture('Wall console shelf support',steel,(-.491,1.036,z),(.55,.029,.035),.008)


def detail_channel(name):
    """Match the actual surface, not the prop's generic material slot."""
    name=name.lower()
    if any(w in name for w in ('woven','textile','linen','cotton','fabric')):
        return 2
    if 'flooring' in name:
        return 6
    if 'oak' in name or 'oiled smoked ash' in name:
        return 1
    if any(w in name for w in ('brick','quartz','terracotta','glazed tile','ceramics','speckle-glaze')):
        return 3
    if any(w in name for w in ('plaster','limewash','mortar','grout','overhead','cabinet paint')):
        return 4
    return 0


class HandheldExporter:
    def __init__(self, room, out):
        self.room = room
        self.out = Path(out)
        self.mesh = None
        self.colors = {}
        self.ao = None

    def prepare(self):
        scene = bpy.context.scene
        extensions(self.room)
        scene.cycles.samples = 20
        scene.cycles.use_denoising = False
        scene.cycles.use_adaptive_sampling = False
        scene.cycles.max_bounces = 5
        scene.render.bake.target = 'VERTEX_COLORS'
        scene.render.bake.use_clear = True
        objects = []
        for obj in list(scene.objects):
            if obj.type not in {'MESH','CURVE'}: continue
            if obj.name.startswith('Floor-to-ceiling city glass'):
                # Preserve the physical mullions and skyline, skip the
                # practically invisible sheet rather than alpha-sort.
                bpy.data.objects.remove(obj, do_unlink=True)
                continue
            objects.append(obj)
            for mod in obj.modifiers:
                if mod.type=='BEVEL' and ('Door' not in obj.name and 'bench' not in obj.name):mod.segments=1
            if obj.type=='CURVE':
                obj.data.resolution_u=4
                obj.data.bevel_resolution=0
            elif obj.name.startswith(('Far garden canopy','Kitchen herb leaf','Soil in planted pot')):
                mod=obj.modifiers.new('Distant silhouette LOD','DECIMATE');mod.ratio=.25
        bpy.context.view_layer.update()
        dep=bpy.context.evaluated_depsgraph_get()
        vertices=[]; polys=[]; smooth=[]; materials=[]; ids=[]; coords=[]
        for ob in objects:
            src=ob.evaluated_get(dep)
            mesh=bpy.data.meshes.new_from_object(src, depsgraph=dep)
            if not mesh.vertices:
                bpy.data.meshes.remove(mesh); continue
            def normco(v):
                return tuple((v[k]-box[k][0])*inverse[k] for k in range(3))
            box=[(min(v.co[k] for v in mesh.vertices),max(v.co[k] for v in mesh.vertices)) for k in range(3)]
            inverse=[1/max(1e-8,hi-lo) for lo,hi in box]
            head=len(vertices)
            for v in mesh.vertices:
                vertices.append(ob.matrix_world@v.co)
                coords.append(normco(v.co))
            exterior=ob.name.startswith(('Far sky','Sky beyond','Pendant','Draped festoon','Layered high-rise'))
            for p in mesh.polygons:
                m=mesh.materials[p.material_index]
                if m not in materials:materials.append(m)
                mi=materials.index(m)
                if ob.name.startswith('Occupied city room') and p.normal.y>=-.9:continue
                # Subdivide broad face interiors, never the slim bevel strips.
                # This gives contact gradients without quadratically refining
                # every bevel or extending light topology into the skyline.
                if len(p.vertices)==4 and p.area>.32 and not exterior and not p.use_smooth:
                    a,b,c,d=(mesh.vertices[v].co for v in p.vertices)
                    nu,nv=(max(1,math.ceil((p-q).length/.26)) for p,q in ((a,b),(a,d)))
                    first=len(vertices)
                    for iy in range(nv+1):
                        l,r=a.lerp(d,iy/nv),b.lerp(c,iy/nv)
                        for ix in range(nu+1):
                            v=l.lerp(r,ix/nu)
                            vertices.append(ob.matrix_world@v);coords.append(normco(v))
                    for iy in range(nv):
                        for ix in range(nu):
                            k=first+iy*(nu+1)+ix
                            polys.append((k,k+1,k+nu+2,k+nu+1));ids.append(mi);smooth.append(False)
                else:
                    polys.append(tuple(head+v for v in p.vertices));ids.append(mi);smooth.append(p.use_smooth)
            bpy.data.meshes.remove(mesh)
        for ob in objects:bpy.data.objects.remove(ob,do_unlink=True)
        self.mesh=bpy.data.meshes.new(ROOMS[self.room]+' low draw mesh')
        self.mesh.from_pydata(vertices,[],polys);self.mesh.update()
        ob=bpy.data.objects.new(ROOMS[self.room]+' vertex-light bake',self.mesh)
        scene.collection.objects.link(ob)
        for m in materials:
            self.mesh.materials.append(m)
            if not m or not m.use_nodes:continue
            nodes=m.node_tree.nodes
            edges=m.node_tree.links
            coord=nodes.new('ShaderNodeAttribute');coord.attribute_name='room_local'
            for node in list(nodes):
                if node.type=='TEX_COORD':
                    for edge in list(node.outputs['Generated'].links):
                        edges.new(coord.outputs['Vector'],edge.to_socket)
                if node.type=='TEX_NOISE' and not node.inputs['Vector'].is_linked:
                    edges.new(coord.outputs['Vector'],node.inputs['Vector'])
        for p,index,soft in zip(self.mesh.polygons,ids,smooth):
            p.material_index=index;p.use_smooth=soft
        attr=self.mesh.attributes.new('room_local','FLOAT_VECTOR','POINT')
        attr.data.foreach_set('vector',array('f',(x for coord in coords for x in coord)))
        for selected in bpy.context.selected_objects:selected.select_set(False)
        ob.select_set(True);bpy.context.view_layer.objects.active=ob
        self.mesh.calc_loop_triangles()
        print('Room mesh',self.room,len(vertices),'vertices',len(self.mesh.loop_triangles),'triangles',flush=True)

    def bake(self, mode):
        if self.mesh is None:
            self.prepare()
            # Capture local soft contact darkening separately so it survives
            # the room's noise-reduced, aesthetically directed bounce floor.
            bpy.context.scene.world.light_settings.distance=.34
            occlusion=self.mesh.color_attributes.new(name='local contact',type='FLOAT_COLOR',domain='CORNER')
            self.mesh.color_attributes.active_color=occlusion
            bpy.ops.object.bake(type='AO',target='VERTEX_COLORS')
            self.ao=array('f',[0])*(4*len(self.mesh.loops))
            occlusion.data.foreach_get('color',self.ao)
            self.mesh.color_attributes.remove(occlusion)
        bpy.context.scene.cycles.samples=24
        attr=self.mesh.color_attributes.new(name=mode,type='FLOAT_COLOR',domain='CORNER')
        self.mesh.color_attributes.active_color=attr
        bpy.ops.object.bake(type='COMBINED',target='VERTEX_COLORS',
                            pass_filter={'DIRECT','INDIRECT','DIFFUSE','GLOSSY','EMIT','TRANSMISSION'})
        raw=array('f',[0])*(4*len(self.mesh.loops))
        attr.data.foreach_get('color',raw)
        # The browser meters these linear pixels together with the avatar.
        # Compress highlights for the original AgX roll-off; quantize only
        # after storing a sqrt encoding to retain dark evening gradation.
        gain=(1.34 if self.room=='loggia' else .92) if mode=='day' else (.57 if self.room=='loggia' else 1.0)
        colors=[None]*len(self.mesh.loops)
        # Sparse vertex transport is excellent for soft room bounce but can
        # place a hard dark footprint in one corner of a long triangle. Mix
        # with a continuous broad bounce on flat plaster, and keep a smaller
        # bounce floor on real fixtures. Colors remain linear until packed.
        day=mode=='day'
        for face in self.mesh.polygons:
            m=self.mesh.materials[face.material_index]
            name=m.name.lower()
            emits=any(node.type=='EMISSION' or (
                      node.type=='BSDF_PRINCIPLED' and node.inputs['Emission Strength'].default_value>.1)
                      for node in m.node_tree.nodes)
            flat=any(token in name for token in ('plaster','limewash','overhead','enamel','grout','mortar'))
            wood=any(token in name for token in ('oak','ash','cabinet','quartz','tile','brass'))
            bake_weight=1 if emits else .29 if flat else .54 if wood else .67
            tint=(.93,.99,1.08) if day else (1.09,.84,.64)
            for loop in face.loop_indices:
                p=self.mesh.vertices[self.mesh.loops[loop].vertex_index]
                normal=p.normal if face.use_smooth else face.normal
                if self.room=='kitchen':
                    center=(-.90,5.83,2.52) if day else (.98,4.24,2.48)
                    amount=.57 if day else .28
                else:
                    center=(.42,5.54,2.17) if day else (.15,5.28,2.11)
                    amount=.69 if day else .24
                distance=(p.co.x-center[0])**2+(p.co.y-center[1])**2+(p.co.z-center[2])**2
                bounce=amount*(.72+.48/(1+.53*distance))*(.88+.12*normal.z)
                rgb=[]
                for c in range(3):
                    v=max(0,raw[loop*4+c])*gain
                    contact=1 if emits else .78+.22*max(0,min(1,self.ao[loop*4]))
                    base=m.diffuse_color[c]*bounce*tint[c]*contact
                    x=bake_weight*v+(1-bake_weight)*base
                    rgb.append(max(0,min(255,round(255*math.sqrt(min(1,x/(1+.24*x)))))))
                colors[loop]=bytes(rgb)
        self.colors[mode]=colors
        print('Baked',self.room,mode,len(self.colors[mode]),'corners',flush=True)

    def write(self):
        if self.colors.keys()!={'day','evening'}:raise ValueError('Export day and evening together')
        # Room coordinates convert Blender +Y toward the room to Three −Z.
        # Uniform centimetre-ish quantization in a scaled glTF node, normals
        # omitted. Same geometry and one draw for either baked light variant.
        bins=[bytearray(),bytearray(),bytearray(),bytearray()]
        seen={}; loops={}
        # Smooth baked sampling noise across a shared surface, but never mix
        # wood, painted plaster and fabric or blend across a hard seam.
        for face in self.mesh.polygons:
            for loop in face.loop_indices:
                p=self.mesh.vertices[self.mesh.loops[loop].vertex_index]
                xyz=tuple(round(768*c) for c in (p.co.x,p.co.z,ORIGIN-p.co.y))
                n=p.normal if face.use_smooth else face.normal
                key=(xyz,face.material_index,tuple(round(16*v) for v in n))
                if key not in seen:seen[key]=[len(seen),[0]*6,0]
                idx,total,num=seen[key]
                loops[loop]=idx
                for c,v in enumerate(self.colors['day'][loop]+self.colors['evening'][loop]):
                    total[c]+=v
                seen[key][2]=num+1
        for key,(idx,total,n) in seen.items():
            col=[round(v/n) for v in total]
            surface=detail_channel(self.mesh.materials[key[1]].name)
            bins[0].extend(struct.pack('<hhh',*key[0]))
            # Color RGBA lane was already padded to four-byte GPU stride.
            # Fourth lane is a baked surface selector, NOT opacity.
            bins[1].extend((*col[:3],surface));bins[2].extend((*col[3:],surface))
        count=len(seen)
        accessor_type=5123 if count<=65535 else 5125
        form='<H' if count<=65535 else '<I'
        for tri in self.mesh.loop_triangles:
            for index in tri.loops:
                bins[3].extend(struct.pack(form,loops[index]))
        data=bytearray();views=[]
        for i,item in enumerate(bins):
            # GPU vertex attributes are 4-byte aligned in glTF.
            stride=[8,4,4][i] if i<3 else 0
            if stride:
                step=len(item)//count
                item=b''.join(item[s:s+step]+bytes(stride-step) for s in range(0,len(item),step))
            views.append(dict(buffer=0,byteOffset=len(data),byteLength=len(item),target=34962 if i<3 else 34963))
            if stride:views[-1]['byteStride']=stride
            data.extend(item);data.extend(bytes(-len(data)%4))
        accessors=[
            dict(bufferView=0,componentType=5122,count=count,type='VEC3',
                 min=[min(key[0][i] for key in seen) for i in range(3)],
                 max=[max(key[0][i] for key in seen) for i in range(3)]),
            dict(bufferView=1,componentType=5121,count=count,type='VEC4',normalized=True),
            dict(bufferView=2,componentType=5121,count=count,type='VEC4',normalized=True),
            dict(bufferView=3,componentType=accessor_type,count=len(self.mesh.loop_triangles)*3,type='SCALAR')
        ]
        info=dict(asset=dict(version='2.0',generator='Tykho v2 Blender window and practical lighting + short-range contact bake'),
            extensionsUsed=['KHR_mesh_quantization','KHR_materials_unlit'],
            extensionsRequired=['KHR_mesh_quantization','KHR_materials_unlit'],
            scene=0,scenes=[dict(nodes=[0])],nodes=[dict(mesh=0,scale=[1/768]*3)],
            meshes=[dict(primitives=[dict(attributes={'POSITION':0,'_DAY':1,'_EVENING':2},indices=3,material=0)])],
            materials=[dict(extensions={'KHR_materials_unlit':{}})],
            accessors=accessors,bufferViews=views,buffers=[dict(byteLength=len(data))])
        header=json.dumps(info,separators=(',',':')).encode()
        header+=b' '*(-len(header)%4)
        blob=struct.pack('<4sII',b'glTF',2,28+len(header)+len(data))+struct.pack('<I4s',len(header),b'JSON')+header+struct.pack('<I4s',len(data),b'BIN\x00')+data
        path=self.out/(ROOMS[self.room]+'-v2.glb')
        path.write_bytes(blob)
        print(path,len(blob),'bytes',count,'unique vertices',len(self.mesh.loop_triangles),'triangles',flush=True)
