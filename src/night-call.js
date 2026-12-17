/** Freeze this profile at call entry, using the device's local hour. */
export function isNightCall(hour){
 return Number.isInteger(hour)&&(hour>=22&&hour<24||hour>=0&&hour<6);
}
export const nightVoice=Object.freeze({volume:.8,rateScale:.9});
export const normalVoice=Object.freeze({volume:1,rateScale:1});
const greetings={uk:'Не спиться?',pl:'Nie możesz zasnąć?',en:'Still awake?'};
export function nightOpening(line,lang){
 const greeting=greetings[lang]??greetings.uk;
 const match=/^(?:Привіт|Cześć|Hi|Hello)(?:,\s*([^!?.]+))?[!.]\s*/iu.exec(line);
 if(!match)return line?greeting+' '+line:greeting;
 const prefix=match[1]?greeting.slice(0,-1)+', '+match[1]+'?':greeting;
 const rest=line.slice(match[0].length);
 return prefix+(rest?' '+rest:'');
}
