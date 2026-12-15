import {BufferGeometry, DataTexture, DoubleSide, Float32BufferAttribute, LinearFilter,
  LinearMipmapLinearFilter, Mesh, MeshDepthMaterial, MeshPhysicalMaterial,
  RGBADepthPacking, SRGBColorSpace, Vector3} from 'three'

const PI=Math.PI, TAU=2*PI
const rand=i=>{const a=Math.sin(i*12.9898+61.47)*43758.5453;return a-Math.floor(a)}
const mix=(a,b,t)=>a+(b-a)*t
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x))
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)}

// Head casts from [0,1.636,.043] in the original shared rig's rest space.
// Each ring is 0.1 rad apart, sampled at 16 azimuths. Percent-of-ellipsoid
// radii are taken from the base head so close crops follow the skull, not a dome.
const femaleScalp=[
  [99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99],
  [100, 100, 100, 100, 99, 99, 98, 98, 99, 98, 98, 99, 99, 100, 100, 100],
  [101, 101, 101, 101, 100, 99, 99, 98, 99, 98, 99, 99, 100, 101, 101, 101],
  [103, 103, 102, 102, 101, 100, 100, 98, 98, 98, 100, 100, 101, 102, 102, 103],
  [104, 104, 104, 103, 102, 101, 100, 98, 97, 98, 100, 101, 102, 103, 104, 104],
  [106, 106, 105, 105, 104, 103, 100, 98, 98, 97, 100, 103, 104, 105, 105, 106],
  [108, 107, 107, 107, 106, 105, 101, 98, 97, 98, 101, 105, 106, 107, 107, 107],
  [108, 108, 109, 109, 107, 105, 103, 97, 96, 97, 102, 105, 107, 109, 109, 108],
  [109, 109, 110, 109, 108, 105, 103, 97, 96, 97, 103, 105, 108, 109, 110, 109],
  [108, 109, 110, 108, 107, 106, 103, 97, 95, 97, 103, 106, 107, 108, 110, 109],
  [108, 109, 110, 107, 107, 107, 103, 95, 94, 95, 103, 107, 107, 107, 110, 109],
  [107, 108, 108, 104, 105, 106, 101, 94, 92, 94, 101, 106, 105, 104, 108, 108],
  [106, 107, 105, 102, 103, 104, 99, 92, 91, 92, 99, 104, 103, 102, 105, 107],
  [106, 107, 105, 99, 102, 101, 97, 91, 89, 91, 97, 101, 101, 99, 105, 107],
  [105, 108, 104, 97, 100, 100, 95, 88, 86, 88, 95, 99, 100, 97, 105, 108],
  [103, 102, 105, 96, 99, 98, 93, 86, 84, 86, 93, 98, 99, 96, 105, 102],
  [104, 65, 103, 96, 111, 97, 92, 84, 82, 84, 92, 97, 111, 96, 103, 65],
  [112, 95, 106, 97, 108, 95, 90, 82, 81, 82, 90, 95, 108, 97, 106, 95],
  [124, 99, 110, 98, 97, 92, 88, 80, 80, 80, 88, 92, 97, 98, 110, 99],
  [120, 105, 111, 99, 116, 89, 84, 78, 78, 78, 84, 89, 116, 99, 111, 105]
]
const maleScalp=[
  [99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99],
  [100, 100, 100, 100, 99, 99, 99, 99, 99, 99, 99, 99, 99, 100, 100, 100],
  [101, 101, 101, 101, 100, 100, 100, 100, 100, 100, 100, 100, 100, 101, 101, 101],
  [102, 102, 102, 102, 101, 101, 101, 100, 100, 100, 101, 101, 101, 102, 102, 102],
  [104, 103, 103, 103, 103, 102, 102, 101, 102, 101, 102, 102, 103, 103, 103, 103],
  [105, 105, 105, 105, 105, 104, 103, 103, 104, 103, 103, 104, 105, 105, 105, 105],
  [107, 107, 106, 106, 106, 106, 105, 105, 105, 105, 105, 106, 106, 106, 106, 107],
  [108, 108, 108, 108, 108, 107, 108, 105, 105, 105, 108, 107, 108, 108, 108, 108],
  [109, 108, 109, 108, 108, 108, 109, 106, 106, 106, 109, 108, 108, 108, 109, 108],
  [109, 109, 110, 109, 107, 108, 108, 107, 105, 107, 108, 108, 107, 109, 110, 109],
  [108, 110, 110, 108, 107, 107, 109, 106, 105, 106, 109, 107, 106, 108, 110, 110],
  [108, 111, 111, 106, 104, 104, 107, 105, 104, 105, 107, 104, 104, 106, 111, 111],
  [107, 111, 109, 104, 101, 101, 105, 102, 103, 102, 105, 101, 101, 104, 109, 111],
  [106, 111, 109, 102, 100, 99, 104, 100, 100, 100, 104, 99, 100, 102, 108, 111],
  [104, 109, 109, 100, 99, 98, 101, 98, 98, 98, 101, 98, 99, 100, 109, 109],
  [100, 106, 109, 99, 98, 96, 98, 96, 95, 96, 98, 96, 98, 99, 109, 106],
  [98, 72, 108, 100, 107, 96, 96, 93, 93, 93, 96, 96, 107, 100, 108, 72],
  [103, 101, 111, 101, 107, 95, 94, 91, 90, 91, 94, 95, 107, 101, 111, 101],
  [114, 104, 114, 103, 111, 94, 92, 89, 88, 89, 92, 94, 111, 103, 114, 104],
  [122, 108, 116, 104, 104, 93, 89, 85, 85, 85, 89, 93, 104, 104, 116, 108]
]

