const rgb=color=>Number.parseInt(color.slice(1),16);

export const callRooms=Object.freeze({
 female:Object.freeze([
  Object.freeze({id:'default',labels:{uk:'Вітальня',pl:'Salon',en:'Living room'}}),
  Object.freeze({id:'kitchen',labels:{uk:'Кухня',pl:'Kuchnia',en:'Kitchen'}}),
 ]),
 male:Object.freeze([
  Object.freeze({id:'default',labels:{uk:'Кімната з гітарою',pl:'Pokój z gitarą',en:'Guitar room'}}),
  Object.freeze({id:'loggia',labels:{uk:'Лоджія',pl:'Loggia',en:'Loggia'}}),
 ]),
});

export function validCallRoom(gender,id){
 return callRooms[gender]?.find(room=>room.id===id)?.id??'default';
}
const roomSlot=gender=>'tykho:call-room:'+gender;
export function savedCallRoom(gender,fallback='default'){
 try{return validCallRoom(gender,localStorage.getItem(roomSlot(gender))??fallback)}catch{return fallback}
}
export function saveCallRoom(gender,id){
 try{localStorage.setItem(roomSlot(gender),validCallRoom(gender,id))}catch{}
}

/** Freeze the local-time variant at the beginning of each call.
 * Directions: +X right, +Y up, +Z toward the viewer. */
export function callBackdrop(gender,hour,selection){
 const sex=gender==='male'?'male':'female';
 const cast=sex==='male'?'marko':'mira';
 const variant=hour>=7&&hour<18?'day':'evening';
 const room=validCallRoom(sex,selection);
 const id=cast+(room==='default'?'':'-'+room)+'-'+variant;
 // Preserve the accepted default rooms' cache-invalidation filenames.
 const revised=room==='default'&&id!=='marko-day';
 const stem='backgrounds/'+id+(revised?'-v3':'');
 return {id,cast,room,variant,regular:stem+'.webp',large:stem+'@3x.webp'};
}

export function callRoomLighting(id,profiles,night=false){
 const {fallback,exposure,fill,front,rim}=profiles[id];
 const [x,y,z]=front.direction;
 const length=Math.hypot(x,y,z);
 const dim=night ? .90 : 1;
 return {fallback,exposure:exposure*(night ? .94 : 1),
   lighting:{
     lightAmbientColor:rgb(fill.color),lightAmbientIntensity:fill.intensity*dim,
     lightDirectColor:rgb(front.color),lightDirectIntensity:front.intensity*dim,
     lightDirectPhi:Math.acos(y/length),lightDirectTheta:Math.atan2(x,z),
   },
   rim:{...rim,intensity:rim.intensity*dim,color:rgb(rim.color)}};
}
