import {anyPreviewSignal} from './abort-compat.mjs';
import {
  callPhotoIntent, fetchCommonsPhoto, fetchLifePhoto, loadPhoto, photoEligible,
  photoLine, photoName, PHOTO_PEEK_MS, wantsPhotoHistory,
} from '../../src/call-photos.js';
import {continuitySelfieRequest} from '../../src/call-selfie-continuity.js';

const label={archive:'Фото дзвінка',close:'Закрити фото',open:'Відкрити фото',swipe:'Свайпни вниз, щоб закрити',empty:'Фото з’явиться тут, коли співрозмовник щось надішле.'};
const title=photo=>photoName(photo.key,'uk')??'Фото';
const looks=[
  {zoom:1.13,pan:.34,lift:.39,roll:-.031},
  {zoom:1.23,pan:.63,lift:.45,roll:.027},
  {zoom:1.16,pan:.64,lift:.32,roll:-.022},
  {zoom:1.20,pan:.37,lift:.43,roll:.035},
];
const make=(tag,cls,text)=>{
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(text)el.textContent=text;
  return el;
};
const button=(text,action,aria=text)=>{
  const el=make('button','',text);el.type='button';
  el.setAttribute('aria-label',aria);el.onclick=action;return el;
};
const now=()=>performance.now();
const canCapture=video=>Boolean(video&&video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0);
const cancelled=signal=>signal?.aborted;
const revoke=src=>{if(src?.startsWith('blob:'))URL.revokeObjectURL(src);};

function cachedSelfieImage(bytes){
  // Some WebKit builds reject blob: loads while offline even when the exact
  // JPEG bytes are already cached. This path is only for our verified static
  // selfies, whose input is capped at 60,000 bytes by gameSelfie.
  let raw='';
  for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return 'data:image/jpeg;base64,'+btoa(raw);
}

function nextFrame(video,signal){
  if(!video.requestVideoFrameCallback||video.paused||cancelled(signal))return Promise.resolve();
  return new Promise(resolve=>{
    let id,timer;
    const finish=()=>{
      clearTimeout(timer);
      if(id!==undefined)video.cancelVideoFrameCallback?.(id);
      signal?.removeEventListener('abort',finish);
      resolve();
    };
    timer=setTimeout(finish,420);
    signal?.addEventListener('abort',finish,{once:true});
    try{id=video.requestVideoFrameCallback(finish)}catch{finish();}
  });
}

/** Capture the decoded companion, not the device camera or the page overlays. */
export async function captureNeuralSelfie(getVideo,index=0,signal){
  const limit=now()+1600;
  let video=getVideo();
  while(!canCapture(video)&&!cancelled(signal)&&now()<limit){
    await new Promise(resolve=>setTimeout(resolve,35));video=getVideo();
  }
  if(!canCapture(video)||cancelled(signal))return null;
  await nextFrame(video,signal);
  const current=getVideo();
  if(canCapture(current))video=current;
  if(!canCapture(video)||cancelled(signal))return null;
  const look=looks[Math.abs(index)%looks.length];
  const canvas=document.createElement('canvas');
  canvas.width=630;canvas.height=840;
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)return null;
  const {videoWidth:w,videoHeight:h}=video, ratio=canvas.width/canvas.height;
  const sw=Math.min(w,h*ratio)/look.zoom, sh=sw/ratio;
  const sx=(w-sw)*look.pan,sy=(h-sh)*look.lift;
  try{
    // A close portrait with alternating framing; extra margin keeps corners filled.
    const mw=canvas.width*1.065,mh=canvas.height*1.065;
    ctx.translate(canvas.width/2,canvas.height/2);
    ctx.rotate(look.roll);
    ctx.drawImage(video,sx,sy,sw,sh,-mw/2,-mh/2,mw,mh);
    return await new Promise(resolve=>canvas.toBlob(blob=>resolve(cancelled(signal)?null:blob),'image/jpeg',.9));
  }catch{return null;}
}

