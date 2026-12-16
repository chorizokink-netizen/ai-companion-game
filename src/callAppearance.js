import {BufferAttribute} from 'three'

/** Screen-space cut before skinning. The common vertex/Morph UV address stays
 * intact so fitted outfits, sparse expressions, skin colors and ageing agree. */
export function upperBodyGeometry(geometry,limit=1.19,arms=new Set()){
  const pos=geometry.getAttribute('position'),index=geometry.getIndex()
  if(!pos||!index)return geometry
  const joints=geometry.getAttribute('skinIndex'),weights=geometry.getAttribute('skinWeight')
  const arm=new Uint8Array(pos.count)
  if(arms.size&&joints&&weights)for(let v=0;v<pos.count;v++){
    for(let i=0;i<4;i++)if(arms.has(joints.getComponent(v,i))&&weights.getComponent(v,i)>.16){arm[v]=1;break}
  }
  const indices=[],groups=geometry.groups.length?geometry.groups:[{start:0,count:index.count,materialIndex:0}]
  const output=[]
  for(const g of groups){
    const from=indices.length
    for(let i=g.start;i+2<g.start+g.count;i+=3){
      const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2)
      if(Math.max(pos.getY(a),pos.getY(b),pos.getY(c))>=limit||arm[a]||arm[b]||arm[c])indices.push(a,b,c)
    }
    output.push([from,indices.length-from,g.materialIndex])
  }
  if(indices.length===index.count)return geometry
  const keep=[],remap=new Map()
  for(let i=0;i<indices.length;i++){
    const source=indices[i]
    if(!remap.has(source)){remap.set(source,keep.length);keep.push(source)}
    indices[i]=remap.get(source)
  }
  const compact=attribute=>{
    const layout=attribute.isInterleavedBufferAttribute?attribute.data:attribute
    const base=layout.array,stride=layout.stride??attribute.itemSize,offset=attribute.offset??0
    const a=new base.constructor(keep.length*attribute.itemSize)
    for(let i=0;i<keep.length;i++)for(let component=0;component<attribute.itemSize;component++)
      a[i*attribute.itemSize+component]=base[keep[i]*stride+offset+component]
    const b=new BufferAttribute(a,attribute.itemSize,attribute.normalized)
    b.name=attribute.name
    return b
  }
  const next=geometry.clone()
  for(const [name,attribute] of Object.entries(geometry.attributes))next.setAttribute(name,compact(attribute))
  next.morphAttributes=Object.fromEntries(Object.entries(geometry.morphAttributes).map(([name,rows])=>[name,rows.map(compact)]))
  next.boundingBox=null;next.boundingSphere=null
  next.setIndex(new BufferAttribute(new index.array.constructor(indices),1))
  next.clearGroups()
  for(const g of output)next.addGroup(...g)
  return next
}

export function callSkinFinish(shader,atlas){
  shader.uniforms.callSkinAtlas=atlas
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <common>','#include <common>\nuniform sampler2D callSkinAtlas;')
    .replace('/* CALL_SKIN_COLOR */',
      '#ifdef USE_MAP\n'+
      '  vec3 callSkin = texture2D(callSkinAtlas,vMapUv).rgb;\n'+
      '  diffuseColor.rgb *= mix(vec3(1.),vec3(1.11,.88,.90),callSkin.g*.51);\n'+
      '#endif')
    .replace('/* CALL_SKIN_ROUGH */','#ifdef USE_MAP\nroughnessFactor=mix(roughnessFactor,.46,callSkin.b*.74);\n#endif')
    .replace('#include <opaque_fragment>',`// Call-only soft tint from incoming diffuse light, not emission.
      float callWrap=pow(1.0-max(0.0,dot(normal,normalize(vViewPosition))),1.65);
      vec3 received=reflectedLight.directDiffuse+reflectedLight.indirectDiffuse;
      outgoingLight+=received*vec3(.113,.047,.034)*(.21+callWrap*.82)*(1.-sock);
      #include <opaque_fragment>`)
    .replace('/* CALL_SKIN_DEPTH */', '#ifdef USE_MAP\ndh+=vec2(dFdx(callSkin.r),dFdy(callSkin.r))*.00015;\n#endif')
}

export function callFiberFinish(material,atlas,brow,female,fibreMap){
  const m=material.clone()
  m.forceSinglePass=true
  const groom=brow&&!female&&fibreMap
  m.customProgramCacheKey=()=>groom?'call-brow-groom-v25':brow?'call-brow-fibres-v24':female?'call-lash-soft-v24':'call-lash-fibres-v24'
  m.onBeforeCompile=shader=>{
    shader.uniforms.callFibreAtlas=atlas
    if(groom)shader.uniforms.callBrowFibres={value:fibreMap}
    const base=brow?'.0':'.5'
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nuniform sampler2D callFibreAtlas;'+(groom?'\nuniform sampler2D callBrowFibres;':''))
      .replace('#include <color_fragment>',
        '#include <color_fragment>\n#ifdef USE_MAP\n'+
        'float strands=texture2D(callFibreAtlas,vec2(vMapUv.x,'+base+'+vMapUv.y*.5)).a;\n'+
        'diffuseColor.rgb*=mix(.78,1.08,smoothstep(.25,1.0,strands));\n'+
        (groom?'float fibre=texture2D(callBrowFibres,vMapUv).g;diffuseColor.a*=mix(.26,.96,smoothstep(.14,.72,fibre));diffuseColor.rgb*=mix(1.30,1.,fibre);\n':'')+
        (!brow&&female?'if(vMapUv.y>.53)diffuseColor.a*=vMapUv.y<.78?1.-smoothstep(.655,.720,vMapUv.y):1.-smoothstep(.865,.925,vMapUv.y);\n':'')+
        '#endif')
  }
  return m
}

/** Apply Blender's sparse portrait sculpt without touching shared GLBs.
 * Subtract the opening from the corresponding closed-eye morph so a blink
 * still lands exactly on the original contact surface. */
export function applyCallSurface(geometry, patch, dictionary={}){
  const pos=geometry.getAttribute('position'), nor=geometry.getAttribute('normal')
  if(!patch||patch.vertices!==pos?.count||!nor||patch.delta.length%9!==0)return geometry
  const next=geometry.clone(), p=next.getAttribute('position'), n=next.getAttribute('normal')
  const morphs=next.morphAttributes.position??[]
  const blink=['Blink_Left','Blink_Right'].map(k=>morphs[dictionary[k]])
  const d=patch.delta
  const lip=new Float32Array(pos.count)
  next.setAttribute('callRestPosition',pos.clone())
  for(let k=0;k<d.length;k+=9){
    const i=d[k]
    p.setXYZ(i,p.getX(i)+d[k+1]/1e5,p.getY(i)+d[k+2]/1e5,p.getZ(i)+d[k+3]/1e5)
    const x=n.getX(i)+d[k+4]/1000,y=n.getY(i)+d[k+5]/1000,z=n.getZ(i)+d[k+6]/1000
    const l=Math.hypot(x,y,z)||1
    n.setXYZ(i,x/l,y/l,z/l)
    lip[i]=d[k+8]/1e5
    if(d[k+7]&&blink[0]&&blink[1]){
      const target=Math.abs(blink[0].getY(i))>Math.abs(blink[1].getY(i))?blink[0]:blink[1]
      target.setY(i,target.getY(i)-d[k+7]/1e5)
    }
  }
  next.setAttribute('callLipCover',new BufferAttribute(lip,1))
  next.boundingSphere=null
  next.boundingBox=null
  return next
}
