import React,{useEffect,useRef} from 'react';
import {Images,X} from 'lucide-react';
import {photoName} from './call-photos.js';
import './call-photos.css';
const copy={
 uk:['Фото дзвінка','Закрити фото','Свайпни вниз, щоб закрити','Відкрити фото','Джерело','Фото з’явиться тут, коли співрозмовник щось надішле.'],
 en:['Call photos','Close photos','Swipe down to close','Open photo','Source','Photos from this call will appear here.'],
 pl:['Zdjęcia z rozmowy','Zamknij zdjęcia','Przesuń w dół, aby zamknąć','Otwórz zdjęcie','Źródło','Tutaj pojawią się zdjęcia z rozmowy.'],
};
export function photoArchiveLabel(lang){return (copy[lang]??copy.uk)[0]}
function Credit({photo,lang,links=false}){
 if(!photo.license)return null;
 const [, , , ,source]=(copy[lang]??copy.uk);
 const edited={uk:'кадровано й тоновано',en:'cropped and color graded',pl:'kadrowane i tonowane'}[lang]??'кадровано й тоновано';
 return <figcaption className="call-photo-credit">
   {photo.author} · {links?<><a href={photo.licenseUrl} target="_blank" rel="noopener noreferrer">{photo.license}</a> · <a href={photo.source} target="_blank" rel="noopener noreferrer">{source}</a>{photo.edited?' · '+edited:''}</>:photo.license}
  </figcaption>;
}
export function PhotoArchiveButton({count,lang,onClick}){
 const label=photoArchiveLabel(lang);
 return <button type="button" className="call-photo-archive-trigger" aria-label={label} onClick={onClick}><Images size={17} aria-hidden="true"/><span>{label}{count>0?' · '+count:''}</span></button>;
}
export function CallPhotos({photos,peek,viewer,lang,onView,onClose,onError}){
 const dialog=useRef(null),start=useRef(null),close=useRef(null);
 const [history,closeLabel,hint,open,,empty]=copy[lang]??copy.uk;
 const current=photos.find(x=>x.id===viewer);
 useEffect(()=>{
   const el=dialog.current;if(!el)return;
   if(viewer!=null){if(!el.open)el.showModal();close.current?.focus({preventScroll:true});}
   else if(el.open)el.close();
 },[viewer]);
 const swipeEnd=e=>{
   if(!start.current||start.current.id!==e.pointerId)return;
   const {x,y}=start.current;start.current=null;
   if(e.clientY-y>=65&&Math.abs(e.clientX-x)<(e.clientY-y)*.9)onClose();
 };
 return <>
  {peek&&<figure className="call-photo-peek" data-call-photo-peek={peek.key}>
   <button type="button" aria-label={open+': '+photoName(peek.key,lang)} onClick={()=>onView(peek.id)}>
     <img src={peek.src} alt={photoName(peek.key,lang)} referrerPolicy="no-referrer" onError={()=>onError(peek.id)}/>
   </button>
   <Credit photo={peek} lang={lang}/>
  </figure>}
  <dialog ref={dialog} className={'call-photo-dialog'+(current?' call-photo-full':'')} aria-labelledby="call-photo-title"
    onCancel={e=>{e.preventDefault();onClose()}} onClose={onClose}>
    <header>
      <h2 id="call-photo-title">{current?photoName(current.key,lang):history}</h2>
      {current&&<button type="button" aria-label={history} onClick={()=>onView('history')}><Images size={18} aria-hidden="true"/></button>}
      <button ref={close} type="button" aria-label={closeLabel} onClick={onClose}><X size={23} aria-hidden="true"/></button>
    </header>
    {current?<figure className="call-photo-full-content" data-photo-full={current.key}
      onPointerDown={e=>{if(e.target.closest('a'))return;start.current={x:e.clientX,y:e.clientY,id:e.pointerId};e.currentTarget.setPointerCapture?.(e.pointerId)}}
      onPointerCancel={()=>{start.current=null}} onPointerUp={swipeEnd}>
      <img src={current.src} alt={photoName(current.key,lang)} referrerPolicy="no-referrer" draggable={false} onError={()=>onError(current.id)}/>
      <Credit photo={current} lang={lang} links/>
      <p className="call-photo-swipe">{hint}</p>
    </figure>:<section className="call-photo-history" aria-label={history}>
      {photos.length===0&&<p>{empty}</p>}
      {photos.map(photo=><figure key={photo.id}>
        <button type="button" onClick={()=>onView(photo.id)} aria-label={open+': '+photoName(photo.key,lang)}>
          <img src={photo.src} alt="" referrerPolicy="no-referrer" onError={()=>onError(photo.id)}/><span>{photoName(photo.key,lang)}</span>
        </button>
        <Credit photo={photo} lang={lang}/>
      </figure>)}
    </section>}
  </dialog>
 </>;
}
