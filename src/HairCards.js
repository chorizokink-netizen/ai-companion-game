import {BufferGeometry, DataTexture, DoubleSide, Float32BufferAttribute, LinearFilter,
  LinearMipmapLinearFilter, Mesh, MeshDepthMaterial, MeshPhysicalMaterial,
  RGBADepthPacking, SRGBColorSpace, Vector3} from 'three'

const rand=(i)=>{const a=Math.sin(i*12.9898+61.47)*43758.5453;return a-Math.floor(a)}
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)}
let atlas
function strandAtlas(){
  if(atlas)return atlas
  // Mobile mipmapped, unpremultiplied RGBA. Solid at the roots; ends
  // dissolve one fibre at a time rather than cutting all cards at one length.
  const w=256,h=256,data=new Uint8Array(w*h*4)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=(x+.5)/w,v=(y+.5)/h
    const strandU=u*33+.27*Math.sin(v*9+u*5)+.12*Math.sin(v*25+u*16)
    const strand=Math.floor(strandU),f=Math.abs(strandU-strand-.5)
    const end=.68+.33*rand(strand+24)
    const edge=smooth(.008,.20,u)*smooth(.008,.20,1-u)
    const density=1-smooth(.22,.52,f)
    const ends=smooth(.66,.93,v)
    const grain=(1-ends)*(.74+.26*density)+ends*density
    const fine=.83+.17*Math.sin((u*79+v*.39)*Math.PI*2)
    const tone=(24+102*rand(strand+88)+18*density)*fine
    const k=(y*w+x)*4
    data[k]=data[k+1]=data[k+2]=tone
    data[k+3]=255*edge*(1-smooth(end-.08,end,v))*grain
  }
  atlas=new DataTexture(data,w,h)
  atlas.colorSpace=SRGBColorSpace
  atlas.generateMipmaps=true
  atlas.minFilter=LinearMipmapLinearFilter
  atlas.magFilter=LinearFilter
  atlas.needsUpdate=true
  return atlas
}

const profile={
  bob:{part:-.26,sweep:.90,side:.70,back:.57,front:1.04,volume:.010},
  sweep:{part:.24,sweep:1.0,side:.09,back:.048,front:1.18,volume:.009},
  crop:{part:-.22,sweep:.31,side:.006,back:.025,front:1.08,volume:.0015},
  tied:{part:-.12,sweep:.33,side:.017,back:.063,front:1.10,volume:.004},
}

