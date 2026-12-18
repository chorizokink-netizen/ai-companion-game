import {resolve} from 'node:path';
import {readFile,readdir,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const portraits=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];
const states=['listen','think','greet','smile','empathy','farewell'];
const digest=data=>createHash('sha256').update(data).digest('hex');
const guard=(ok,message)=>{if(!ok)throw Error('Neural pack: '+message)};

async function buildNeuralVersion(out,version){
  const base=resolve(out,'neural-packs/v'+version);
  const files=await readdir(base).catch(error=>{if(error.code==='ENOENT')return [];throw error});
  if(!files.length)return {};
  guard(portraits.every(id=>files.includes(id)),'all six portrait folders are required');
  return Object.fromEntries(await Promise.all(portraits.map(async id=>{
    const folder=resolve(base,id),manifest=await readFile(resolve(folder,'manifest.json'));
    guard(manifest.length<=48*1024,'manifest exceeds limit for '+id);
    const data=JSON.parse(manifest);
    const [width,height]=version>1?[720,1280]:[360,640];
    guard(data.version===version&&data.portraitId===id&&data.actor===(id.startsWith('mira')?'mira':'mark')&&
      data.width===width&&data.height===height&&
      Array.isArray(data.phrases)&&data.phrases.length>=20&&data.phrases.length<=30&&
      data.assets&&Object.keys(data.assets).length===states.length,'invalid manifest for '+id);
    const entries=[...states.map(state=>data.assets[state]),...data.phrases];
    const seen=new Set(),phraseIds=new Set();
    // HD cap is decimal bytes and includes the signed manifest itself.
    const limit=version>1?8_000_000:10*1024*1024;
    const size=entries.reduce((bytes,entry)=>bytes+(Number.isSafeInteger(entry?.bytes)?entry.bytes:0),version>1?manifest.length:0);
    guard(size<=limit,'v'+version+' pack exceeds storage budget for '+id);
    for(const [i,entry] of entries.entries()){
      guard(entry&&/^[-a-z0-9]{1,48}\.mp4$/.test(entry.file)&&!seen.has(entry.file)&&
        Number.isSafeInteger(entry.bytes)&&entry.bytes>=24&&entry.bytes<=2*1024*1024&&
        /^[a-f0-9]{64}$/.test(entry.sha256), 'invalid clip for '+id);
      seen.add(entry.file);
      if(i>=states.length){
        guard(/^[-a-z0-9]{1,48}$/.test(entry.id??'')&&!phraseIds.has(entry.id)&&
          typeof entry.text==='string'&&entry.text.trim()&&entry.text.length<=180&&
          Array.isArray(entry.tags)&&entry.tags.length<=12&&entry.tags.every(tag=>typeof tag==='string'&&tag.length<=64),
          'invalid phrase for '+id);
        phraseIds.add(entry.id);
      }
      const path=resolve(folder,entry.file);
      const info=await stat(path);
      guard(info.isFile()&&info.size===entry.bytes,'byte length mismatch for '+id+'/'+entry.file);
      const bytes=await readFile(path);
      guard(digest(bytes)===entry.sha256&&bytes.toString('ascii',4,8)==='ftyp'&&bytes.includes(Buffer.from('moof')),
        'wrong SHA-256 or non-fragmented MP4 for '+id+'/'+entry.file);
    }
    return [id,digest(manifest)];
  })));
}

export async function buildNeuralPacks(out){
  const [v1,v2,v3]=await Promise.all([1,2,3].map(version=>buildNeuralVersion(out,version)));
  await Promise.all(portraits.filter(id=>v2[id]&&v3[id]).map(async id=>{
    const phrases=async version=>new Map(JSON.parse(await readFile(resolve(out,'neural-packs/v'+version,id,'manifest.json'),'utf8'))
      .phrases.map(({id,text})=>[id,text]));
    const [prior,current]=await Promise.all([phrases(2),phrases(3)]);
    guard(prior.size===current.size&&[...prior].every(([clip,text])=>current.get(clip)===text),
      'v3 must preserve the phrase IDs and exact v2 text for '+id);
  }));
  return {v1,v2,v3};
}
