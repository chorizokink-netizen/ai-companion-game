import test from 'node:test';
import assert from 'node:assert/strict';
import {callBackdrop,callRooms,callRoomLighting,validCallRoom} from './call-backdrop.js';
import profiles from '../public/backgrounds/lighting.json' with {type:'json'};

test('calls select their own room and one local-time lighting preset',()=>{
 for(const [gender,cast] of [['female','mira'],['male','marko']]){
  for(const [h,variant] of [[6,'evening'],[7,'day'],[17,'day'],[18,'evening'],[23,'evening']]){
   const x=callBackdrop(gender,h);
   assert.equal(x.variant,variant);
   const version=x.id==='marko-day'?'':'-v3';
   assert.equal(x.regular,`backgrounds/${cast}-${variant}${version}.webp`);
   assert.equal(x.large,`backgrounds/${cast}-${variant}${version}@3x.webp`);
   const light=callRoomLighting(x.id,profiles);
   assert.equal(Math.sign(light.rim.direction[0]),cast==='marko'&&variant==='day'?1:-1);
   assert(light.rim.direction[2]<0);
   assert(light.lighting.lightDirectIntensity>0);
  }
 }
});

test('each selectable room has two distinct assets and a dedicated light rig',()=>{
 const ids=Object.entries(callRooms).flatMap(([gender,rooms])=>rooms.flatMap(({id})=>[12,19].map(hour=>callBackdrop(gender,hour,id).id)));
 assert.equal(new Set(ids).size,8);
 assert.deepEqual(Object.keys(profiles).sort(),ids.sort());
 assert.equal(callBackdrop('female',12,'kitchen').large,'backgrounds/mira-kitchen-day@3x.webp');
 assert.equal(callBackdrop('male',19,'loggia').regular,'backgrounds/marko-loggia-evening.webp');
 assert.equal(validCallRoom('female','loggia'),'default');
 assert.equal(validCallRoom('male','../../remote'),'default');
 for(const {fallback,exposure,fill,front,rim} of Object.values(profiles)){
   assert.match(fallback,/^#[a-f0-9]{6}$/i);
   assert(exposure>1&&exposure<2);
   for(const light of [fill,front,rim]){
     assert.match(light.color,/^#[a-f0-9]{6}$/i);
     assert(light.intensity>0&&light.intensity<3);
   }
   for(const {direction} of [front,rim]){
     assert.equal(direction.length,3);
     assert(direction.every(Number.isFinite));
     assert(Math.hypot(...direction)>.9);
   }
 }
 assert(profiles['marko-day'].fill.intensity>profiles['mira-day'].fill.intensity);
 assert(profiles['marko-day'].front.intensity>profiles['mira-day'].front.intensity);
});

test('all four Mira room plates keep native and mobile sizes in their per-asset budget',async()=>{
 const {default:sharp}=await import('sharp');
 const {stat}=await import('node:fs/promises');
 for(const room of ['default','kitchen'])for(const hour of [12,19]){
  const backdrop=callBackdrop('female',hour,room);
  for(const [file,width,height] of [[backdrop.regular,390,844],[backdrop.large,1170,2532]]){
   const url=new URL('../public/'+file,import.meta.url);
   assert((await stat(url)).size<=250_000,file);
   const meta=await sharp(url.pathname).metadata();
   assert.deepEqual([meta.width,meta.height,meta.format],[width,height,'webp'],file);
  }
 }
});
