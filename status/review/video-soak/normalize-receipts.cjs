const fs=require('node:fs');const path=require('node:path');
const {createHash}=require('node:crypto');
const [dest,root,...lanes]=process.argv.slice(2);
if(!dest||!root||!lanes.length)throw Error('Usage: node normalize-receipts.cjs DEST RUNS_DIR LANE ...');
fs.mkdirSync(dest,{recursive:true});
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const scrub=(value)=>{
 if(typeof value==='string')return value
   .replace(/[A-Z]:[\\/](?:Users[\\/][^\\/\s]+)[\\/][^\s"']*/gi,'<local-workspace>')
   .replace(/\/workspace\/scratch\/[A-Za-z0-9._/-]+/g,'<cloud-workspace>');
 if(Array.isArray(value))return value.map(scrub);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,scrub(v)]));
 return value;
};
for(const lane of lanes){
 if(!/^[a-z0-9-]+$/.test(lane))throw Error('Unexpected lane');
 const draft=path.join(root,lane);
 const receipt={lane,sourceSha256:{}};
 for(const file of ['summary.json','events.ndjson','browser-counters.json']){
  const here=path.join(draft,file);if(!fs.existsSync(here))continue;
  const raw=fs.readFileSync(here);receipt.sourceSha256[file]=sha(raw);
  const bytes=raw.toString('utf8').replace(/^\uFEFF/,'');
  if(file.endsWith('ndjson')){
   receipt.events=bytes.split(/\r?\n/).filter(Boolean).map(s=>scrub(JSON.parse(s)));
  }else if(file==='summary.json'){
   receipt.summary=scrub(JSON.parse(bytes));
  }else{
   const data=JSON.parse(bytes);
   receipt.frameCounters=scrub(data);
  }
 }
 if(!receipt.summary)throw Error('Missing completed/failed run summary: '+lane);
 const json=JSON.stringify(receipt);
 if(/secret|authorization|set-cookie|ProfilePath/i.test(json))throw Error('Review possible sensitive data: '+lane);
 fs.writeFileSync(path.join(dest,lane+'.json'),json+'\n');
}
