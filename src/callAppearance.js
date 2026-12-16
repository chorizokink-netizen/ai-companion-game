import {BufferAttribute} from 'three'

/** Screen-space cut before skinning. The common vertex/Morph UV address stays
 * intact so fitted outfits, sparse expressions, skin colors and ageing agree. */
export function upperBodyGeometry(geometry,limit=1.19){
  const pos=geometry.getAttribute('position'),index=geometry.getIndex()
  if(!pos||!index)return geometry
  const indices=[],groups=geometry.groups.length?geometry.groups:[{start:0,count:index.count,materialIndex:0}]
  const output=[]
  for(const g of groups){
    const from=indices.length
    for(let i=g.start;i+2<g.start+g.count;i+=3){
      const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2)
      if(Math.max(pos.getY(a),pos.getY(b),pos.getY(c))>=limit)indices.push(a,b,c)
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
      '  diffuseColor.rgb *= mix(vec3(1.),vec3(1.11,.88,.90),callSkin.g*.43);\n'+
      '#endif')
    .replace('/* CALL_SKIN_ROUGH */','#ifdef USE_MAP\nroughnessFactor=mix(roughnessFactor,.365,callSkin.b*.82);\n#endif')
    .replace('/* CALL_SKIN_DEPTH */', '#ifdef USE_MAP\ndh+=vec2(dFdx(callSkin.r),dFdy(callSkin.r))*.00021;\n#endif')
}

export function callFiberFinish(material,atlas,brow,female){
  const m=material.clone()
  m.customProgramCacheKey=()=>brow?'call-brow-fibres-v24':female?'call-lash-soft-v24':'call-lash-fibres-v24'
  m.onBeforeCompile=shader=>{
    shader.uniforms.callFibreAtlas=atlas
    const base=brow?'.0':'.5'
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>','#include <common>\nuniform sampler2D callFibreAtlas;')
      .replace('#include <color_fragment>',
        '#include <color_fragment>\n#ifdef USE_MAP\n'+
        'float strands=texture2D(callFibreAtlas,vec2(vMapUv.x,'+base+'+vMapUv.y*.5)).a;\n'+
        'diffuseColor.rgb*=mix(.78,1.08,smoothstep(.25,1.0,strands));\n'+
        (!brow&&female?'if(vMapUv.y>.53)diffuseColor.a*=vMapUv.y<.78?1.-smoothstep(.655,.720,vMapUv.y):1.-smoothstep(.865,.925,vMapUv.y);\n':'')+
        '#endif')
  }
  return m
}
