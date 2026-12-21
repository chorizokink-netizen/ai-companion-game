import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import assert from 'node:assert/strict';

const read=path=>readFile(new URL(path,import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const actors=['mira-1','mira-2','mira-3','marko-1','marko-2','marko-3'];
const expectedSource='0b9292705b36d910b5d1d8fba01e7569c8bf8caa';
function pngSize(data){
  assert.equal(data.toString('hex',0,8),'89504e470d0a1a0a');
  return [data.readUInt32BE(16),data.readUInt32BE(20)];
}
test('V5 publishes matched and distinct source-resolution A/B crops for all six portraits',async()=>{
  const rows=JSON.parse(await read('./pairs.json'));
  const release=JSON.parse(await read('./released-clips.json'));
  assert.deepEqual([...new Set(rows.map(r=>r.portrait))].sort(),[...actors].sort());
  const ids=new Set();
  for(const p of actors){
    const pairs=rows.filter(r=>r.portrait===p);
    assert(new Set(pairs.map(r=>r.phone)).size>=3,p+' phone variety');
    const sheet=await read('./sheets/'+p+'-mouth.webp');
    assert.equal(sheet.toString('ascii',8,12),'WEBP');
    assert.notEqual(sha(sheet),sha(await read('../lipsync-v4/sheets/540/'+p+'-mouth.webp')));
    let seen=0;
    for(const r of pairs){
      const id=[p,r.clip,r.frame].join('/');
      assert(!ids.has(id),id);ids.add(id);
      assert.equal(r.source_ref,expectedSource);
      assert.match(r.source_sha256,/^[a-f0-9]{64}$/);
      assert.match(r.source_path,new RegExp('^assets-src/neural-video/verified-v3-speech/'+p+'/say-[a-z0-9-]+\\.mp4$'));
      assert.deepEqual(r.source_size,[720,1280]);
      const [x,y,w,h]=r.crop_xywh;
      assert(x>=0&&y>=0&&w>0&&h>0&&x+w<=720&&y+h<=1280,id);
      assert(r.phone_interval_ms[0]<=r.pts_ms&&r.pts_ms<r.phone_interval_ms[1],id);
      assert(r.changed_pixels>0&&r.max_channel_delta<=40,id);
      const item=release[p+'/'+r.clip];
      if(r.after_kind==='decoded_release_source')assert.equal(r.after_video_sha256,item?.sha256,id);
      else {
        assert.equal(r.after_kind,'decoded_review_only',id);
        assert.equal(item,undefined,id);
      }
      assert.equal(r.altered_luma_outside_mask_before_encode,0,id);
      assert.equal(r.altered_chroma_before_encode,0,id);
      assert(r.before.startsWith('crops/'+p+'/')&&r.after.startsWith('crops/'+p+'/'));
      const [a,b]=await Promise.all([read('./'+r.before),read('./'+r.after)]);
      assert.equal(sha(a),r.before_sha256);assert.equal(sha(b),r.after_sha256);
      assert.deepEqual(pngSize(a),[w,h]);assert.deepEqual(pngSize(b),[w,h]);
      assert.notEqual(r.before_sha256,r.after_sha256,id);
      seen+=1;
    }
    assert(seen>=3);
  }
});
