import {ACTIVE_HEROINE} from '../../shared/heroine-config.mjs';
const activeId=ACTIVE_HEROINE.id;
import test from 'node:test';
import assert from 'node:assert/strict';
import {MARKO_ENABLED} from '../../shared/companions.mjs';
import {embeddedGame} from './game-embed.js';
import {disabledCompanionMedia} from './companion-media.mjs';

test('legacy Marko embed is mapped before a call or poster request',()=>{
 const location=new URL('https://game.test/video-mode/?game=1&face=marko-3');
 const parent={location:new URL('https://game.test/'),postMessage(){}};
 const host={location,parent,localStorage:{getItem:key=>key==='tykho:age'?'true':null}};
 const game=embeddedGame(host);
 assert.equal(game.authorized,true);
 assert.equal(game.face,MARKO_ENABLED?'marko-3':activeId);
 assert.equal(game.fallback3D,false);
 location.searchParams.set('face',activeId);
 assert.equal(embeddedGame(host).face,activeId);
 for(const id of ['mira-1','mira-3']){location.searchParams.set('face',id);assert.equal(embeddedGame(host).face,activeId);}
 location.searchParams.set('face','unknown');
 assert.equal(embeddedGame(host).face,null);
});

test('direct, encoded, and cached companion asset URLs use the same release policy',()=>{
 for(const mask of ['marko-3','%6D%61rko-3','male']){
   assert.equal(disabledCompanionMedia('https://game.test/video-mode/'+mask+'/manifest.json'),!MARKO_ENABLED);
 }
 assert.equal(disabledCompanionMedia('https://game.test/video-mode/mira-3/manifest.json'),true);
});
