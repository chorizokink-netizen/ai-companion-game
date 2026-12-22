// Production roster. Keep dormant source assets in Git; only enabled cast ships.
export const markoEnabled=false;
export const companionCasts=Object.freeze(markoEnabled
  ? {female:'mira',male:'marko'} : {female:'mira'});
export const companionGenders=Object.freeze(Object.keys(companionCasts));
export const authoredPortraits=Object.freeze(['mira','marko'].flatMap(cast=>[1,2,3].map(n=>cast+'-'+n)));
export const companionPortraits=Object.freeze(authoredPortraits.filter(id=>Object.values(companionCasts).includes(id.split('-')[0])));
export const enabledCompanion=gender=>Object.hasOwn(companionCasts,gender);
export const companionGender=gender=>enabledCompanion(gender)?gender:'female';
export function savedCompanionGender(saved){
  return saved?.gender==='male'||saved?.gender==='female'?companionGender(saved.gender):null;
}
export function disabledDialoguePlugin(){
  return {name:'disabled-companion-dialogue',setup(build){
    if(!markoEnabled)build.onLoad({filter:/[/\\]local-dialog[/\\]marko\.json$/},()=>({contents:'{}',loader:'json'}));
  }};
}
export function disabledCompanionAsset(file){
  // Match whole path tokens only: female, woman and shared media stay intact.
  return !markoEnabled&&/(?:^|[\/._-])(?:marko|male|man)(?=$|[\/._-])/iu.test(String(file).replaceAll('\\','/'));
}
