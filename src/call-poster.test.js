import {test} from 'node:test';
import assert from 'node:assert/strict';
import {callPosterFiles,callPosterPath} from './call-poster.js';

test('the evening poster matrix has nine canonical looks per cast',()=>{
 assert.equal(callPosterFiles.length,18);
 assert.equal(new Set(callPosterFiles).size,18);
 assert.equal(callPosterFiles.filter(path=>path.startsWith('posters/mira-')).length,9);
 assert.equal(callPosterFiles.filter(path=>path.startsWith('posters/marko-')).length,9);
 assert.equal(callPosterPath('female','plaid','low-ponytail',19),'posters/mira-plaid-low-ponytail.webp');
 assert.equal(callPosterPath('male','hoodie','brushed-back',0),'posters/marko-hoodie-brushed-back.webp');
});

test('unsupported saved choices resolve to the baked outfit and hair',()=>{
 assert.equal(callPosterPath('female','hoodie','side-sweep',19),'posters/mira-tee-default.webp');
 assert.equal(callPosterPath('male','../../remote','__proto__',19),'posters/marko-tee-default.webp');
});

test('a wardrobe poster is never applied to a different room lighting preset',()=>{
 assert.equal(callPosterPath('female','sweater','shoulder-waves',7),null);
 assert.equal(callPosterPath('male','turtleneck','side-sweep',17),null);
 assert.equal(callPosterPath('male','turtleneck','side-sweep',18),'posters/marko-turtleneck-side-sweep.webp');
});
