const rgb=color=>Number.parseInt(color.slice(1),16);

/** Resolve once per call; never switch light or backdrop while talking.
 * Directions point from the portrait toward the light in camera coordinates:
 * +X right, +Y up, +Z toward the viewer. */
export function callBackdrop(gender,hour){
 const cast=gender==='male'?'marko':'mira';
 const variant=hour>=7&&hour<18?'day':'evening';
 const id=cast+'-'+variant;
 // A new pathname also invalidates older cache-first PWA installs;
 // the build adds a second, content-derived revision to each URL.
 const revised=id!=='marko-day';
 const stem='backgrounds/'+id+(revised?'-v3':'');
 return {id,cast,variant,regular:stem+'.webp',large:stem+'@3x.webp'};
}

export function callRoomLighting(id,profiles){
 const {fallback,exposure,fill,front,rim}=profiles[id];
 const [x,y,z]=front.direction;
 const length=Math.hypot(x,y,z);
 return {fallback,exposure,
   lighting:{
     lightAmbientColor:rgb(fill.color),lightAmbientIntensity:fill.intensity,
     lightDirectColor:rgb(front.color),lightDirectIntensity:front.intensity,
     lightDirectPhi:Math.acos(y/length),lightDirectTheta:Math.atan2(x,z),
   },
   rim:{...rim,color:rgb(rim.color)}};
}