let atlas
function strandAtlas(){
  if(atlas)return atlas
  // Two authored tiles in one mipmapped texture: tight root/fill and tapered
  // outer fibers. Smooth, low-contrast luma keeps thin fibers from flashing.
  const tile=256,w=tile*2,h=256,data=new Uint8Array(w*h*4)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const feather=x>=tile, u=(x%tile+.5)/tile,v=(y+.5)/h
    const fiber=u*49+(.18*Math.sin(v*6.2+u*5)+.07*Math.sin(v*18+u*14))
    const id=Math.floor(fiber),f=Math.abs(fiber-id-.5)
    const core=1-smooth(.25,.52,f)
    const end=feather?.86+.139*rand(id+420):.97+.052*rand(id+24)
    const margin=feather?.27:.115
    const edge=smooth(.008,margin,u)*smooth(.008,margin,1-u)
    const nearRoot=1-smooth(.45,.88,v)
    const density=feather?mix(.34+.58*core,.80+.19*core,nearRoot):1
    const variation=feather?23*(rand(id+82)-.5):16*(rand(id+82)-.5)
    const wave=11*Math.sin(u*18+.83*Math.sin(v*8.6))
    const tone=(feather?136:107)+variation+wave*(feather?2.1:1)+core*13+5*Math.sin(v*3+id*.14)
    const k=(y*w+x)*4
    data[k]=data[k+1]=data[k+2]=tone
    data[k+3]=255*edge*density*(1-smooth(end-(feather?.14:.087),end,v))
  }
  atlas=new DataTexture(data,w,h)
  atlas.colorSpace=SRGBColorSpace
  atlas.generateMipmaps=true
  atlas.minFilter=LinearMipmapLinearFilter
  atlas.magFilter=LinearFilter
  atlas.needsUpdate=true
  return atlas
}

