// Fixed lossless review crop shared by all Blender renders. No local tone/filter.
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import sharp from 'sharp'

const root=process.argv.at(2)
if(!root)throw Error('Usage: crop-head-control-v19.mjs RENDER-DIRECTORY')
const meta=join(root,process.env.HEAD_CONTROL_WHITE==='1'?'mpfb2-control-v20.json':'mpfb2-control-v19.json')
const proof=JSON.parse(await readFile(meta,'utf8'))
const crop={left:12,top:273,width:366,height:313}
for(const stem of Object.keys(proof.samples)){
  const input=join(root,stem+'.png')
  const {width,height}=await sharp(input).metadata()
  if(width!==390||height!==844)throw Error('Unexpected image dimensions: '+stem)
  await sharp(input).extract(crop).png().toFile(join(root,stem+'-panel.png'))
}
proof.panelCrop=crop
await writeFile(meta,JSON.stringify(proof,null,2)+'\n')
