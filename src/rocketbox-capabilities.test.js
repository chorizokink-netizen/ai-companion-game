import test from 'node:test';
import assert from 'node:assert/strict';
import {rocketboxBasisRenderer} from './rocketbox-capabilities.js';
const astc='WEBGL_compressed_texture_astc';
const s3tc='WEBGL_compressed_texture_s3tc';
function renderer(items){
 const caps=new Map(items);
 return {extensions:{has:caps.has.bind(caps),get:caps.get.bind(caps)}};
}

test('hides incomplete ASTC only from the Basis probe',()=>{
 const fallback={};
 const original=renderer([[astc,{}],[s3tc,fallback]]);
 const probe=rocketboxBasisRenderer(original);
 assert.equal(probe.extensions.has(astc),false);
 assert.equal(probe.extensions.get(astc),null);
 assert.equal(probe.extensions.has(s3tc),true);
 assert.equal(probe.extensions.get(s3tc),fallback);
 assert.equal(original.extensions.has(astc),true);
});
test('leaves healthy ASTC intact with its native receiver',()=>{
 const extension={getSupportedProfiles(){assert.equal(this,extension);return ['ldr','hdr'];}};
 const original=renderer([[astc,extension]]);
 assert.equal(rocketboxBasisRenderer(original),original);
 assert.deepEqual(original.extensions.get(astc).getSupportedProfiles(),['ldr','hdr']);
});
test('does not alter unsupported or WebGPU renderers',()=>{
 const plain=renderer([]);
 const webgpu={isWebGPURenderer:true};
 assert.equal(rocketboxBasisRenderer(plain),plain);
 assert.equal(rocketboxBasisRenderer(webgpu),webgpu);
});
