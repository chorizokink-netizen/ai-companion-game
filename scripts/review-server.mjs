import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const prefix='/ai-companion-game/';
const dist=process.env.REVIEW_DIST||'dist', port=Number(process.env.REVIEW_PORT||4173);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.mp3':'audio/mpeg','.webmanifest':'application/manifest+json'};
http.createServer((q,s)=>{let u=new URL(q.url,'http://127.0.0.1');if(!u.pathname.startsWith(prefix)){s.writeHead(404).end();return}
 const p=decodeURIComponent(u.pathname.slice(prefix.length))||'index.html';if(p.split('/').includes('..')){s.writeHead(404).end();return}
 const file=path.join(dist,p);if(!fs.existsSync(file)||!fs.statSync(file).isFile()){s.writeHead(404).end();return}
 s.setHeader('content-type',types[path.extname(p)]||'application/octet-stream');fs.createReadStream(file).pipe(s);
}).listen(port,'127.0.0.1',()=>console.log('Review on project subpath at 127.0.0.1:'+port));
