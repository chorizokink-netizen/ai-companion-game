export function eveningInviteDay(now,last){
 if(now.getHours()<20||now.getHours()>=23)return null;
 const day=[now.getFullYear(),now.getMonth()+1,now.getDate()].join('-');
 return last===day?null:day;
}

export async function invitePermission(host=window){
 try{
   if(!host.Notification?.requestPermission)return 'unsupported';
   return host.Notification.permission==='granted'?'granted':await host.Notification.requestPermission();
 }catch{return 'unsupported'}
}

export function showEveningCall(name,host=window){
 if(host.Notification?.permission!=='granted')return;
 void host.navigator.serviceWorker?.getRegistration().then(registration=>registration?.showNotification(`${name} дзвонить…`,{
   body:'Відкрий гру, щоб прийняти відеодзвінок.',
   tag:'tykho-evening-call',icon:'./icon-192.png',data:{kind:'tykho-evening-call'}
 })).catch(()=>{});
}
