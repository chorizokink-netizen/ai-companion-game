import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptDecoder} from 'meshoptimizer'
import {Matrix4,Quaternion} from 'three'
import {decodeForAudit} from './decode-talkinghead-audit.mjs'
import {CALL_EXPRESSION_TARGETS} from '../src/call-moods.js'
await MeshoptDecoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
const weights=`eyeBlinkLeft eyeBlinkRight eyeLookDownLeft eyeLookDownRight eyeLookInLeft eyeLookInRight eyeLookOutLeft eyeLookOutRight eyeLookUpLeft eyeLookUpRight eyeSquintLeft eyeSquintRight eyeWideLeft eyeWideRight jawForward jawLeft jawRight jawOpen mouthClose mouthFunnel mouthPucker mouthLeft mouthRight mouthSmileLeft mouthSmileRight mouthFrownLeft mouthFrownRight mouthDimpleLeft mouthDimpleRight mouthStretchLeft mouthStretchRight mouthRollLower mouthRollUpper mouthShrugLower mouthShrugUpper mouthPressLeft mouthPressRight mouthLowerDownLeft mouthLowerDownRight mouthUpperUpLeft mouthUpperUpRight browDownLeft browDownRight browInnerUp browOuterUpLeft browOuterUpRight cheekPuff cheekSquintLeft cheekSquintRight noseSneerLeft noseSneerRight tongueOut`.split(' ')
const visemes='sil PP FF TH DD kk CH SS nn RR aa E I O U'.split(' ').map(n=>'viseme_'+n)
const names=[...weights,...visemes].sort()
const bones=['Hips','Spine','Spine1','Spine2','Neck','Head','HeadTop_End']
for(const s of ['Left','Right']){
  for(const name of ['Eye','Shoulder','Arm','ForeArm','Hand','UpLeg','Leg','Foot','ToeBase','Toe_End'])bones.push(s+name)
  for(const d of ['Thumb','Index','Middle','Ring','Pinky'])for(let i=1;i<=4;i++)bones.push(s+'Hand'+d+i)
}
const refSource=process.argv[2]
const refs=refSource?new Map((await io.read(refSource)).getRoot().listNodes().map(n=>[n.getName(),n])):null
const quat=n=>new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(new Matrix4().fromArray(n.getWorldMatrix()))).normalize()
const delta=(node,name)=>{
  const m=node.getMesh(),idx=m.getExtras().targetNames.indexOf(name)
  assert.ok(idx>=0,node.getName()+' missing '+name)
  const arr=m.listPrimitives()[0].listTargets()[idx].getAttribute('POSITION')?.getArray()
  let max=0
  for(const v of arr)max=Math.max(max,Math.abs(v))
  return max
}
const median=a=>{
  assert.ok(a.length>=2)
  const sorted=[...a].sort((a,b)=>a-b),mid=Math.floor(a.length/2)
  return a.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2
}
function articulation(node,cast){
  const m=node.getMesh(), primitive=m.listPrimitives()[0], names=m.getExtras().targetNames
  const p=primitive.getAttribute('POSITION').getArray()
  const lookup=n=>primitive.listTargets()[names.indexOf('viseme_'+n)].getAttribute('POSITION').getArray()
  const [a,o,pp]=['aa','O','PP'].map(lookup)
  const lower=[],upper=[],corner=[],middle=[],surface=new Set()
  const female=cast==='mira'
  for(let i=0;i<p.length;i+=3){
    const x=Math.abs(p[i]),y=p[i+1],z=p[i+2]
    const seam=(female?1.5673:1.5680)-.038*x
    if(z<(female?.148:.143))continue
    if(x>.013&&x<.023&&Math.abs(y-seam)<.008)corner.push(i)
    if(x>=.007||Math.abs(y-seam)>.0042)continue
    const key=[p[i],y,z].map(x=>Math.round(x*100000)).join()
    if(surface.has(key))continue
    surface.add(key)
    if(a[i+1]<-.010)lower.push(i)
    else if(a[i+1]>-.006)upper.push(i)
    middle.push(i)
  }
  const gap=d=>1000*(median(upper.map(i=>p[i+1]+d[i+1]))-median(lower.map(i=>p[i+1]+d[i+1])))
  const aApertureMm=gap(a),oApertureMm=gap(o),ppApertureMm=gap(pp)
  const oProtrusionMm=1000*median(middle.map(i=>o[i+2]))
  const oCornerContractionMm=1000*median(corner.map(i=>Math.abs(p[i])-Math.abs(p[i]+o[i])))
  assert.ok(aApertureMm>18&&aApertureMm>oApertureMm*1.50,'A not sufficiently open')
  assert.ok(oApertureMm>7&&oProtrusionMm>7&&oCornerContractionMm>3,'O not rounded/protruding')
  assert.ok(Math.abs(ppApertureMm)<2.5,'M/P/B does not seal at the centre')
  return Object.fromEntries(Object.entries({aApertureMm,oApertureMm,ppApertureMm,oProtrusionMm,oCornerContractionMm}).map(([k,v])=>[k,Math.round(v*100)/100]))
}
const audit=[]
for(const cast of ['mira','marko']){
  const file='public/avatars/'+cast+'.glb',payload=await fs.readFile(file)
  assert.ok(payload.length<=2_000_000)
  const root=await decodeForAudit(await io.readBinary(payload))
  const scene=root.getDefaultScene()
  assert.deepEqual(scene.listChildren().map(n=>n.getName()),['Armature'])
  const nodes=new Map(root.listNodes().map(n=>[n.getName(),n]))
  for(const name of bones)assert.ok(nodes.has(name),'missing '+name)
  const angle=refs?Math.max(...bones.map(n=>quat(nodes.get(n)).angleTo(quat(refs.get(n)))))*180/Math.PI:null
  if(angle!==null)assert.ok(angle<.15,'reference local basis changed: '+angle+'°')
  assert.equal(root.listAnimations().length,0,'TalkingHead supplies its own motion')
  assert.ok(root.listSkins().every(s=>s.listJoints().some(x=>x.getName()==='Hips')))
  const meshes=root.listNodes().filter(n=>n.getMesh())
  const skin=meshes.find(n=>n.getName().startsWith('Skin_'))
  const teeth=meshes.find(n=>n.getName().endsWith('_Teeth'))
  const tongue=nodes.get('Tongue')
  const eyes=meshes.find(n=>n.getName().endsWith('_Eyes'))
  for(const node of [skin,teeth,tongue]){
    assert.deepEqual([...node.getMesh().getExtras().targetNames].sort(),
      node===skin?[...names,...CALL_EXPRESSION_TARGETS].sort():node===teeth?[...names,'callSurpriseV7'].sort():names)
    for(const n of ['viseme_aa','viseme_O','viseme_PP'])assert.ok(delta(node,n)>.001,n+' flat on '+node.getName())
  }
  for(const n of CALL_EXPRESSION_TARGETS)assert.ok(delta(skin,n)>.001,n+' flat on '+cast)
  for(const n of ['eyeBlinkLeft','eyeBlinkRight','mouthSmileLeft','mouthSmileRight'])assert.ok(delta(skin,n)>.005)
  for(const n of weights.filter(n=>n.startsWith('eyeLook')))assert.ok(delta(eyes,n)>.001)
  assert.ok(eyes.getMesh().listPrimitives()[0].getMaterial().getBaseColorTexture(),'missing iris atlas')
  const tailoring=nodes.get(cast==='mira'?'Mira_Bob_Root_Underlay':'Marko_Crewneck_Binding')
  assert.ok(tailoring?.getSkin()&&tailoring.getMesh().listPrimitives()[0].getAttribute('COLOR_0'),'missing skinned portrait detail')
  const rootName=cast==='mira'?'Mira_Bob_Root_Underlay':'Marko_Crop_Soft_Edge'
  const roots=nodes.get(rootName).getMesh().listPrimitives()[0], colors=roots.getAttribute('COLOR_0')
  assert.equal(roots.getMaterial().getAlphaMode(),'BLEND')
  assert.equal(colors.getElementSize(),4)
  assert.ok(new Set(colors.getArray().filter((_,i)=>i%4===3)).size>16,'root coverage has no soft falloff')
  const dentalMesh=teeth.getMesh(), dentalPrimitive=dentalMesh.listPrimitives()[0]
  const dentalPose=dentalPrimitive.listTargets()[dentalMesh.getExtras().targetNames.indexOf('callSurpriseV7')].getAttribute('POSITION').getArray()
  const dentalJaw=dentalPrimitive.listTargets()[dentalMesh.getExtras().targetNames.indexOf('jawOpen')].getAttribute('POSITION').getArray()
  const verticalMoves=Array.from(dentalPose).map((v,i)=>.97*v+.37*dentalJaw[i]).filter((_,i)=>i%3===1)
  assert.ok(Math.min(...verticalMoves)<-.006&&Math.max(...verticalMoves)>.00065,'upper/lower separation in surprise')
  assert.equal(new Set(Array.from(dentalJaw).filter((_,i)=>i%3===1).map(x=>Math.round(x*100000))).size,2,
    'each arch must move rigidly with the jaw instead of stretching its crowns')
  const dentition=dentalPrimitive.getAttribute('COLOR_0')
  assert.ok(dentition&&dentition.getCount()>650,'missing shaded enamel and gingiva')
  const palette=dentition.getArray(), channels=dentition.getElementSize()
  let colorsOfTeeth=new Set(), gingiva=0
  for(let i=0;i<palette.length;i+=channels){
    if(palette[i]<.15){gingiva++;continue}
    assert.ok(palette[i]>palette[i+1]&&palette[i+1]>palette[i+2],'enamel tint not warm')
    colorsOfTeeth.add(Math.round(1000*palette[i]))
  }
  assert.ok(gingiva>35&&colorsOfTeeth.size>20,'flat or missing oral detail')
  const nail=nodes.get(cast==='mira'?'Mira_Bare_Nail_Plates':'Marko_Bare_Nail_Plates')
  assert.ok(nail?.getSkin()&&nail.getMesh().listPrimitives()[0].getAttribute('COLOR_0'))
  assert.ok(nail.getMesh().listPrimitives()[0].getIndices().getCount()>=600,'ten shaped nail plates required')
  const handLengthMm={}
  for(const side of ['Left','Right']){
    const wrist=nodes.get(side+'Hand').getWorldMatrix(),tip=nodes.get(side+'HandMiddle4').getWorldMatrix()
    const length=1000*Math.hypot(wrist[12]-tip[12],wrist[13]-tip[13],wrist[14]-tip[14])
    assert.ok(length>120&&length<155,'palm-to-fingertip proportion')
    handLengthMm[side]=Math.round(length*10)/10
    for(const finger of ['Thumb','Index','Middle','Ring','Pinky'])
     assert.ok(nail.getSkin().listJoints().some(bone=>bone.getName()===side+'Hand'+finger+'3'))
  }
  if(cast==='mira'){
    const cheek=meshes.find(n=>/opaque.*lock|inner.*lock|cheek.*lock/i.test(n.getName()))
    assert.ok(cheek?.getSkin(),'missing seated inner cheek locks')
    assert.ok(cheek.getMesh().listPrimitives().some(p=>p.getMaterial().getAlphaMode()==='OPAQUE'),
        'inner lock must write depth instead of translucent skin bleed-through')
  }
  const skinMaterial=skin.getMesh().listPrimitives()[0].getMaterial();
  assert.ok(skinMaterial.getBaseColorTexture(),'missing sRGB base-color atlas')
  assert.ok(skinMaterial.getRoughnessFactor()>=.5&&skinMaterial.getRoughnessFactor()<=.65)
  assert.equal(skinMaterial.getMetallicFactor(),0)
  assert.deepEqual(skinMaterial.getEmissiveFactor(),[0,0,0])
  assert.equal(skinMaterial.getEmissiveTexture(),null)
  assert.ok(skinMaterial.getNormalTexture()&&skinMaterial.getNormalScale()<=1,'missing or amplified skin normal')
  const groom=meshes.find(n=>n.getName().startsWith('Hair_')).getMesh().listPrimitives().map(p=>p.getMaterial())
  assert.ok(groom.some(m=>m.getAlphaMode()==='BLEND'&&m.getBaseColorTexture()))
  for(const m of groom.filter(x=>x.getAlphaMode()==='MASK'))assert.equal(m.getAlphaCutoff(),.5)
  const neck=nodes.get(cast==='mira'?'Mira_Neckline_Seam':'Marko_Crewneck_Binding')
  assert.ok(neck?.getSkin()&&neck.getMesh().listPrimitives()[0].getAttribute('WEIGHTS_0'),'missing skinned neckline')
  if(cast==='mira')assert.ok(nodes.get('Mira_Scalp_Lining')?.getSkin(),'missing fitted crown lining')
  assert.ok(meshes.some(n=>n.getName().startsWith('Outfit_')&&n.getSkin()))
  audit.push({cast,bytes:payload.length,sha256:createHash('sha256').update(payload).digest('hex'),
    handLengthMm,
    dentalSurpriseVerticalMm:[Math.round(Math.min(...verticalMoves)*10000)/10,Math.round(Math.max(...verticalMoves)*10000)/10],
    skin:{roughness:skinMaterial.getRoughnessFactor(),metalness:skinMaterial.getMetallicFactor(),normalScale:skinMaterial.getNormalScale(),emissive:skinMaterial.getEmissiveFactor()},
    hairAlpha:groom.map(m=>({mode:m.getAlphaMode(),cutoff:m.getAlphaMode()==='MASK'?m.getAlphaCutoff():null})),
    articulation:articulation(skin,cast),mixamoBoneCount:bones.length,referenceWorldBasisMaxDegrees:angle,morphCounts:{arkit:weights.length,oculus:visemes.length,callExpression:CALL_EXPRESSION_TARGETS.length},
    callMorphPeakMm:Object.fromEntries(CALL_EXPRESSION_TARGETS.map(k=>[k,Math.round(delta(skin,k)*10000)/10]))})
}
console.log(JSON.stringify(audit,null,2))
