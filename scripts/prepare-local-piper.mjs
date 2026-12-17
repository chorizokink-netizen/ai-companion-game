// Maintainer tool: installs pinned local assets, then creates reference WAVs.
// Neither this downloader nor any external URL is used by the shipped browser.
import {createHash} from 'node:crypto';
import {copyFile,mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createPiperSession,synthesizePiper,PIPER_RUNTIME,PIPER_STEM} from '../src/ai/piper-wasm.mjs';
import {commonPiperPhrases} from '../src/ai/piper-chunks.mjs';
import {normalizePiperUkrainian} from '../src/ai/piper-uk-text.mjs';

const root=new URL('../',import.meta.url);
const voice=new URL('public/voice/',root);
const review=new URL('status/review/voice/',root);
const path=(folder,name)=>fileURLToPath(new URL(name,folder));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const hf='https://huggingface.co/rhasspy/piper-voices/';
const rev='614fc090ceb399b07c52e6c9e4c8cc6523a44b9f';
const folder='/uk/uk_UA/ukrainian_tts/medium/';
const ortPrefix='https://raw.githubusercontent.com/microsoft/onnxruntime/v1.22.0/';
const upstream=[
  [PIPER_STEM+'.onnx',hf+'resolve/'+rev+folder+PIPER_STEM+'.onnx','7920419ac5f6fd8b6450520f24b52ed5a319cb53dd018fbcd71c9e079cbac84f'],
  [PIPER_STEM+'.onnx.json',hf+'raw/'+rev+folder+PIPER_STEM+'.onnx.json','4e96e72917ca9b94edc77d6ccfee03a73f450ba2fc1ca93c2e562bc014e5aa55'],
  ['MODEL_CARD',hf+'raw/'+rev+folder+'MODEL_CARD','ce09d0c9d1d90cdc98d1ea8a4ecbdeb5e937d44593876e4194302c5eabbaad9d'],
  ['Piper-voices-README.md',hf+'raw/'+rev+'/README.md','33e93643fce5180886300f9f0070eeeab8af148efb8e84361f8904def80fd9fb'],
  ['ONNX-Runtime-LICENSE',ortPrefix+'LICENSE','2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c'],
  ['ONNX-Runtime-ThirdPartyNotices.txt',ortPrefix+'ThirdPartyNotices.txt','e9e90971a8e75a9a8ac0c6412e29c1202d079998389915aa485f46c816c3b4cc'],
];
const fromPackage=[
  [PIPER_RUNTIME+'.wasm','71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4'],
  [PIPER_RUNTIME+'.mjs','30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8'],
];
const samples=[
  ['mira-01','female','day','Привіт! Як до тебе звертатися?'],
  ['mira-02','female','night','Не спиться? Як до тебе звертатися?'],
  ['mira-03','female',null,'Якщо маєш 5 хвилин, залишайся. Розкажеш, як минув день? 🌙'],
  ['marko-01','male','day','Привіт! Я Марко, а тебе як звати?'],
  ['marko-02','male','night','Не спиться? Я Марко, а тебе як звати?'],
  ['marko-03','male',null,'У мене є 2 варіанти, з чого почати. Що тобі зараз до душі? ✨'],
];

async function matched(file,hash){
  try{return digest(await readFile(file))===hash}catch(error){if(error.code!=='ENOENT')throw error;return false}
}
async function download(url,file){
  const cmd=process.platform==='win32'?'curl.exe':'curl';
  await new Promise((resolve,reject)=>{
    const child=spawn(cmd,['--fail','--silent','--show-error','--location','--retry','3','--max-time','240','--output',file,url],{stdio:'inherit'});
    child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(new Error('Download failed: '+url)));
  });
}
async function install(name,hash,write){
  const target=path(voice,name);
  if(await matched(target,hash))return;
  const temp=target+'.part-'+process.pid;
  try{
    await write(temp);
    if(!await matched(temp,hash))throw new Error('SHA-256 mismatch: '+name);
    await rename(temp,target);
  }finally{await rm(temp,{force:true})}
}

await mkdir(voice,{recursive:true});
await mkdir(review,{recursive:true});
for(const [name,url,hash] of upstream)await install(name,hash,temp=>download(url,temp));
const require=createRequire(import.meta.url);
const runtimeDir=dirname(require.resolve('onnxruntime-web/wasm'));
for(const [name,hash] of fromPackage)await install(name,hash,temp=>copyFile(pathToFileURL(runtimeDir+'/'+name),temp));

if(!process.argv.includes('--assets-only')){
  const model=await readFile(new URL(PIPER_STEM+'.onnx',voice));
  const config=JSON.parse(await readFile(new URL(PIPER_STEM+'.onnx.json',voice),'utf8'));
  const engine=await createPiperSession({model,config,wasm:new URL(PIPER_RUNTIME+'.wasm',voice),mjs:new URL(PIPER_RUNTIME+'.mjs',voice)});
  try{
    for(const [name,gender,kind,text] of process.argv.includes('--common-only')?[]:samples){
      const speech=normalizePiperUkrainian(text);
      const wave=new Uint8Array(await synthesizePiper(engine,speech,gender));
      await writeFile(path(review,name+'.wav'),wave);
      if(kind)await writeFile(path(voice,`greeting-${gender}-${kind}.wav`),wave);
      console.log(name,((wave.byteLength-44)/44100).toFixed(2)+' s',speech);
    }
    for(const gender of ['female','male'])for(const [kind,text] of Object.entries(commonPiperPhrases)){
      if(kind===(gender==='male'?'mira-farewell':'marko-farewell'))continue;
      const wave=await synthesizePiper(engine,normalizePiperUkrainian(text),gender);
      await writeFile(path(voice,`greeting-${gender}-${kind}.wav`),new Uint8Array(wave));
    }
  }finally{await engine.session.release()}
}
