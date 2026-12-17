import {isNightCall} from './night-call.js';

const looks={
 female:{tee:['Сіра футболка з принтом','Szary T-shirt z nadrukiem','Grey printed tee'],forest:['Темно-зелений светр','Ciemnozielony sweter','Forest-green sweater'],linen:['Світлий в’язаний джемпер','Jasny sweter z dzianiny','Light knit pullover'],lounge:['Піжамна кофта','Góra od piżamy','Pajama top']},
 male:{tee:['Бежевий светр','Beżowy sweter','Beige sweater'],charcoal:['Темна футболка','Ciemny T-shirt','Dark tee'],check:['Фланелевий світшот у клітинку','Flanelowa bluza w kratę','Plaid flannel sweatshirt'],lounge:['Піжамна кофта','Góra od piżamy','Pajama top']},
};
const sex=gender=>gender==='male'?'male':'female';
const cast=gender=>sex(gender)==='male'?'marko':'mira';
const keyFor=gender=>'tykho:rocketbox-top:'+sex(gender);
export const rocketboxTopKeys=(gender,night)=>Object.keys(looks[sex(gender)]).filter(key=>night||key!=='lounge');
export const validRocketboxTop=(gender,value)=>Object.hasOwn(looks[sex(gender)],value)?value:'tee';
export const rocketboxTopLabel=(gender,key,lang)=>looks[sex(gender)][validRocketboxTop(gender,key)][lang==='pl'?1:lang==='en'?2:0];
export function rocketboxTopAt(gender,hour,store){
 if(isNightCall(hour))return 'lounge';
 try{
  const result=validRocketboxTop(gender,(store??localStorage).getItem(keyFor(gender)));
  return result==='lounge'?'tee':result;
 }catch{return 'tee'}
}
export function saveRocketboxTop(gender,key,hour,store){
 if(isNightCall(hour)||key==='lounge')return;
 try{(store??localStorage).setItem(keyFor(gender),validRocketboxTop(gender,key))}catch{}
}
export function rocketboxTopTexture(gender,key){
 const id=validRocketboxTop(gender,key);
 return id==='tee'?null:'avatars/wardrobe-rb/'+cast(gender)+'-'+id+'.webp';
}
export function rocketboxWardrobePoster(gender,key){
 const id=validRocketboxTop(gender,key);
 return id==='tee'?null:'posters/rocketbox-wardrobe/'+cast(gender)+'-'+id+'.webp';
}
export const rocketboxTopTextures=Object.keys(looks).flatMap(gender=>rocketboxTopKeys(gender,true).map(key=>rocketboxTopTexture(gender,key)).filter(Boolean));
export const rocketboxWardrobePosters=Object.keys(looks).flatMap(gender=>rocketboxTopKeys(gender,true).map(key=>rocketboxWardrobePoster(gender,key)).filter(Boolean));