const womens={
  crop:{front:1.04,crown:1.68,side:.04,back:.13,flow:.35,rise:.003,part:-.30,fringe:[.29,.115]},
  sweep:{front:1.03,crown:1.72,side:.15,back:.19,flow:.96,rise:.008,part:-.43,fringe:[.49,.31]},
  bob:{front:1.01,crown:1.81,side:.61,back:.43,flow:.70,rise:.004,part:-.40,fringe:[.52,.26],long:true},
  tied:{front:.84,crown:1.69,side:.006,back:.18,flow:-.39,rise:.002,part:.16,fringe:[-.58,.028],tail:true},
}
const mens={
  crop:{front:1.06,crown:1.68,side:.007,back:.075,flow:.09,rise:.000,part:-.14,fringe:[-.12,.023],short:true,buzz:true},
  sweep:{front:.94,crown:1.72,side:.012,back:.068,flow:1.37,rise:.020,part:-.61,fringe:[.62,.25],short:true,parted:true},
  bob:{front:1.186,crown:1.70,side:.004,back:.083,flow:.43,rise:.012,part:.18,fringe:[-.30,.20],short:true,textured:true},
  tied:{front:.81,crown:1.68,side:.007,back:.086,flow:-.77,rise:.006,part:.23,fringe:[-.6,.027],short:true,brushed:true},
}

