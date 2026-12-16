"""CC0 domestic-cat donor finishing, on the existing v21 armature and atlas contract.

blender -b --factory-startup --threads 4 --python-exit-code 1 \
    --python assets-src/build-cat-v22.py -- OUT /path/to/cc0-cat.zip
"""
import hashlib
from pathlib import Path
import sys
import zipfile

src=Path(__file__).with_name('build-cat-v21.py')
args=sys.argv[sys.argv.index('--')+1:]
out=Path(args[0])
donor=Path(args[1])
assert hashlib.sha256(donor.read_bytes()).hexdigest()=='266e1b999c0507afe54dd10be9720352cb1fec76298b79f442f47f0435e58e1a','Unexpected CC0 donor archive; reread CAT-V22.md'
with zipfile.ZipFile(donor) as zip:
    topology=zip.read('cat.obj').decode('ascii')
assert hashlib.sha256(topology.encode('ascii')).hexdigest()=='36b203482d01487816ad02704f2a288227e653280a9883b53e6cee5f633427f3'
program=src.read_text()
def replace(a,b):
    global program
    assert program.count(a)==1,(a,program.count(a))
    program=program.replace(a,b)

# Start from the creator's original quadruped rest topology; only its
# OBJ position/face lines are loaded. Its UVs, colors and texture are
# intentionally never imported.
insert="""# Drummyfish CC0 source in its original OBJ coordinate system.
points=[];faces=[]
for line in donor_topology.splitlines():
    p=line.split()
    if not p:continue
    if p[0]=='v':
        x,z,y=map(float,p[1:4]);y=-y
        xx=x*(.235 if z<-.50 else .295)
        yy=(.225*y-.042) if y<0 else (.182*y+.011)
        if z<-.40 and yy>0:yy+=.020*(1-step_donor(-.94,-.44,z))
        # Fold the donor's upright root/stub into its haunch contour.
        # The final mesh has exactly one tail, on the three game bones.
        if y>.73 and z>.53:z=.53
        zz=float(np.interp(z,[-.961,-.766,-.544,-.280,.005,.23,.391,.61,.85,1.37795],[.007,.054,.107,.145,.176,.207,.239,.278,.303,.351]))
        points.append((xx,yy,zz))
    elif p[0]=='f':
        faces.append(tuple(int(s.split('/')[0])-1 for s in p[1:]))
assert len(points)==59 and len(faces)>80
o=mesh('CC0 licensed quadruped donor',points,faces)
active(o)
m=o.modifiers.new('Round visible reference contours once','SUBSURF');m.levels=1
bpy.ops.object.modifier_apply(modifier=m.name)
lobes.append(o)
"""

replace('for center,r in [\n    ((0,.026,.186),(.067,.214,.077))',insert+'\nfor center,r in [\n    ((0,.034,.182),(.066,.193,.070))')
replace('((0,-.107,.186),(.071,.100,.081))','((0,-.103,.183),(.074,.091,.077))')
replace('((0,.151,.181),(.073,.093,.079)), ((0,.046,.153),(.063,.155,.063))',
        '((0,.149,.174),(.071,.088,.079)), ((0,.039,.159),(.069,.145,.071))')
replace('((0,-.155,.160),(.062,.063,.071)), ((0,-.206,.213),(.052,.064,.054))',
        '((0,-.140,.166),(.065,.067,.067)), ((0,-.202,.213),(.058,.058,.056))')
replace('((0,-.265,.245),(.057,.062,.054)), ((0,-.287,.257),(.049,.046,.043)),\n    ((0,-.301,.200),(.036,.039,.017)), ((0,-.316,.230),(.035,.035,.026)),\n    ((0,-.326,.238),(.022,.031,.023))',
        '((0,-.267,.252),(.067,.060,.062)), ((0,-.294,.260),(.054,.041,.046)),\n    ((0,-.303,.204),(.046,.032,.022)), ((0,-.314,.229),(.042,.027,.027)),\n    ((0,-.320,.238),(.025,.022,.023))')
replace('blob((s*.026,-.283,.228),(.034,.039,.032))','blob((s*.032,-.286,.229),(.038,.041,.037))')
replace('blob((s*.020,-.335,.219),(.025,.025,.017))','blob((s*.018,-.326,.223),(.023,.018,.018))')
replace('ear_levels=[(.041,-.263,.285,1.),(.048,-.266,.316,.87),(.055,-.258,.349,.53),(.064,-.252,.375,.19)]',
        'ear_levels=[(.048,-.267,.285,1.05),(.050,-.269,.311,.86),(.057,-.265,.334,.54),(.061,-.263,.347,.24)]')
replace('ew.append((s*.069,-.252,.385))','ew.append((s*.062,-.263,.352))')
replace('w=.028-i*.0020','w=.033-i*.00195')
replace('blob(tail[-1],(.013,.015,.014))','blob(tail[-1],(.020,.022,.019))')
replace('if z>.292 and y<-.22:', 'if z>.295 and y<-.22:')
replace('step(.294,.338,z)*step(.020,.047,abs(x))','step(.297,.331,z)*step(.019,.046,abs(x))')
replace("    n=(s*.55,-.835,.04);u=(.835,s*.55,.095*s)\n    c=Vector((s*.033,-.302,.265))",
        "    n=(s*.47,-.882,.03);u=(.882,s*.47,.050*s)\n    c=Vector((s*.034,-.315,.264))")
replace('c,n,u,.0109,.0171,rim','c,n,u,.0127,.0156,rim')
replace('c,n,u,.0086,.0145,iris','c,n,u,.0107,.0132,iris')
replace('c,n,u,.0074,.0093,iris2','c,n,u,.0090,.0103,iris2')
replace('c,n,u,.0073,.0033,pupil','c,n,u,.0084,.0051,pupil')
replace('patch=[(s*.039,-.280,.306),(s*.058,-.272,.315),(s*.065,-.261,.357),(s*.048,-.271,.338),\n           (s*.034,-.277,.320),(s*.048,-.280,.321)]',
        'patch=[(s*.039,-.283,.309),(s*.062,-.279,.316),(s*.061,-.276,.343),(s*.052,-.280,.335),\n           (s*.037,-.281,.321),(s*.049,-.283,.319)]')
replace('noseoutline=[(-.013,.228),(-.008,.232),(0,.231),(.008,.232),(.013,.228),(.008,.223),(.003,.220),(0,.219),(-.003,.220),(-.008,.223)]',
        'noseoutline=[(-.010,.231),(-.007,.233),(0,.232),(.007,.233),(.010,.231),(.008,.226),(.003,.223),(0,.221),(-.003,.223),(-.008,.226)]')
for a,b in [('cat-rig-v21.blend','cat-rig-v22.blend'),('cat-coat-v21.png','cat-coat-v22.png')]:
    program=program.replace(a,b)
namespace={'__name__':'__main__','__file__':str(src),'donor_topology':topology,
           'step_donor':lambda a,b,t:max(0,min(1,(t-a)/(b-a)))}
exec(compile(program,str(src),'exec'),namespace)
