import {execFile} from 'node:child_process';
import {mkdir,readFile,stat} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {promisify} from 'node:util';
import {selfieLooks,videoSelfieFiles} from '../src/call-video-handheld.js';

const ffmpeg=promisify(execFile);
export async function buildVideoSelfies(output,portraits){
  for(const id of portraits){
    const files=videoSelfieFiles(id),dir=join(output,'media-r5','neural-packs','v4',id);
    const pack=JSON.parse(await readFile(join(dir,'manifest.json'),'utf8'));
    for(const [index,look] of selfieLooks.entries()){
      const target=join(output,files[index]);
      await mkdir(dirname(target),{recursive:true});
      const clip=join(dir,pack.assets[look.state].file);
      const filter=[
        'crop='+[look.width,look.height,look.x,look.y].join(':'),
        'scale=510:680',
        'rotate='+look.roll+':fillcolor=black',
        'crop=480:640',
        'format=rgb24',
        "colorbalance=rs=.028:gs=.007:bs=-.024:rm=.025:gm=.007:bm=-.021:rh=.009:bh=-.014:pl=1",
        'eq=brightness=.022:contrast=1.025:saturation=1.04',
        'format=yuvj420p',
      ].join(',');
      await ffmpeg('ffmpeg',['-hide_banner','-loglevel','error','-y','-threads','1','-filter_threads','1',
        '-ss',String(look.seconds),'-i',clip,'-frames:v','1','-vf',filter,'-c:v','mjpeg','-threads','1','-q:v','3','-update','1',target]);
      const {size}=await stat(target);
      if(size<1024||size>140_000)throw Error('Invalid video selfie size: '+target);
    }
  }
}
