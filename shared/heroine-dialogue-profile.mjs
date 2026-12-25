// A single configured inventory combines the unchanged signed recording contract
// with authored runtime text. Text rows have stable IDs but no audio/clip claims.
// A heroine replacement selects this profile through ACTIVE_HEROINE.speech.dialogue;
// its own validated manifest supplies the matching footage and recordings.
import {ACTIVE_HEROINE} from './heroine-config.mjs';
import signedUk from './heroine-signed-uk.json' with {type:'json'};
import textUk from './heroine-dialogue-text-uk.json' with {type:'json'};
const normalized=text=>text.normalize('NFKC').toLocaleLowerCase('uk').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const freezeRow=row=>Object.freeze({...row,...(row.tags?{tags:Object.freeze([...row.tags])}:{})});
const entries=Object.freeze([...signedUk.map(row=>freezeRow({...row,kind:'recorded'})),...textUk.map(freezeRow)]);
const byId=Object.freeze(Object.fromEntries(entries.map(row=>[row.id,row])));
const unique=new Set(entries.map(row=>normalized(row.text)));
if(Object.keys(byId).length!==entries.length||unique.size!==entries.length||entries.some(row=>!row.id||!row.text||row.text.length>175||!['recorded','text'].includes(row.kind)))throw Error('Invalid heroine dialogue inventory');
const preferredRecorded=Object.freeze({
 greeting:['hello','hi','how-are-you','how-day'],
 general:['rich-mira-general-01','rich-mira-general-02','listening','together','how-are-you','how-day'],
 sadness:['rich-mira-sadness-01','sorry','listening','together'],
 loneliness:['rich-mira-loneliness-01','rich-mira-loneliness-02','rich-mira-loneliness-03','together','listening'],
 tired:['rich-mira-tired-01','rich-mira-tired-02','understand','listening','together'],
 joy:['rich-mira-joy-01','rich-mira-joy-02','great'],
 goodbye:['rich-mira-goodbye-01','rich-mira-goodbye-02','see-you','bye'],
});
const directIds=Object.freeze({night:['good-night','rich-mira-goodbye-02','direct-night-wish'],thanks:['please','direct-thank-you'],talk:['of-course','together','okay','good'],hardDay:['rich-mira-sadness-01','hard-day','sorry']});
const group=key=>Object.freeze(Object.fromEntries([...new Set(entries.filter(row=>row.group===key).map(row=>row.key))].map(intent=>[intent,Object.freeze(entries.filter(row=>row.group===key&&row.key===intent).map(row=>row.text))])));
const texts=ids=>Object.freeze(ids.map(id=>{if(!byId[id])throw Error('Missing heroine dialogue row '+id);return byId[id].text;}));
const fromIds=values=>Object.freeze(Object.fromEntries(Object.entries(values).map(([key,ids])=>[key,texts(ids)])));
const signed=fromIds(preferredRecorded),direct=fromIds(directIds),additional=group('additional'),scenario=group('scenario');
const preferred=Object.freeze(Object.fromEntries(entries.filter(row=>row.group==='preferred').map(row=>[row.key,row.text])));
const profile=Object.freeze({id:'signed-uk',entries,byId,signed,direct,additional,scenario,preferred,fixedIdentity:byId['identity-ai'].text});
export const dialogueProfiles=Object.freeze({'signed-uk':profile});
export function configuredDialogueProfile(id){const value=dialogueProfiles[id];if(!value)throw Error('Unknown heroine dialogue profile '+id);return value;}
export const heroineDialogueProfile=(config=ACTIVE_HEROINE)=>configuredDialogueProfile(config.speech.dialogue);
