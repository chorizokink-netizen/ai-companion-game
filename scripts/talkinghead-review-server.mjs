/** Serve the pinned upstream index.html and local avatar/voice fixtures.
 * Only rewrite transport URLs and the demo's preset list; engine code is untouched.
 */
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
const [upstream,deps,fixture]=process.argv.slice(2)
const mime={'.html':'text/html;charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.glb':'model/gltf-binary','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.wav':'audio/wav'}
const port=Number(process.env.REVIEW_PORT??4174)
const routes={
  'https://d3js.org/d3.v6.min.js':'/deps/d3/dist/d3.min.js',
  'https://cdn.jsdelivr.net/npm/three@0.186/build/three.module.js/+esm':'/deps/three/build/three.module.js',
  'https://cdn.jsdelivr.net/npm/three@0.186/examples/':'/deps/three/examples/',
  'https://cdn.jsdelivr.net/npm/dompurify@3.1.7/+esm':'/deps/dompurify/dist/purify.es.mjs',
  'https://cdn.jsdelivr.net/npm/marked@14.1.3/+esm':'/deps/marked/lib/marked.esm.js',
}
http.createServer(async(req,res)=>{
  try{
    const u=new URL(req.url,'http://127.0.0.1'),p=decodeURIComponent(u.pathname)
    if(p.split('/').includes('..'))return res.writeHead(400).end()
    if(p==='/'||p==='/index.html'){
      let html=await fs.readFile(path.join(upstream,'index.html'),'utf8')
      for(const [a,b] of Object.entries(routes))html=html.replaceAll(a,b)
      html=html.replace(/<script[^>]+(?:es-module-shims|microsoft-cognitiveservices-speech-sdk)[^>]+><\/script>/g,'')
      return res.writeHead(200,{'content-type':mime['.html']}).end(html)
    }
    if(p==='/siteconfig.js'){
      const orig=await fs.readFile(path.join(upstream,'siteconfig.js'),'utf8')
      return res.writeHead(200,{'content-type':mime['.js']}).end(orig+`
const cast=new URLSearchParams(location.search).get('cast')==='marko'?'marko':'mira';
site.avatars={Fixture:{url:'/avatars/'+cast+'.glb',body:cast==='marko'?'M':'F',avatarMood:'neutral',lipsyncLang:'en'}};
`)
    }
    if(p==='/app/jwt/get')return res.writeHead(200,{'content-type':mime['.json']}).end('{}')
    if(p.startsWith('/views/'))return res.writeHead(204).end()
    const file=p.startsWith('/deps/')?path.join(deps,p.slice(6)):
               p.startsWith('/fixture/')?path.join(fixture,p.slice(9)):
               p.startsWith('/avatars/')?path.join('public',p):path.join(upstream,p)
    const b=await fs.readFile(file)
    res.writeHead(200,{'content-type':mime[path.extname(p)]??'application/octet-stream'}).end(b)
  }catch{res.writeHead(404).end()}
}).listen(port,'127.0.0.1')