export function makeHairCards(scene,head,style,male){
  scene.updateMatrixWorld(true)
  const map=strandAtlas()
  const material=new MeshPhysicalMaterial({name:'Hair_Cards',map,alphaTest:.29,alphaToCoverage:true,
    side:DoubleSide,roughness:.69,specularIntensity:.22,anisotropy:.57,anisotropyRotation:Math.PI*.5})
  const depth=new MeshDepthMaterial({depthPacking:RGBADepthPacking,map,alphaTest:.36,side:DoubleSide})
  const p=[],uv=[],indices=[]
  const toHead=head.matrixWorld.clone().invert().multiply(scene.matrixWorld)
  const position=(x,y,z)=>{const q=new Vector3(x,y,z).applyMatrix4(toHead);p.push(q.x,q.y,q.z)}
  const w=male?.096:.096,y0=1.650,z0=male?.048:.052,d=male?.119:.116,h=.117
  const cfg=profile[style]??profile.crop
  const cropped=cfg===profile.crop
  function card(count,across,point,flip=false){
    const base=p.length/3, stride=across+1
    for(let i=0;i<=count;i++)for(let j=0;j<=across;j++){
      const v=i/count,u=j/across
      position(...point(u,v))
      uv.push(flip?1-u:u,v)
    }
    for(let i=0;i<count;i++)for(let j=0;j<across;j++){
      const z=base+stride*i+j
      indices.push(z,z+stride,z+1,z+1,z+stride,z+stride+1)
    }
  }

  // Stagger the short root, middle and top locks. The long bob follows the
  // temple before dropping around the ears; the sides and ends aren't
  // tied to an identical spherical cross-section or latitude.
  for(let row=0;row<3;row++){
    const count=[34,35,28][row]
    for(let j=0;j<count;j++){
      const k=j+row*41
      const heading=(j+row*.43)*Math.PI*2/count+cfg.part
      const front=Math.max(0,Math.cos(heading))
      const side=Math.abs(Math.sin(heading))
      const fringe=style==='bob' ? .26*Math.pow(Math.max(0,Math.cos(heading-.61)),12)
        : style==='sweep'?.17*Math.pow(Math.max(0,Math.cos(heading+.32)),9):0
      const baseStop=cfg.front+((cropped?1.64:1.77)-cfg.front)*(1-Math.pow(front,1.8))+
        (cfg.side*Math.pow(side,1.4)*smooth(.13,.74,1-front)+cfg.back*(1-front)*(.75-.38*side))+fringe
      const cut=baseStop+(rand(k)-.5)*(cropped?.078:.22)+(row===1?.021:row===2?(cropped?.027:.058):-.034)
      const start=row===0?.37+.15*rand(k+6):row===1?.15+.20*rand(k+6):.028+.07*rand(k+6)
      const spread=(row===2?.33:.28)+.096*rand(k+11)
      const curl=(rand(k+22)-.5)*.49
      const skew=Math.sin(heading-cfg.part)
      const offset=cfg.volume+.004*row
      card(12,2,(u,v)=>{
        const wav=(.024+.027*rand(k+76))*Math.sin(v*7+k*.77)
        const lead=cfg.sweep*skew*(1-v)*(1-v)
        const a=heading-lead+wav*Math.sin(v*Math.PI)+curl*v*v+(u-.5)*spread*(.64+.47*Math.sin(v*1.76))
        const t=start+(cut-start)*v
        const flare=style==='bob'?.020*side*Math.pow(v,2):cropped?-.007*side*smooth(.37,.95,v):.002
        const ridge=.004*Math.sin(Math.PI*u)*(.70+.30*Math.sin(v*2.7))
        const radius=.001+.0025*row+ridge+cfg.volume*.80*Math.sin(v*2.27)+.003*rand(k+4)
        const relief=offset*.26*Math.sin(v*3)
        const mid=Math.sin(Math.min(t,1.78))
        const whorl=1-smooth(.027,.94,t)
        const back=Math.max(0,-Math.cos(a))
        const lock=style==='bob'? .027*(1-front)*smooth(.59,1,v):0
        return [(w+radius+flare)*Math.sin(a)*mid + Math.sin(cfg.part)*.048*whorl,
          y0+(h+radius+relief)*Math.cos(t)-lock,
          z0+(d+radius+flare*.27)*Math.cos(a)*mid-.015*back*smooth(.65,1,v)-.012*whorl]
      },j%2===0)
    }
  }
  // Slim outer hairs cross the bulk of the hairstyle and resolve against the
  // background, including a few longer loose fibres along each cheek.
  const looseCount=cropped?14:30
  for(let j=0;j<looseCount;j++){
    const a=j*Math.PI*2/looseCount+cfg.part
    const front=Math.max(0,Math.cos(a)), side=Math.abs(Math.sin(a)), k=300+j
    const cut=cfg.front+(cropped?.47:.65)*(1-front)+cfg.side*side*smooth(.20,.70,1-front)+cfg.back*(1-front)*(.77-.27*side)
    const spread=.007+.012*rand(k+3)
    const length=.28+.64*rand(k+26)
    const loose=rand(k+30)
    card(12,2,(u,v)=>{
      const t=cut-length*(1-v)+(cropped?.014+.048*rand(k):.10+.13*rand(k))*v
      const twirl=(loose-.50)*.29*v*v
      const b=a+twirl+(u-.5)*spread+.044*Math.sin(v*4+loose*6)
      const r=(cropped?.006:.013)+cfg.volume*.8+((cropped?.003:.008)+.010*rand(k+5))*smooth(.08,.58,v)*
        (1-.32*smooth(.64,1,v))
      const flare=style==='bob'?.020*side*smooth(.33,.9,v):0
      return [(w+r+flare)*Math.sin(b)*Math.sin(Math.min(t,1.78)),y0+(h+r)*Math.cos(t),
        z0+(d+r+flare*.5)*Math.cos(b)*Math.sin(Math.min(t,1.78))]
    },j%2===0)
  }
  if(style==='tied'){
    for(let j=0;j<24;j++){
      const a=j*Math.PI/12
      card(14,2,(u,v)=>{
        const r=(.020+.013*Math.sin(v*Math.PI))*(1-(.77+.16*rand(j+600))*Math.pow(v,2))
        const b=a+(u-.5)*.56+v*.83
        return [r*Math.sin(b)+.028*v,1.635-(.192+.027*rand(j+401))*v,
          -.065-.075*Math.sin(v*2)+r*Math.cos(b)]
      },j%2===0)
    }
  }
  const geo=new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute(p,3))
  geo.setAttribute('uv',new Float32BufferAttribute(uv,2))
  geo.setIndex(indices);geo.computeVertexNormals()
  const hair=new Mesh(geo,material)
  hair.name='Avatar_HairCards'
  hair.customDepthMaterial=depth
  hair.castShadow=true
  hair.frustumCulled=false
  head.add(hair)
  return {hair,depth}
}
