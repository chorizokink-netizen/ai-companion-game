// Native single-video calls should not force a second silent expression immediately after actual
// animated recorded speech, or repeat the exact same optional expression every turn.
export function allowNativeReaction({reaction,recordedPresented=false,previous,now=0}){
 if(!reaction)return false;
 if(reaction==='farewell')return true;
 if(recordedPresented)return false;
 return !previous||previous.key!==reaction||now-previous.at>=25000;
}
