import {readFileSync,writeFileSync} from 'node:fs';
const source=new URL('../store/privacy.md',import.meta.url);
const dest=new URL('../public/privacy.html',import.meta.url);
const escape=text=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const inline=text=>{
  let out='',end=0;
  for(const match of text.matchAll(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g)){
    out+=escape(text.slice(end,match.index))+'<a href="'+escape(match[2])+'" rel="noreferrer">'+escape(match[1])+'</a>';
    end=match.index+match[0].length;
  }
  return out+escape(text.slice(end));
};
const body=readFileSync(source,'utf8').trim().split(/\r?\n\s*\r?\n/).map(block=>{
  if(block.startsWith('## '))return '<h2>'+inline(block.slice(3))+'</h2>';
  if(block.startsWith('# '))return '<h1>'+inline(block.slice(2))+'</h1>';
  return '<p>'+inline(block.replace(/\r?\n/g,' '))+'</p>';
}).join('\n');
const html='<!doctype html>\n<html lang="uk">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="color-scheme" content="dark">\n<title>Політика конфіденційності · Тихо вдома</title>\n<style>\nhtml{background:#1b211a;color:#f6eadb;font-family:system-ui,sans-serif;line-height:1.6}body{margin:0 auto;max-width:680px;padding:2rem 1.25rem 3rem}h1,h2{font-family:Georgia,serif;line-height:1.2;font-weight:600}h1{font-size:clamp(2rem,7vw,3rem)}h2{margin-top:2rem}a{color:#ffcca7}a:focus-visible{outline:2px solid #ffcca7;outline-offset:3px}\n</style>\n</head>\n<body>\n<nav><a href="./">← Тихо вдома</a></nav>\n<main>\n'+body+'\n</main>\n</body>\n</html>\n';
if(process.argv.includes('--check')){
  if(readFileSync(dest,'utf8').replace(/\r\n/g,'\n')!==html)throw new Error('Run node scripts/render-privacy.mjs to update public/privacy.html');
}else writeFileSync(dest,html);
