import {loadPhoto} from './call-photos.js';
import {BoxGeometry,CapsuleGeometry,CircleGeometry,Color,CylinderGeometry,DirectionalLight,DoubleSide,Group,HemisphereLight,LatheGeometry,Mesh,MeshBasicMaterial,MeshStandardMaterial,PerspectiveCamera,PlaneGeometry,PointLight,Scene,SphereGeometry,SRGBColorSpace,Texture,TorusGeometry,Vector2} from 'three';
const mat=(color,roughness=.7,extra={})=>new MeshStandardMaterial({color,roughness,...extra});
const mesh=(g,geometry,material,x=0,y=0,z=0)=>{const o=new Mesh(geometry,material);o.position.set(x,y,z);g.add(o);return o};
const box=(g,x,y,z,w,h,d,m)=>mesh(g,new BoxGeometry(w,h,d),m,x,y,z);
const disc=(g,x,y,z,r,h,m)=>mesh(g,new CylinderGeometry(r,r,h,48),m,x,y,z);
const ellipsoid=(g,x,y,z,rx,ry,rz,m)=>{const o=mesh(g,new SphereGeometry(1,24,16),m,x,y,z);o.scale.set(rx,ry,rz);return o};
const ring=(g,x,y,z,r,t,m)=>mesh(g,new TorusGeometry(r,t,12,52),m,x,y,z);
function notebook(g,m,angle){
 const b=new Group();g.add(b);b.rotation.y=angle;
 const paper=mat('#d7c6a9'),mark=mat('#b99a68'),line=mat('#ac977e');
 box(b,0,.039,0,.43,.060,.57,paper);
 for(const y of [.006,.073])box(b,0,y,0,.456,.013,.59,m);
 box(b,-.222,.04,0,.021,.081,.588,m);
 for(let i=0;i<5;i++) box(b,.217,.022+i*.008,0,.001,.001,.55,line);
 box(b,.075,.081,.002,.003,.001,.467,mark);
 for(const z of [-.230,.230])box(b,.010,.082,z,.32,.001,.002,mark);
 const med=disc(b,-.057,.083,0,.067,.002,mark);med.scale.z=1.30;
 box(b,-.057,.085,0,.035,.002,.081,m);return b;
}
function mug(g){
 const clay=mat('#a9c7bc',.23),inside=mat('#765132',.22),stone=mat('#c5b29a'),dark=mat('#a78e74');
 disc(g,0,.019,0,.28,.036,stone);ring(g,0,.038,0,.249,.010,dark).rotation.x=-Math.PI/2;
 const profile=[[0,0],[.102,0],[.12,.025],[.152,.18],[.152,.234],[.145,.241],[.134,.236],[.132,.203],[.109,.04],[0,.032]].map(v=>new Vector2(...v));
 mesh(g,new LatheGeometry(profile,56),clay,0,.037,0);
 disc(g,0,.235,0,.134,.003,inside);
 const handle=ring(g,.163,.170,0,.088,.021,clay);handle.scale.set(.76,.97,1);
 for(let i=0;i<18;i++){
  const a=i*2.39996; const r=.068+((i%5)*.011);
  disc(g,Math.cos(a)*r,.237,Math.sin(a)*r,.0025+((i%3)*.0009),.0004,mat(i%2?'#a58155':'#6d492e'));
 }
}
function guitar(g){
 const wood=mat('#b3753e',.27),maple=mat('#deb27b',.31),dark=mat('#4b2821'),metal=mat('#b4aba0',.29),hole=mat('#241a17');
 const front=new Group();g.add(front);
 const body=ellipsoid(front,0,.32,0,.237,.257,.069,wood);
 ellipsoid(front,0,.56,0,.171,.187,.062,wood);
 ellipsoid(front,0,.30,.041,.219,.246,.032,maple);
 ellipsoid(front,0,.55,.043,.157,.17,.029,maple);
 disc(front,0,.487,.074,.071,.003,hole).rotation.x=Math.PI/2;
 ring(front,0,.487,.077,.081,.006,dark);ring(front,0,.487,.078,.092,.0025,wood);
 box(front,0,.268,.083,.194,.033,.014,dark);
 box(front,0,.278,.091,.143,.005,.006,mat('#e3ceaf'));
 box(front,0,.885,.013,.074,.545,.052,wood);
 box(front,0,.865,.045,.080,.535,.017,dark);
 box(front,0,1.203,.012,.110,.17,.035,wood).rotation.x=-.19;
 for(let i=0;i<12;i++)box(front,0,.631+i*.037,.057,.079,.002,.003,metal);
 for(let i=0;i<6;i++)box(front,(i-2.5)*.009,.72,.093,.0013,.90,.0013,metal);
 for(let i=0;i<3;i++)for(const side of [-1,1])ellipsoid(front,side*.063,1.159+i*.049,.017,.024,.009,.014,metal);
 front.rotation.set(-.05,-.24,-.14);body.name='GuitarBody';
}
function dinner(g){
 const ceramic=mat('#eee1cf',.29),rim=mat('#a7aea2'),pasta=mat('#d39d55',.42),crust=mat('#a46038'),greens=[mat('#576b36'),mat('#77894a'),mat('#405b39')],tomato=mat('#b84d36',.35);
 disc(g,0,.022,0,.34,.031,ceramic);ring(g,0,.045,0,.313,.021,ceramic).rotation.x=-Math.PI/2;
 ring(g,0,.042,0,.286,.003,rim).rotation.x=-Math.PI/2;
 for(let i=0;i<40;i++){const a=i*2.39996,r=.018+Math.sqrt(i/39)*.126;
  const piece=mesh(g,new CapsuleGeometry(.013,.052,4,8),i%9? pasta:crust,Math.cos(a)*r+.075,.062+((i%4)*.009),Math.sin(a)*r+.021);
  piece.rotation.set(Math.PI/2,(i*.74)%Math.PI,(i*.91)%Math.PI);}
 for(let i=0;i<21;i++){const a=i*2.39996,r=.035+Math.sqrt(i/20)*.076;
  const leaf=ellipsoid(g,Math.cos(a)*r-.113,.064+((i%3)*.010),Math.sin(a)*r-.043,.039,.006,.020,greens[i%3]);leaf.rotation.set(.16,i,.22);}
 for(const [x,z] of [[-.119,.025],[-.195,-.019],[-.077,-.097],[.052,-.057]])ellipsoid(g,x,.081,z,.035,.025,.025,tomato);
 const steel=mat('#d0c7ae',.29);box(g,.422,.014,.026,.027,.014,.40,steel).rotation.y=-.09;
 for(let i=0;i<4;i++)box(g,.399+i*.012,.016,-.191,.004,.013,.063,steel);
}
function pane(g,night,view){
 const wood=mat('#a38971'),wall=mat('#ae9b87'),sky=mat(night?'#203651':'#a0b7bc',1,{emissive:night?'#19263c':'#9db4b7',emissiveIntensity:night?.38:.5,side:DoubleSide});
 const glass=mesh(g,new PlaneGeometry(4,3),sky,0,1.45,-1.34);glass.name='Sky';
 if(view){
  const map=new Texture(view);map.colorSpace=SRGBColorSpace;map.needsUpdate=true;
  sky.dispose();glass.material=new MeshBasicMaterial({map,color:night?'#9baecb':'#e0e6ea',toneMapped:false});
 }
 for(const [x,w,h] of [[-1.42,.16,2.1],[1.42,.16,2.1],[0,.065,2.1]])box(g,x,1.49,-.40,w,h,.14,wood);
 for(const [y,h] of [[.42,.12],[2.53,.12],[1.49,.045]])box(g,0,y,-.395,3,h,.14,wood);
 box(g,0,.37,-.34,3.09,.08,.36,wood);
 for(const x of [-1.89,1.89])box(g,x,1.54,-.48,.88,2.97,.31,wall);
 if(view)return;
 if(night)ellipsoid(g,-.68,2.05,-1.2,.15,.15,.022,mat('#e1d8ba',1,{emissive:'#c8bb94',emissiveIntensity:.75}));
 const far=mat(night?'#253848':'#768c86'),near=mat(night?'#26303b':'#6d8070');
 for(let i=0;i<14;i++){const x=-1.85+i*.288,h=.22+(Math.sin(i*2.15)*.5+.5)*.64;
  box(g,x,.27+h*.5,-1.15,.22,h,.11,i%2?far:near);
  if(night)for(let y=.30;y<h+.15;y+=.15)for(const s of [-1,1])if((i+Math.round(y*100)+s)%3)
   box(g,x+s*.044,y,-1.088,.025,.027,.005,mat('#a38d66',1,{emissive:'#b2935b',emissiveIntensity:.5}));
 }
}
function woodenTable(s,foot){
 const wood=mat(foot?'#8f7160':'#86604a',.57),line=mat(foot?'#856859':'#765542');
 box(s,0,-.074,.12,3,.144,2.3,wood);
 for(let i=0;i<35;i++){
  const z=-.925+i*.060, x=Math.sin(i*14)*.37;
  box(s,x,-.001,z,2.30+Math.sin(i*3)*.48,.001,.0016,line);
 }
}
export function prepareRoomPhoto(key,signal){
 if(key!=='window')return null;
 const timeout=AbortSignal.timeout(1300);
 return loadPhoto(import.meta.env.BASE_URL+'models/window-evening.webp',signal?AbortSignal.any([signal,timeout]):timeout).catch(()=>null);
}
export function createRoomPhoto(key,{night=false,alternate=false,room=null,view=null}={}){
 const scene=new Scene();scene.background=new Color(night?'#3b333a':'#a29281');
 const camera=new PerspectiveCamera(key==='window'?49:43,1,.04,24);
 const g=new Group();scene.add(g);
 scene.add(new HemisphereLight(night?'#a4b9d1':'#fff4e7','#a18b7e',night?1.27:1.75));
 const warm=new DirectionalLight('#ffe3c3',night?2.45:2.18);
 warm.position.set(alternate?-2.8:1.15,3.8,1.2);scene.add(warm);
 const bounce=new PointLight('#afd2dc',4.2,6,2);bounce.position.set(-1.3,1.0,1.8);scene.add(bounce);
 const tabletop=['cup','book','dinner'].includes(key);
 if(tabletop)woodenTable(scene,room==='kitchen');
 if(key==='cup'){mug(g);const book=notebook(g,mat('#6a665b'),-.31);book.position.set(-.57,0,-.21);camera.position.set(.56,.59,1.05);camera.lookAt(-.025,.104,-.03);}
 if(key==='book'){const b=notebook(g,mat('#546c68'),.30);b.position.z=-.048;b.rotation.z=.017;camera.position.set(.52,.88,1.10);camera.lookAt(0,.026,-.05);}
 if(key==='dinner'){dinner(g);camera.position.set(.48,1.07,1.12);camera.lookAt(0,.03,0);}
 if(key==='guitar'){woodenTable(scene,false);guitar(g);box(scene,0,.83,-.44,2.6,1.8,.12,mat('#84766e'));camera.position.set(.53,.86,2.13);camera.lookAt(.06,.68,0);}
 if(key==='window'){pane(g,night,view);camera.position.set(.33,1.32,1.78);camera.lookAt(-.04,1.52,-.43);}
 camera.rotateZ(alternate?-.029:.021);camera.updateMatrixWorld(true);
 return {scene,camera,dispose(){scene.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.map?.dispose();o.material.dispose();}})}};
}
