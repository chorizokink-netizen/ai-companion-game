"""Blender-space contact against the same head-local grooms used by the game."""
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

BASE_GROOM={
    'mira':('Hair_F_Bob','Mira_Bob_Root_Underlay','Mira_Scalp_Lining',
            'Mira_V6_Layered_Locks','Mira_V9_Contiguous_Inner_Locks'),
    'marko':('Hair_M_Crop','Marko_Crop_Soft_Edge','Marko_Scalp_Lining'),
}

def triangles(obj):
    obj.data.calc_loop_triangles()
    return [tuple(t.vertices) for t in obj.data.loop_triangles]

def tree(verts, faces):
    return BVHTree.FromPolygons(verts,faces,all_triangles=True,epsilon=0.)

class ContactSurface:
    def __init__(self, rig, optional):
        self.rig=rig
        if optional is None:
            meshes=[o for o in bpy.data.objects if o.type=='MESH' and
                    o.name in BASE_GROOM[rig.tag]]
        else:
            before=set(bpy.data.objects)
            bpy.ops.import_scene.gltf(filepath=str(optional))
            meshes=[x for x in bpy.data.objects if x not in before and x.type=='MESH']
        if not meshes:raise ValueError('Missing hairstyle geometry')
        self.verts=[]; self.faces=[]
        for o in meshes:
            offset=len(self.verts)
            self.verts.extend(o.matrix_world@v.co for v in o.data.vertices)
            self.faces.extend(tuple(offset+i for i in t) for t in triangles(o))
        if optional is not None:
            for o in meshes:bpy.data.objects.remove(o,do_unlink=True)
        self.hair=tree(self.verts,self.faces)
        self.hand_faces=rig.fit_faces['hand']
        self.hand_ids=sorted({i for face in self.hand_faces for i in face})
        remap={i:j for j,i in enumerate(self.hand_ids)}
        self.hand_faces=[tuple(remap[i] for i in t) for t in self.hand_faces]
        self.rest_head=rig.head_rest.inverted()

    def outer(self, y,z):
        point,*_=self.hair.ray_cast(Vector((-.35,y,z)),Vector((1,0,0)),.35)
        return point

    def hand(self):
        e=self.rig.body.evaluated_get(bpy.context.evaluated_depsgraph_get())
        inv=(self.rig.bm('Head')@self.rest_head).inverted()@e.matrix_world
        return [inv@e.data.vertices[i].co for i in self.hand_ids]

    def measure(self):
        points=self.hand()
        pairs=len(self.hair.overlap(tree(points,self.hand_faces)))
        gap=min(self.hair.find_nearest(v)[3] for v in points)
        return pairs,gap
