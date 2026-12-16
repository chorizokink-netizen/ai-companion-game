import test from 'node:test';
import assert from 'node:assert/strict';
import {belowTee} from './call-top-visibility.js';
import {callTops,validTop} from './call-top-options.js';

test('Mira top visibility keeps the trousers and joins UV-seam duplicates',()=>{
 // Two upper triangles meet at a seam whose index rows are duplicated.
 const rows=[[0,.2,0],[1,.2,0],[0,.8,0],[0,.8,0],[1,.2,0],[1,1,0],
   [0,.28,.05],[1,.28,.05],[0,-1,.05]];
 const p={count:rows.length,getX:i=>rows[i][0],getY:i=>rows[i][1],getZ:i=>rows[i][2]};
 assert.deepEqual([...belowTee(p,new Uint16Array([0,1,2,3,4,5,6,7,8]))],[6,7,8]);
 assert.throws(()=>belowTee(p,new Uint16Array([0,1,2,3,4,5])));
});
test('garment options never load a different cast’s skin or the default tee',()=>{
 assert.equal(validTop('female','hoodie'),'tee');
 assert.equal(validTop('male','plaid'),'tee');
 assert.equal(validTop('male','constructor'),'tee');
 assert.equal(callTops.male.tee,null);
 assert.equal(callTops.female.tee,null);
});
