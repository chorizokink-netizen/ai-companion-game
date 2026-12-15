import {BufferGeometry, DataTexture, DoubleSide, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, SRGBColorSpace, Vector3} from 'three'

const rand=(i)=>{const a=Math.sin(i*12.9898+61.47)*43758.5453;return a-Math.floor(a)}
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)}
let atlas
function strandAtlas(){
  if(atlas)return atlas
  // Each unpremultiplied RGBA texel is authored here. Open space between fibre
  // bunches and individually tapered tips remain visible at grazing angles.
  const w=128,h=128,data=new Uint8Array(w*h*4)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=(x+.5)/w,v=(y+.5)/h
    const strand=Math.floor(u*51),f=Math.abs((u*51)%1-.5)
    const end=.75+.24*rand(strand+24)
    const edge=smooth(.03,.16,u)*smooth(.03,.16,1-u)
    const grain=(1-smooth(.31,.56,f))*(.60+.40*rand(strand))
    const tone=48+89*rand(strand+88)+20*Math.sin(v*2.9+strand*.71)
    const k=(y*w+x)*4
    data[k]=data[k+1]=data[k+2]=tone
    data[k+3]=255*edge*(1-smooth(end-.15,end,v))*grain
  }
  atlas=new DataTexture(data,w,h)
  atlas.colorSpace=SRGBColorSpace
  atlas.generateMipmaps=true
  atlas.minFilter=LinearMipmapLinearFilter
  atlas.magFilter=LinearFilter
  atlas.needsUpdate=true
  return atlas
}

export function makeHairCards(scene,head,style,male){
  scene.updateMatrixWorld(true)
  const map=strandAtlas()
  const material=new MeshStandardMaterial({name:'Hair_Cards',map,alphaTest:.27,alphaToCoverage:true,side:DoubleSide,roughness:.79})
  const depth=new MeshDepthMaterial({depthPacking:RGBADepthPacking,map,alphaTest:.31,side:DoubleSide})
  const p=[],uv=[],indices=[]
  const toHead=head.matrixWorld.clone().invert().multiply(scene.matrixWorld)
  const position=(x,y,z)=>{const q=new Vector3(x,y,z).applyMatrix4(toHead);p.push(q.x,q.y,q.z)}
  const w=male?.096:.096,y0=1.650,z0=male?.048:.052,d=male?.119:.116,h=.117
  const sidePart=style==='sweep'?.31:style==='bob'?.42:.12
  const count=38
  for(let row=0;row<2;row++)for(let j=0;j<count;j++){
    const k=j+row*count
    const heading=(j+row*.43)*Math.PI*2/count
    const front=Math.max(0,Math.cos(heading))
    const overEye=style==='bob' ? .26*Math.pow(Math.max(0,Math.cos(heading-.54)),9):0
    const cutoff=(1.86-.65*Math.pow(front,1.25))+overEye
    const stop=cutoff+(rand(k)-.5)*.09+(row?.026:0)+(style==='bob'?.11:0)
    const start=row?.43:.055+.055*rand(k+6)
    const base=p.length/3,steps=9
    for(let i=0;i<=steps;i++){
      const v=i/steps,t=start+(stop-start)*v
      const angle=heading+sidePart*(1-v)*(1-v)
      const radius=.002+.004*row+.003*Math.sin(v*Math.PI)+.002*rand(k+4)
      const span=(.24+.064*rand(k+11))*(.74+.26*v)
      for(let jx=0;jx<=2;jx++){
        const u=jx/2,a=angle+(u-.5)*span,scale=Math.sin(t)
        const longer=style==='bob' ? .112*(1-front)*smooth(.40,.83,v):0
        const short=style==='crop' ? .013*(1-front)*smooth(.5,1,v):0
        const tucked=style==='tied' ? .015*(1-front)*smooth(.61,1,v):0
        const fold=.0018*Math.sin(Math.PI*u)*Math.sin(Math.PI*v)
        position((w+radius+fold)*Math.sin(a)*scale,
          y0+(h+radius+fold)*Math.cos(t)-longer+short+tucked,
          z0+(d+radius+fold)*Math.cos(a)*scale)
        uv.push(u,v)
      }
    }
    for(let i=0;i<steps;i++)for(let jx=0;jx<2;jx++){
      const z=base+3*i+jx
      indices.push(z,z+3,z+1,z+1,z+3,z+4)
    }
  }
  if(style==='tied'){
    for(let j=0;j<20;j++){
      const base=p.length/3,a=j*Math.PI/10,steps=14
      for(let i=0;i<=steps;i++){
        const v=i/steps,r=(.021+.012*Math.sin(v*Math.PI))*(1-.86*Math.pow(v,2))
        for(let side=0;side<2;side++){
          const b=a+(side-.5)*.58+v*.78
          position(r*Math.sin(b)+.028*v,1.638-.207*v,-.061-.075*Math.sin(v*2)+r*Math.cos(b))
          uv.push(side,v)
        }
      }
      for(let i=0;i<steps;i++){
        const z=base+2*i
        indices.push(z,z+2,z+1,z+1,z+2,z+3)
      }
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
