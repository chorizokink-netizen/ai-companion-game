import {test} from 'node:test';
import assert from 'node:assert/strict';
import {callPosterFiles,callPosterPath} from './call-poster.js';

test('all 72 current room, time, wardrobe and hairstyle combinations are unique',()=>{
 assert.equal(callPosterFiles.length,72);
 assert.equal(new Set(callPosterFiles).size,72);
 for(const cast of ['mira','marko'])
   assert.equal(callPosterFiles.filter(path=>path.startsWith('posters/current/'+cast+'-')).length,36);
});
test('unsafe or invalid saved choices resolve to the current default look',()=>{
 assert.equal(callPosterPath('female','hoodie','side-sweep',19),'posters/current/mira-evening-tee-default.webp');
 assert.equal(callPosterPath('male','../../remote','__proto__',19),'posters/current/marko-evening-tee-default.webp');
});
test('all wardrobe choices retain exact room and local time',()=>{
 assert.equal(callPosterPath('female','plaid','low-ponytail',7,'kitchen'),'posters/current/mira-kitchen-day-plaid-low-ponytail.webp');
 assert.equal(callPosterPath('female','sweater','shoulder-waves',18,'kitchen'),'posters/current/mira-kitchen-evening-sweater-shoulder-waves.webp');
 assert.equal(callPosterPath('male','turtleneck','side-sweep',17,'loggia'),'posters/current/marko-loggia-day-turtleneck-side-sweep.webp');
 assert.equal(callPosterPath('male','hoodie','brushed-back',0,'loggia'),'posters/current/marko-loggia-evening-hoodie-brushed-back.webp');
 assert.equal(callPosterPath('male','tee',null,19,'kitchen'),'posters/current/marko-evening-tee-default.webp');
});
