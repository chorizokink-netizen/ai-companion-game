"""CC0-free original designs: all geometry and materials authored directly in Blender.
One reusable standalone mesh object per prop. Each mesh origin is its intended grip point.
    blender -b --python interaction_props.py -- /absolute/dir/interaction-props.glb
"""
import sys
import math
from pathlib import Path
import bpy
from mathutils import Vector

def mat(name,rgb,rough,metal=0):
    m=bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.diffuse_color=(*rgb,1);m.use_nodes=True
    p=m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value=(*rgb,1)
    p.inputs["Roughness"].default_value=rough
    p.inputs["Metallic"].default_value=metal
    return m

def mesh(name,verts,faces,materials,indices=None):
    data=bpy.data.meshes.new(name)
    data.from_pydata(verts,[],faces);data.update()
    ob=bpy.data.objects.new(name,data);bpy.context.scene.collection.objects.link(ob)
    for m in materials: data.materials.append(m)
    for i,f in enumerate(data.polygons):
        f.use_smooth=True
        if indices: f.material_index=indices[i]
    return ob

def lathe(name,profile,mats,which=None,center=(0,0,0),rings=32):
    v=[];f=[];fi=[]
    for r,z in profile:
        for i in range(rings):
            a=2*math.pi*i/rings
            v.append((center[0]+r*math.cos(a),center[1]+r*math.sin(a),center[2]+z))
    for j in range(len(profile)-1):
        for i in range(rings):
            next_i=(i+1)%rings
            f.append((j*rings+i,j*rings+next_i,(j+1)*rings+next_i,(j+1)*rings+i))
            fi.append(which[j] if which else 0)
    f.extend((tuple(reversed(range(rings))),tuple((len(profile)-1)*rings+i for i in range(rings))))
    fi.extend([which[0] if which else 0,which[-1] if which else 0])
    return mesh(name,v,f,mats,fi)

def tube(name,center,rad_x,rad_z,wall,m,cycles=32,sections=10):
    v=[];f=[]
    for i in range(cycles):
        t=i*math.tau/cycles
        for j in range(sections):
            a=j*math.tau/sections
            v.append((center[0]+(rad_x+wall*math.cos(a))*math.cos(t),
                      center[1]+wall*math.sin(a),
                      center[2]+(rad_z+wall*math.cos(a))*math.sin(t)))
    for i in range(cycles):
        for j in range(sections):
            x=(i+1)%cycles
            y=(j+1)%sections
            f.append((i*sections+j,i*sections+y,x*sections+y,x*sections+j))
    return mesh(name,v,f,[m])

def lengthwise(name,profile,mats,facets=14):
    # From grip toward tip along Blender +Y, tapered ellipse widths and heights.
    v=[];f=[];fi=[]
    for y,rx,rz,z,_idx in profile:
        for s in range(facets):
            a=s*math.tau/facets
            v.append((rx*math.cos(a),y,z+rz*math.sin(a)))
    for i in range(len(profile)-1):
        for j in range(facets):
            k=(j+1)%facets
            f.append((i*facets+j,(i+1)*facets+j,(i+1)*facets+k,i*facets+k))
            fi.append(profile[i][-1])
    f.extend((tuple(range(facets)),tuple((len(profile)-1)*facets+j for j in reversed(range(facets)))))
    fi.extend((profile[0][-1],profile[-1][-1]))
    return mesh(name,v,f,mats,fi)

def combine(name,objects):
    bpy.ops.object.select_all(action="DESELECT")
    for p in objects: p.select_set(True)
    bpy.context.view_layer.objects.active=objects[0]
    bpy.ops.object.join()
    ob=objects[0]
    ob.name=name;ob.data.name=name
    return ob

