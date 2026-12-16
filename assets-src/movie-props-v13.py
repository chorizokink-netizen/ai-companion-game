"""Centered lounge seat: matching upholstered backrest, calibrated wool throw.

  blender -b -t 3 --python assets-src/movie-props-v13.py -- /tmp/movie-v13

Front upholstery profiles are deformed foam variants fitted to the same seat,
one per body. Only the matching prop pack loads on selection.
"""
import math
import sys
import bpy
from pathlib import Path
from importlib.util import spec_from_file_location,module_from_spec

sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
def read(name):
    spec=spec_from_file_location(name,HERE/(name+'.py'))
    module=module_from_spec(spec);spec.loader.exec_module(module)
    return module

RUST=(.165,.052,.025)
Z=(.418,.446,.474,.498,.526,.556,.586,.615,.646,.677,.708,.740,.773,.806,.839,.871,.902,.926)
FRONT={
    'woman':(.151,.120,.103,.108,.107,.099,.087,.078,.073,.068,.071,.080,.086,.099,.118,.145,.181,.235),
    'man':  (.155,.120,.103,.110,.117,.112,.104,.104,.101,.102,.116,.130,.145,.159,.170,.188,.212,.251)
}

def front(x,z,gender):
    i=max(0,min(len(Z)-2,next((i for i in range(len(Z)-1) if z<Z[i+1]),len(Z)-2)))
    w=max(0.,min(1.,(z-Z[i])/(Z[i+1]-Z[i])))
    arr=FRONT[gender]
    d=arr[i]*(1-w)+arr[i+1]*w
    # Soft foam accommodates the thicker sweatshirt at the lumbar curve
    # without moving the frame, side seam, shoulder or sacrum contact.
    d+=.038*math.exp(-((z-.645)/.047)**2-((x-.013)/.130)**4)
    return d+.024*(abs(x)/.155)**2/(1.+(.68*abs(x)/.155)**2)+.034*(abs(x)/.318)**6

def backrest(p,gender):
    rest=p.pivot('CinemaBackrest')
    rust=p.mat('Original sofa rust, matched upholstery',RUST,.94)
    rust_shader=rust.node_tree.nodes.get('Principled BSDF')
    rust_shader.inputs['Sheen Weight'].default_value=0.0
    rust_shader.inputs['Specular IOR Level'].default_value=.025
    piping=p.mat('Rust welt piping',(.134,.043,.023),.97)
    piping.node_tree.nodes.get('Principled BSDF').inputs['Specular IOR Level'].default_value=.025
    n=21
    verts=[];faces=[]
    for z in Z:
        # Rounded upper corners are built into the panel silhouette.
        sw=.324-.056*max(0.,(z-.847)/(.926-.847))**1.7
        for i in range(n):
            x=sw*(i/(n-1)*2-1)
            y=front(x,z,gender)
            verts.append((x,y,z))
    for j in range(len(Z)-1):
        for i in range(n-1):
            k=j*n+i
            faces.append((k,k+1,k+n+1,k+n))
    shell=p.mesh('Center sofa upholstered back support',verts,faces,[rust])
    bpy.context.view_layer.objects.active=shell
    shell.select_set(True)
    sub=shell.modifiers.new('Foam curvature','SUBSURF');sub.levels=1;sub.render_levels=1
    # Side bridge joins the original cushion; the insert is part of the sofa silhouette.
    border=[j*n for j in range(len(Z))]+[k for k in range((len(Z)-1)*n+1,len(Z)*n)]+[j*n+n-1 for j in range(len(Z)-2,-1,-1)]+[i for i in range(n-2,0,-1)]
    side=[]
    for i in border:
        x,y,z=verts[i]
        side.extend([(x,y+.0005,z),(x*.990,max(.315,y+.024),z-.004)])
    side_faces=[(2*i,2*i+1,(2*(i+1)+1)%(2*len(border)),(2*(i+1))%(2*len(border))) for i in range(len(border))]
    edge=p.mesh('Connected upholstered side return and welt',side,side_faces,[piping])
    p.attach(rest,shell,edge)
    return rest

def movie(gender):
    p=read('build-activities-v10')
    p.movie()
    # Different fabric compression on the same plaid design. Limit the
    # female fit to easing the hem; the male lean leaves more lap slack.
    for name in ('Woven checked wool lap blanket','Hand-knotted blanket selvedge fringe'):
        ob=bpy.data.objects[name]
        for vertex in ob.data.vertices:
            co=vertex.co
            forward=max(0.,min(1.,(-co.y-.147)/.400))
            co.y+=.023*forward**2
            # This keeps the fabric on the upper thighs and the fringe on the
            # knees, without raising a stiff tent over the lap.
            if gender=='woman':
                co.z+=.011*math.sin(math.pi*forward)-.010*forward**2
            else:
                co.z-=.016*math.sin(math.pi*forward)+.035*forward**2
    backrest(p,gender)

if __name__=='__main__':
    out=Path(sys.argv[sys.argv.index('--')+1]);out.mkdir(parents=True,exist_ok=True)
    for gender in ('woman','man'):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        movie(gender)
        bpy.ops.export_scene.gltf(filepath=str(out/f'movie-{gender}-v13.glb'),export_format='GLB',export_apply=True,export_animations=False,export_yup=True)
