import {createHash} from 'node:crypto';
import {readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function shareGradedAAC(output,v3,graded){
  if(!graded?.graded||!v3)return 0;
  let bytes=0;
  for(const id of Object.keys(graded.portraits)){
    const dir=join(output,graded.path,'neural-packs','v4',id);
    const manifest=JSON.parse(await readFile(join(dir,'manifest.json'),'utf8'));
    for(const clip of manifest.phrases){
      const name=clip.file.replace(/\.mp4$/,'.m4a');
      const duplicate=join(dir,name);
      const local=await readFile(duplicate),canonical=await readFile(join(output,v3.path,id,name));
      if(!local.equals(canonical)||canonical.length!==clip.audio?.bytes||sha(canonical)!==clip.audio?.sha256)
        throw Error('Cannot share nonidentical AAC: '+clip.id+' '+id);
      await rm(duplicate);bytes+=local.length;
    }
  }
  graded.sharedAudioPath=v3.path;
  return bytes;
}