def build():
    pale=mat("Prop_Celadon_Glaze",(.31,.43,.365),.29)
    dark=mat("Prop_Celadon_Interior",(.20,.29,.239),.27)
    foot=mat("Prop_Stoneware_Biscuit",(.38,.318,.24),.83)
    tea=mat("Prop_Amber_Tea",(.148,.061,.019),.19)
    wood=mat("Prop_Oiled_Beech",(.340,.218,.120),.44)
    wood_end=mat("Prop_Beech_Endgrain",(.287,.176,.085),.49)
    paint_handle=mat("Prop_Brush_Indigo",(.072,.138,.26),.37)
    ferrule=mat("Prop_Brush_Ferrule",(.46,.395,.26),.29,.83)
    bristle=mat("Prop_Bristle_Tip",(.29,.169,.087),.79)
    pawn_wood=mat("Prop_Pawn_Teal",(.091,.285,.255),.52)
    # Lathed foot, rim, wall interior and recessed tea surface. Origin in the handle.
    cc=(.051,0,-.039)
    cup=lathe("TeaCupShell",[(.025,0),(.031,.0014),(.033,.004),(.0335,.006),(.034,.009),
                 (.038,.022),(.041,.045),(.043,.070),(.0428,.080),(.042,.083),(.0398,.0832),
                 (.039,.082),(.0383,.075),(.0367,.055),(.035,.035),(.030,.016),(.020,.012),(.007,.012)],
              [pale,dark,foot,tea],[2,2,2,0,0,0,0,0,0,0,1,1,1,1,1,1,1],cc)
    handle=tube("CupHandle",(0,0,.001),.023,.024,.0043,pale,30,10)
    surface=lathe("TeaSurface",[(.0358,.054),(.037,.0557),(.0363,.056)], [tea],center=cc)
    cup=combine("Prop_TeaCup",[cup,handle,surface])
    # Palm wraps a section of the neck; first end is a rounded beech grip.
    spoon=lengthwise("Prop_CookingSpoon",
            [(-.077,.0026,.0023,0,1),(-.074,.0068,.0043,0,0),(-.065,.0076,.0051,0,0),
             (-.033,.0070,.0048,0,0),(.020,.0056,.0039,0,0),(.068,.0056,.0039,0,0),
             (.086,.011,.0046,0,0),(.106,.022,.0057,-.002,0),(.131,.029,.0065,-.004,0),
             (.156,.022,.0054,-.003,0),(.169,.010,.0035,0,0),(.172,.0013,.0013,.002,0)],
            [wood,wood_end],24)
    brush=lengthwise("Prop_PaintBrush",
             [(-.089,.0016,.0015,0,0),(-.073,.0038,.0038,0,0),(-.051,.0047,.0049,0,0),
              (-.011,.0056,.005,0,0),(.020,.0064,.0047,0,0),(.035,.0065,.0045,0,1),
              (.037,.0072,.0049,0,1),(.051,.0076,.0047,0,1),(.064,.0095,.0039,0,1),
              (.070,.0098,.0036,0,2),(.083,.0101,.0026,0,2),(.092,.009,.0014,0,2),
              (.094,.0078,.0006,0,2)], [paint_handle,ferrule,bristle], 18)
    pawn=lathe("Prop_BoardPawn",
              [(.011,-.019),(.013,-.018),(.013,-.014),(.011,-.012),(.008,-.010),(.006,-.007),
               (.004,-.002),(.007,0),(.007,.002),(.005,.003),(.006,.007),(.006,.010),
               (.005,.014),(.002,.016)], [pawn_wood],rings=24)
    # Blender exporters transform these documented coordinates to glTF y-up.
    for obj, role in [(cup,"tea_cup"),(spoon,"cook_utensil"),(brush,"paint_brush"),(pawn,"board_piece")]:
        obj["interactionRole"]=role
        obj["modelFrame"]="Blender Z-up / glTF Y-up, meters, origin is hand grip"
    return {ob["interactionRole"]:ob for ob in (cup,spoon,brush,pawn)}

if __name__=="__main__":
    bpy.ops.object.select_all(action="SELECT");bpy.ops.object.delete(use_global=False)
    models=build();bpy.ops.object.select_all(action="DESELECT")
    for ob in models.values(): ob.select_set(True)
    out=Path(sys.argv[sys.argv.index("--")+1]).resolve()
    out.parent.mkdir(parents=True,exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB",
            use_selection=True,export_extras=True,export_animations=False)
