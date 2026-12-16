export const callTops={
  female:{tee:null,sweater:'avatars/mira-top-sweater.glb',plaid:'avatars/mira-top-plaid.glb'},
  male:{tee:null,hoodie:'avatars/marko-top-hoodie.glb',turtleneck:'avatars/marko-top-turtleneck.glb'},
};
const labels={
  uk:{title:'Одяг',tee:'Футболка',sweater:'М’який светр',plaid:'Картата сорочка',hoodie:'Худі',turtleneck:'Светр із горлом',error:'Не вдалося завантажити одяг'},
  pl:{title:'Ubranie',tee:'T-shirt',sweater:'Miękki sweter',plaid:'Koszula w kratę',hoodie:'Bluza z kapturem',turtleneck:'Golf',error:'Nie udało się wczytać ubrania'},
  en:{title:'Outfit',tee:'T-shirt',sweater:'Soft sweater',plaid:'Plaid shirt',hoodie:'Hoodie',turtleneck:'Turtleneck',error:'Could not load the outfit'},
};
export const topLabels=lang=>labels[lang]??labels.uk;
export const topGender=gender=>gender==='male'?'male':'female';
export const topPreference=gender=>'tykho:call-top:'+topGender(gender);
export function validTop(gender,value){
  return Object.hasOwn(callTops[topGender(gender)],value)?value:'tee';
}
export function savedTop(gender){
  try{return validTop(gender,localStorage.getItem(topPreference(gender)))}
  catch{return 'tee'}
}
export function saveTop(gender,value){
  try{localStorage.setItem(topPreference(gender),validTop(gender,value))}catch{}
}