export function makeHairCards(scene,head,style,male){
  scene.updateMatrixWorld(true)
  const map=strandAtlas()
  const material=new MeshPhysicalMaterial({name:'Hair_Cards',map,alphaTest:.36,alphaToCoverage:false,
    side:DoubleSide,vertexColors:true,roughness:.88,specularIntensity:.08,anisotropy:.32,anisotropyRotation:PI*.50,
    envMapIntensity:.35})
  const depth=new MeshDepthMaterial({depthPacking:RGBADepthPacking,map,alphaTest:.39,side:DoubleSide})
  const p=[],uv=[],indices=[],colors=[]
  const toHead=head.matrixWorld.clone().invert().multiply(scene.matrixWorld)
  const vector=new Vector3()
  const position=(x,y,z)=>{vector.set(x,y,z).applyMatrix4(toHead);p.push(vector.x,vector.y,vector.z)}
  const cfg=(male?mens:womens)[style]??(male?mens.crop:womens.bob)
  const data=male?maleScalp:femaleScalp
  const stop=a=>{
    const f=Math.max(0,Math.cos(a)), side=Math.abs(Math.sin(a)), rear=Math.max(0,-Math.cos(a))
    const fringe=cfg.fringe[1]*Math.pow(Math.max(0,Math.cos(a-cfg.fringe[0])),12)
    const az=Math.acos(clamp(Math.cos(a),-1,1))
    // The short styles have explicit squared/rounded barbered outlines,
    // instead of sharing the part-to-temple curve of the long styles.
    if(cfg.buzz)return 1.075-.026*smooth(.16,.54,az)+.40*smooth(.56,1.51,az)+.279*smooth(1.47,2.77,az)
    if(cfg.brushed)return .855-.032*smooth(.20,.61,az)+.529*smooth(.64,1.45,az)+.412*smooth(1.45,2.72,az)
    return cfg.front+(cfg.crown-cfg.front)*(1-Math.pow(f,1.5))+
      cfg.side*Math.pow(side,1.4)*smooth(.14,.79,1-f)+cfg.back*rear+fringe
  }
  function shell(a,t,offset){
    const ang=((a%TAU)+TAU)%TAU, cell=ang*16/TAU,j=Math.floor(cell), k=(j+1)%16
    const row=clamp(t*10,0,18.999), i=Math.floor(row)
    // Ear intersections can appear suddenly below the hairline, so bound
    // isolated jumps at the nape/temple rather than puffing over the ear.
    const blend=r=>mix(clamp(r[j],87,112),clamp(r[k],87,112),cell-j)
    const m=mix(blend(data[i]),blend(data[i+1]),row-i)*.01
    const sn=Math.sin(t), cs=Math.cos(t)
    return [(m*.078+offset)*Math.sin(a)*sn,1.636+(m*.114+offset)*cs,
      .043+(m*.108+offset)*Math.cos(a)*sn]
  }
  function guide(a,t,offset){
    if(!cfg.long||t<=1.67)return shell(a,t,offset)
    const base=shell(a,1.67,offset)
    const e=(t-1.67)/.80, f=Math.max(0,Math.cos(a)), side=Math.abs(Math.sin(a))
    base[0]+=Math.sin(a)*(.008*e+.012*side*Math.sin(PI*e))
    base[1]-=(.100+.016*side)*e
    base[2]+=Math.cos(a)*(.015*e)-.002*f*e
    return base
  }
  function card(rows,across,point,feather,flip=false,value){
    const base=p.length/3, stride=across+1
    for(let i=0;i<=rows;i++)for(let j=0;j<=across;j++){
      const v=i/rows,u=j/across
      const xyz=point(u,v)
      position(...xyz)
      const [pigment,alpha]=value?value(xyz,u,v):[1,1]
      colors.push(pigment,pigment,pigment,alpha)
      uv.push((feather?.501:.001)+.498*(flip?1-u:u),v)
    }
    for(let i=0;i<rows;i++)for(let j=0;j<across;j++){
      const z=base+stride*i+j
      indices.push(z,z+stride,z+1,z+1,z+stride,z+stride+1)
    }
  }

  // The inner layer consists solely of overlapping alpha cards; wider root
  // ends guarantee coverage as they meet at the crown. The middle layer is
  // staggered by about half a card, so cuts never expose a matching gap.
  for(let row=0;row<3;row++){
    const count=[42,38,28][row], feather=row===2
    for(let j=0;j<count;j++){
      const k=j+row*61, heading=(j+row*.43)*TAU/count+cfg.part
      const start=row===0?.0015+.007*rand(k):row===1?.06+.05*rand(k):.13+.2*rand(k)
      const sw=stop(heading), f=Math.max(0,Math.cos(heading))
      const jitter=cfg.textured?.155:cfg.long?.094:cfg.buzz?.036:.062
      const cut=sw+(rand(k+10)-.5)*jitter+(row===0?.002:row===1?.018:cfg.buzz?.039:.092)
      const span=(row===0?.38:row===1?.317:.222)+.06*rand(k+33)
      const sideFlow=Math.sin(heading-cfg.part)
      const curl=(rand(k+45)-.5)*(cfg.textured?.19:.13)
      card(row===0?8:row===1?10:12,2,(u,v)=>{
        // Keep base card correspondence at the hairline, and let visible
        // overlay cards comb diagonally along their middle section.
        const t=mix(start,cut,v)
        const drift=cfg.flow*sideFlow*Math.sin(v*PI)*([.13,.37,.59][row])
        const curve=.026*Math.sin(v*8+k*.51)*Math.sin(v*PI)
        const a=heading-drift+curve+curl*v*v+(u-.5)*span*(.88+.20*Math.sin(v*PI))
        const frontLift=smooth(.45,1.01,f)*Math.pow(Math.sin(v*PI),1.2)
        const loft=cfg.rise*(.20+.80*frontLift)
        const ridges=.00057*Math.sin(PI*u)*Math.sin(v*PI)
        const growth=cfg.brushed?.0029*Math.sin(v*PI):0
        const base=cfg.long?.0044:cfg.buzz?.0016:cfg.short?.0025:.0033
        let lift=base+.00145*row+loft+ridges+growth
        if(cfg.parted)lift+=.0053*Math.max(0,Math.sin(heading-cfg.part))*Math.sin(v*PI)
        const point=guide(a,t,lift)
        const defined=1-smooth(.11,1.10,t)
        if(cfg.parted)point[1]+=.008*defined*(.52+.48*Math.sin(heading+.32))
        if(cfg.brushed){
          point[1]+=.019*defined
          point[2]-=.016*defined
        }
        if(cfg.textured)point[1]+=.005*(.45+.55*rand(k+4))*frontLift
        return point
      },feather,j%2===0,([x,y,z],u,v)=>{
        // Broad pigment variation in the upper cards reads under soft light
        // without relying on specular. Dark roots line the combed part.
        const mass=.93+.14*rand(k+792)
        const sweep=.05*Math.sin(PI*v)*(1-Math.abs(2*u-1))
        const partX=cfg.parted?-.027+.19*(z-.077):-.018+.13*(z-.052)
        const part=(cfg.parted||cfg.long)?0.16*(1-smooth(.0006,.008,Math.abs(x-partX)))*smooth(1.71,1.746,y):0
        return [mass+sweep-part,1]
      })
    }
  }
  // Select a few wider, deliberately staggered feather groups around the
  // forehead. Their alpha-tapered fiber tips cross the bulk outline so it
  // cannot read as a single comb-cut edge.
  if(!cfg.buzz){
    const fronts=cfg.brushed?[-.71,-.38,-.16,.22,.52]:[-.76,-.49,-.23,.12,.43,.70]
    for(let j=0;j<fronts.length;j++){
      const a=fronts[j], k=510+j
      const extra=(cfg.brushed?.027:cfg.textured?.077:.056)+.033*rand(k)
      const end=stop(a)+extra
      const spread=.10+.092*rand(k+5)
      const reach=.26+.15*rand(k+21)
      card(10,2,(u,v)=>{
        const t=end-reach+reach*v
        const turn=cfg.flow*.21*Math.sin(v*PI*.52)
        const b=a+turn*(.67+.33*Math.abs(a))+(u-.5)*spread+.022*Math.sin(v*5.2+k)
        const loft=cfg.rise*.51+Math.sin(PI*u)*.0011
        const q=guide(b,t,.0074+loft)
        if(cfg.brushed){
          const rise=1-smooth(.11,1.10,t)
          q[1]+=.019*rise
          q[2]-=.016*rise
        }
        return q
      },true,j%2===0,(_,u,v)=>[.98+.045*Math.sin(u*PI)*Math.sin(v*PI),.78+.22*(1-smooth(.23,.90,v))])
    }
  }
  // Narrow feather cards make the crop transition from its dense cropped top
  // to a close temple fade, still following the real head surface.
  if(cfg.buzz){
    const count=26
    for(let j=0;j<count;j++){
      const a=.68+j*(TAU-1.36)/(count-1),k=400+j
      const end=stop(a)+.11+.10*rand(k)
      card(8,1,(u,v)=>{
        const b=a+(u-.5)*.24
        return guide(b,end-.34+.34*v,.0027-.0013*v)
      },true,j%2===0,(_,u,v)=>[.86+.13*rand(k+5),mix(.94,.21,smooth(.25,.97,v))])
    }
  }
  // Wisps and tips read at the silhouette, but never separate into big ropes.
  const looseCount=cfg.buzz?8:cfg.short?12:18
  for(let j=0;j<looseCount;j++){
    const k=300+j, a=(j+.37)*TAU/looseCount+cfg.part
    const cut=stop(a),side=Math.sin(a), tip=cfg.long?.094:cfg.buzz?.028:.045
    card(8,1,(u,v)=>{
      const t=cut-.20+(tip+.20+.045*rand(k))*v
      const b=a+(rand(k+2)-.5)*.091*v*v+(u-.5)*(.012+.015*rand(k+15))
      const lift=(cfg.short?.008:.011)+(.002+.006*rand(k+3))*Math.sin(v*PI)+cfg.rise*.4
      return guide(b,t,lift+Math.abs(side)*.002*Math.sin(v*PI))
    },true,j%2===0)
  }
  if(cfg.tail){
    // Female gathered style only: short wrapped tail of dry tapered cards.
    for(let j=0;j<24;j++){
      const a=j*TAU/24
      card(12,2,(u,v)=>{
        const r=(.018+.016*Math.sin(v*PI))*(1-(.77+.16*rand(j+600))*Math.pow(v,2))
        const b=a+(u-.5)*.57+v*.63
        return [r*Math.sin(b)+.105*Math.pow(v,1.1),1.615-(.155+.021*rand(j+401))*v,
          -.063-.052*Math.sin(v*2)+r*Math.cos(b)]
      },j>=15,j%2===0)
    }
  }
  const geo=new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute(p,3))
  geo.setAttribute('uv',new Float32BufferAttribute(uv,2))
  geo.setAttribute('color',new Float32BufferAttribute(colors,4))
  geo.setIndex(indices);geo.computeVertexNormals()
  const hair=new Mesh(geo,material)
  hair.name='Avatar_HairCards'
  hair.customDepthMaterial=depth
  hair.castShadow=true
  hair.frustumCulled=false
  head.add(hair)
  return {hair,depth}
}
