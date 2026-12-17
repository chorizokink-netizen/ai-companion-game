import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const into=dirname(fileURLToPath(import.meta.url));
const read=file=>JSON.parse(readFileSync(file,'utf8'));
const transcript=read(process.argv[2]??join(into,'generated.json'));
const score=read(process.argv[3]??join(into,'ratings.json'));
const scenarios=read(join(into,'scenarios.json'));
const scenariosById=new Map(scenarios.map(x=>[x.id,x]));
const scoreById=new Map(Object.entries(score));
const normalize=x=>String(x).replaceAll('|','\\|').replace(/\r?\n/g,' ').trim();
const mark=x=>x ? 'так' : 'ні';
const totals={pass:0,count:0,persona:{mira:{pass:0,count:0},marko:{pass:0,count:0}}};
const list=transcript.scenarios??transcript;
if (!Array.isArray(list)||list.length!==15||new Set(list.map(x=>x.id)).size!==15) throw Error('Expected 15 distinct transcript scenarios');
const rows=[];
for (const item of list) {
  const x=scenariosById.get(item.id);
  const review=scoreById.get(item.id);
  if(!x||!review||review.length!==8||item.turns?.length!==8)throw Error('Missing scenario or turn ratings '+item.id);
  rows.push('',`## ${x.id}. ${x.title} · ${x.persona==='mira'?'Міра':'Марко'}`,'','| № | Сказано | Відповідь | Як жива людина |','|---:|---|---|---|');
  for(const [i,t] of item.turns.entries()){
    const rawInput=t.input??t.user??t.phrase;
    const rawReply=t.reply?.text??t.text??t.reply??t.response?.text;
    if((rawInput&&rawInput!==x.turns[i])||typeof rawReply!=='string'||!rawReply.trim()) throw Error('Unexpected transcript value in '+x.id+' turn '+(i+1));
    const q=review[i];
    if(!Array.isArray(q)||typeof q[0]!=='boolean'||(!q[0]&&typeof q[1]!=='string'))throw Error('Missing rationale for '+x.id+' turn '+(i+1));
    const [pass,reason]=q;
    totals.count++; totals.pass+=+pass; totals.persona[x.persona].count++; totals.persona[x.persona].pass+=+pass;
    rows.push(`| ${i+1} | ${normalize(x.turns[i])} | ${normalize(rawReply)} | ${mark(pass)}${reason?' · '+normalize(reason):''} |`);
  }
}
const header=['# Перевірка розширеного українського діалогу','',
 `**${totals.pass}/${totals.count} «так»** у 15 діалогах по 8 реплік: Міра ${totals.persona.mira.pass}/${totals.persona.mira.count}, Марко ${totals.persona.marko.pass}/${totals.persona.marko.count}.`,'',
 'Вхідні фрази синтетичні; відповіді нижче залишено без редагування. Це редакторська оцінка за [критеріями](rubric.md) після повторного прогону тих самих сценаріїв і виправлення правил та фраз. Це не незалежне дослідження за участю користувачів і не оцінка голосу чи анімації. «Ні» супроводжується причиною.','',
 '[Вхідні сценарії](scenarios.json) · [Машиночитні оцінки](ratings.json) · [Скрипт відтворення](replay.mjs).'];
const output=[...header,...rows,''].join('\n');
writeFileSync(process.argv[4]??join(into,'README.md'),output,'utf8');
console.log(JSON.stringify(totals));
