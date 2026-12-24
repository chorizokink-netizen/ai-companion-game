import {ACTIVE_HEROINE} from '../../shared/heroine-config.mjs';
const activeId=ACTIVE_HEROINE.id;
import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedV3Meta,readVerifiedV3Speech,verifiedV3Clip} from './verified-v3-speech.js';

const h='a'.repeat(64), a='b'.repeat(64), id=activeId;
const base='https://app.test/game/video-mode/';
const release={path:'media-r6-v3-0123456789abcdef/',portraits:{[id]:{bytes:500,sha256:h}}};
const manifest=()=>({schema:1,portrait:id,rows:Array.from({length:53},(_,i)=>['line-'+i,'line-'+i+'.mp4',2800,h,3500,a])});

test('V3 metadata is same-origin, portrait-specific and immutable-root addressed',()=>{
  const meta=verifiedV3Meta(release,id,base);
  assert.deepEqual(meta,{url:base+release.path+id+'/speech.json',bytes:500,hash:h,type:'application/json'});
  assert.equal(verifiedV3Meta(release,'marko-1',base),null);
  for(const path of ['https://other.test/','/media-r6-v3-0123456789abcdef/','../media-r6-v3-0123456789abcdef/'])
    assert.equal(verifiedV3Meta({...release,path},id,base),null);
});

test('V3 overlay keeps dialogue intent and pairs V3 video with its own audited AAC',()=>{
  const meta=verifiedV3Meta(release,id,base);
  const clips=readVerifiedV3Speech(manifest(),id,meta.url);
  const r5={id:'line-0',file:'line-0.mp4',url:base+'media-r5/line-0.mp4',tier:'background',text:'Привіт!',durationMs:1200};
  const v3=verifiedV3Clip(clips,r5);
  assert.equal(v3.revision,'v3');
  assert.equal(v3.url,base+release.path+id+'/line-0.mp4');
  assert.deepEqual(v3.audio,{url:v3.url.replace('.mp4','.m4a'),type:'audio/mp4',bytes:3500,hash:a});
  assert.equal(v3.durationMs,1200);
  assert.equal(v3.tier,'background');
  assert.equal(v3.text,r5.text);
  assert.equal(verifiedV3Clip(clips,{...r5,file:'legacy.mp4'}),null);
  assert.equal(verifiedV3Clip(null,r5),null);
});

test('V3 rejects a partial/mismatched pack or unbound media',()=>{
  for(const corrupt of [
    p=>{p.portrait='marko-2';},
    p=>p.rows.pop(),
    p=>p.rows[0][1]='../any.mp4',
    p=>p.rows[0][5]='unknown',
    p=>p.rows[0][2]=0,
    p=>p.rows[1][0]=p.rows[0][0],
    p=>p.rows[1][1]=p.rows[0][1],
  ]){
    const p=manifest();corrupt(p);
    assert.throws(()=>readVerifiedV3Speech(p,id,base),/Bad V3 speech/);
  }
});
