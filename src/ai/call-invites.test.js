import test from 'node:test';
import assert from 'node:assert/strict';
import {eveningInviteDay,invitePermission,showEveningCall} from './call-invites.js';

test('evening invitation is eligible only 20:00–22:59 local time and once each calendar day',()=>{
 const time=hours=>new Date(2026,1,7,hours,0,0);
 assert.equal(eveningInviteDay(time(19),null),null);
 assert.equal(eveningInviteDay(time(20),null),'2026-2-7');
 assert.equal(eveningInviteDay(time(22),'2026-2-7'),null);
 assert.equal(eveningInviteDay(time(23),null),null);
});
test('notification requires permission and uses the local service worker',async()=>{
 let called=0;
 const host={Notification:{permission:'denied',requestPermission:async()=> 'denied'},
   navigator:{serviceWorker:{getRegistration:async()=>({showNotification(title,{data}){called++;assert.equal(title,'Міра дзвонить…');assert.equal(data.kind,'tykho-evening-call')}})}}};
 assert.equal(await invitePermission(host),'denied');
 showEveningCall('Міра',host);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(called,0);
 host.Notification.permission='granted';
 showEveningCall('Міра',host);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(called,1);
});
