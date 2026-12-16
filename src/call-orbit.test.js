import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCallOrbit} from './call-orbit.js';
const settle=o=>{for(let i=0;i<80;i++)o.tick(16);return {...o.tick(16)}};

test('only a short single-pointer tap opens controls; nearby double tap resets orbit',()=>{
 const o=createCallOrbit();
 o.down(1,180,200,0);o.move(1,520,430,200);
 assert.equal(o.end(1,520,430,208),undefined);
 assert.ok(o.engaged);
 assert.deepEqual(settle(o),{yaw:-60,pitch:20,zoom:1});
 o.down(1,160,210,400);assert.equal(o.end(1,161,211,455),'tap');
 o.down(1,167,210,525);assert.equal(o.end(1,167,211,570),'reset');
 assert.deepEqual(settle(o),{yaw:0,pitch:0,zoom:1});
 o.down(3,10,10,600);assert.equal(o.end(3,10,10,1000),undefined);
});

test('pinch clamps zoom and never becomes a tap after one finger releases',()=>{
 const o=createCallOrbit();
 o.down(1,100,250,0);o.down(2,200,250,1);o.move(2,380,250,20);
 assert.equal(o.end(2,380,250,21),undefined);
 assert.equal(o.end(1,100,250,22),undefined);
 assert.equal(settle(o).zoom,.78);
 o.down(1,100,250,40);o.down(2,250,250,41);o.move(2,145,250,55);
 assert.equal(settle(o).zoom,1.2);
});

test('release momentum is eased and cancellation does not trigger a tap',()=>{
 const o=createCallOrbit();o.down(1,150,150,0);o.move(1,170,155,25);
 const live=o.tick(16).yaw;
 assert.equal(o.end(1,170,155,28),undefined);
 assert.ok(live<0&&live> -5.8);
 assert.ok(settle(o).yaw < -5.8);
 o.down(1,5,5,90);assert.equal(o.end(1,5,5,91,true),undefined);
});
