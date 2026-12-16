const miraLayers=Object.freeze(['Hair_F_Bob','Mira_Bob_Root_Underlay','Mira_Scalp_Lining','Mira_V6_Layered_Locks','Mira_V9_Contiguous_Inner_Locks']);
const markoLayers=Object.freeze(['Hair_M_Crop','Marko_Crop_Soft_Edge','Marko_Scalp_Lining']);
function groom(id,file,replaces,uk,pl,en){
 return Object.freeze({id,path:'avatars/'+file+'.glb',replaces,labels:Object.freeze({uk,pl,en})});
}
export const callHairstyles=Object.freeze({
 female:Object.freeze([
   groom('low-ponytail','mira-hair-low-ponytail',miraLayers,'Низький хвіст','Niski kucyk','Low ponytail'),
   groom('shoulder-waves','mira-hair-shoulder-waves',miraLayers,'Хвилі до плечей','Fale do ramion','Shoulder-length waves')
 ]),
 male:Object.freeze([
   groom('side-sweep','marko-hair-side-sweep',markoLayers,'Чубчик набік','Grzywka na bok','Side-swept fringe'),
   groom('brushed-back','marko-hair-brushed-back',markoLayers,'Зачесане назад','Zaczesane do tyłu','Brushed back')
 ])
});

export function callHairstyle(gender,id) {
 return callHairstyles[gender]?.find(option=>option.id===id)??null;
}
export function savedHair(gender){
 try{return callHairstyle(gender,localStorage.getItem('tykho:call-hair:'+gender))?.id??null}
 catch{return null}
}
export function saveHair(gender,id){
 try{
   const slot='tykho:call-hair:'+gender;
   if(callHairstyle(gender,id))localStorage.setItem(slot,id);
   else localStorage.removeItem(slot);
 }catch{}
}