export function createPreviewPhotos({call,menu,hideMenu=()=>{},getSession,getVideo,getSelfie,lowMemory=false}){
  let items=[],peek=null,viewer=null,timer,serial=0,selfieSerial=0,pending=null,last=-Infinity,swipe,previousFocus;
  const panel=make('figure','call-photo-peek preview-photo-peek');
  panel.hidden=true;
  const dialog=make('dialog','call-photo-dialog preview-photo-dialog');
  dialog.setAttribute('aria-labelledby','preview-photo-title');
  call.append(panel,dialog);

  const activeArchive=button(label.archive,()=>open('history'));
  activeArchive.className='preview-photo-archive';
  activeArchive.hidden=true;
  menu?.append(activeArchive);
  const endedArchive=button(label.archive,()=>open('history'));
  endedArchive.className='preview-photo-archive';
  endedArchive.hidden=true;
  call.querySelector('#ended')?.append(endedArchive);

  function archiveLabel(){
    for(const trigger of [activeArchive,endedArchive]){
      trigger.hidden=!items.length;
      trigger.textContent=label.archive+(items.length?' · '+items.length:'');
    }
  }
  function credit(photo,linked=false){
    if(!photo.license)return null;
    const details=make('figcaption','call-photo-credit');
    details.append(document.createTextNode(photo.author+' · '));
    if(!linked){details.append(document.createTextNode(photo.license));return details;}
    for(const [text,href] of [[photo.license,photo.licenseUrl],['Джерело',photo.source]]){
      if(details.childNodes.length>1)details.append(document.createTextNode(' · '));
      const link=make('a','',text);link.href=href;link.target='_blank';link.rel='noopener noreferrer';
      details.append(link);
    }
    if(photo.edited)details.append(document.createTextNode(' · кадровано й тоновано'));
    return details;
  }
  function appendCredit(where,photo,linked=false){const el=credit(photo,linked);if(el)where.append(el);}
  function image(photo,withAlt=true,loaded=null){
    const pic=loaded??make('img');pic.alt=withAlt?title(photo):'';pic.draggable=false;
    pic.referrerPolicy='no-referrer';pic.onerror=()=>remove(photo.id);
    if(!loaded)pic.src=photo.src;
    return pic;
  }
  function remove(id){
    const photo=items.find(item=>item.id===id);
    if(!photo)return;
    items=items.filter(item=>item.id!==id);
    revoke(photo.src);
    if(peek?.id===id)hidePeek();
    if(viewer===id)close();
    else if(viewer==='history')renderViewer();
    archiveLabel();
  }
  const releaseImages=node=>{if(lowMemory)for(const img of node.querySelectorAll('img')){img.onerror=null;img.removeAttribute('src');}};
  function hidePeek(){
    releaseImages(panel);clearTimeout(timer);peek=null;panel.hidden=true;panel.replaceChildren();
    delete panel.dataset.callPhotoPeek;
  }
  function showPeek(photo,loaded){
    hidePeek();peek=photo;
    const tile=button('',()=>open(photo.id),label.open+': '+title(photo));
    tile.append(image(photo,true,loaded));panel.replaceChildren(tile);appendCredit(panel,photo);
    panel.dataset.callPhotoPeek=photo.key;
    panel.hidden=false;timer=setTimeout(hidePeek,PHOTO_PEEK_MS);
  }
  function open(id){
    if(!dialog.open)previousFocus=document.activeElement;
    hidePeek();hideMenu();viewer=id;
    const closer=renderViewer();
    if(!dialog.open)dialog.showModal();
    closer.focus({preventScroll:true});
  }
  function closed(){
    if(lowMemory){releaseImages(dialog);dialog.replaceChildren();}
    viewer=null;swipe=null;
    if(previousFocus?.isConnected&&!previousFocus.closest('[hidden]'))previousFocus.focus?.({preventScroll:true});
    else if(call.dataset.screen==='active')call.querySelector('#surface')?.focus({preventScroll:true});
    previousFocus=null;
  }
  function close(){
    if(dialog.open)dialog.close();
    closed();
  }
  function renderViewer(){
    const photo=items.find(item=>item.id===viewer);
    dialog.classList.toggle('call-photo-full',!!photo);
    const header=make('header');
    const heading=make('h2','',photo?title(photo):label.archive);
    heading.id='preview-photo-title';header.append(heading);
    if(photo)header.append(button('▦',()=>open('history'),label.archive));
    const closer=button('×',close,label.close);
    header.append(closer);releaseImages(dialog);dialog.replaceChildren(header);
    if(photo){
      const full=make('figure','call-photo-full-content');
      full.dataset.photoFull=photo.key;
      full.append(image(photo));appendCredit(full,photo,true);
      full.append(make('p','call-photo-swipe',label.swipe));
      full.onpointerdown=event=>{
        if(!event.isPrimary||event.target.closest('a,button'))return;
        swipe={id:event.pointerId,x:event.clientX,y:event.clientY};
        try{full.setPointerCapture?.(event.pointerId)}catch{}
      };
      full.onpointercancel=()=>{swipe=null;};
      full.onpointerup=event=>{
        if(swipe?.id!==event.pointerId)return;
        const {x,y}=swipe;swipe=null;
        if(event.clientY-y>=65&&Math.abs(event.clientX-x)<(event.clientY-y)*.9)close();
      };
      dialog.append(full);
    }else{
      const history=make('section','call-photo-history');
      history.setAttribute('aria-label',label.archive);
      if(!items.length)history.append(make('p','',label.empty));
      for(const saved of items){
        const figure=make('figure'),tile=button('',()=>open(saved.id),label.open+': '+title(saved));
        if(!lowMemory)tile.append(image(saved,false));
        tile.append(make('span','',title(saved)));
        figure.append(tile);appendCredit(figure,saved);history.append(figure);
      }
      dialog.append(history);
    }
    return closer;
  }
  dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  dialog.addEventListener('close',()=>{if(!dialog.open&&viewer!==null)closed();});
  dialog.addEventListener('click',event=>{if(event.target===dialog&&viewer==='history')close();});

  async function request(s,text,{onShown}={}){
    if(getSession()!==s)return null;
    if(wantsPhotoHistory(text)){open('history');return null;}
    const intent=callPhotoIntent(text);
    if(!intent)return null;
    const gender=s.id.startsWith('marko')?'male':'female';
    const line=key=>photoLine(key,'uk',gender);
    if(!photoEligible(intent,last,!!pending,now()))return intent.ask?line(intent.key==='unsupported'?'unsupported':'cool'):null;
    const task={};pending=task;
    const signal=s.abort?.signal;
    const valid=()=>getSession()===s&&pending===task&&!cancelled(signal);
    let src;
    try{
      const result=intent.life?await fetchLifePhoto(intent.key,signal)
        :intent.remote?await fetchCommonsPhoto(intent.key,signal)
        :getSelfie?await getSelfie(s,signal,continuitySelfieRequest(text)):{blob:await captureNeuralSelfie(getVideo,selfieSerial++,signal)};
      if(!valid())return null;
      if(!result?.blob&&!result?.bytes)return intent.ask?line('fail'):null;
      src=result.bytes?cachedSelfieImage(result.bytes):URL.createObjectURL(result.blob);
      if(lowMemory)hidePeek();
      const timeout=AbortSignal.timeout(2500);
      const loaded=await loadPhoto(src,signal?anyPreviewSignal([signal,timeout]):timeout);
      if(!valid())return null;
      const shot={id:++serial,key:intent.key,...result.credit,src};
      src=null;last=now();items.push(shot);
      hideMenu();archiveLabel();showPeek(shot,loaded);result.onShown?.();onShown?.();
      return line(intent.key);
    }catch{return valid()&&intent.ask?line('fail'):null;}
    finally{
      revoke(src);
      if(pending===task)pending=null;
    }
  }
  function dismiss(){hidePeek();close();}
  function reset(){
    pending=null;last=-Infinity;serial=0;
    dismiss();for(const photo of items)revoke(photo.src);
    items=[];archiveLabel();
  }
  function bindLongPress(surface,onQuick){
    let press=null,suppress=0;
    surface.addEventListener('contextmenu',event=>event.preventDefault());
    surface.addEventListener('pointerdown',event=>{
      if(!event.isPrimary||event.button!==0||call.dataset.screen!=='active')return;
      press={id:event.pointerId,x:event.clientX,y:event.clientY,at:now()};
    });
    surface.addEventListener('pointermove',event=>{
      if(press?.id===event.pointerId&&Math.hypot(event.clientX-press.x,event.clientY-press.y)>12)press=null;
    });
    surface.addEventListener('pointercancel',()=>{press=null;});
    surface.addEventListener('pointerup',event=>{
      if(press?.id!==event.pointerId)return;
      const held=now()-press.at;press=null;
      if(held>=580&&held<4500){suppress=now()+500;onQuick('Скинь фото');}
    });
    surface.addEventListener('click',event=>{
      if(event.detail!==0&&now()<suppress){event.preventDefault();event.stopImmediatePropagation();}
    },true);
  }
  return {handles:text=>wantsPhotoHistory(text)||!!callPhotoIntent(text),request,reset,dismiss,isOpen:()=>dialog.open,bindLongPress};
}
