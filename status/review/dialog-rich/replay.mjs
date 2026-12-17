import {readFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const folder=dirname(fileURLToPath(import.meta.url));
const root=resolve(process.argv[2]??join(folder,'../../..'));
const {createRichLocalDialogue}=await import(pathToFileURL(join(root,'src/ai/rich-local-dialog.mjs')).href);
const scenarios=JSON.parse(readFileSync(join(folder,'scenarios.json'),'utf8'));
const dialogues=scenarios.map(({id,title,persona,turns})=>{
 let now=Date.UTC(2026,0,1,18,0);const entries=new Map();
 const storage={getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,v),removeItem:k=>entries.delete(k)};
 const dialog=createRichLocalDialogue(persona==='marko'?'male':'female',storage,true,{now:()=>now});
 const greeting=dialog.greeting().text;
 return {id,title,persona,greeting,turns:turns.map(input=>{
  now+=5_000;
  const {text,intent,reaction}=dialog.reply(input);
  return {input,text,intent,reaction};
 })};
});
console.log(JSON.stringify(dialogues,null,2));
