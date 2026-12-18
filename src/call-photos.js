import {lifePhotoAssets} from './call-photo-life.js';
export const PHOTO_COOLDOWN=150_000;
export const PHOTO_PEEK_MS=4500;
const commons=Object.freeze({
 cloud:'File:Stratocumulus Cloud.jpg',
 moon:'File:Full Moon Luc Viatour.jpg',
 forest:'File:Waterfall in autumn (Unsplash).jpg',
});
const photoAsk=/(?<!\p{L})(?:покажи(?: мені)?|скинь|надішли|пришли|(?:можеш|можна) (?:скинути|надіслати|показати|зробити)|зроби (?:фото|знімок)|show me|send (?:me )?(?:a )?(?:photo|picture|selfie)|take (?:a )?selfie|pokaż|wyślij)(?!\p{L})/iu;
export const wantsPhotoHistory=input=>/^(?:покажи|відкрий) (?:мені )?(?:історію фото|фото (?:цього )?дзвінка)[.!? ]*$/iu.test(String(input??'').trim());
const photoNoun=/(?<!\p{L})(?:фото|селфі|знімок|photo|picture|selfie|zdjęcie)(?!\p{L})/iu;
export function callPhotoIntent(input){
 const text=String(input??'').normalize('NFKC').trim().toLowerCase();
 if(!text||text.length>220||/(?:не (?:показуй|скидай|надсилай|треба фото|фото(?!\p{L}))|без фото|не хочу|don.t (?:send|show)|no (?:more )?(?:photos|pictures)|nago|порно|ероти|оголен|роздяг|нюд|nsfw|nude|explicit|труп|кров|жорсток|suicid|селебр|знаменит|зірк\p{L}* (?:кіно|сцени)|celebrity|скрін|screenshot)/iu.test(text))return null;
 const ask=photoAsk.test(text);
 if(ask&&/(?:твоє |твого |твою |your )?(?:селфі|selfie)|покажи (?:себе|своє обличчя)|show me your face/iu.test(text))return {key:'selfie',ask};
 if(ask&&/(?:хмар\p{L}*|clouds?)/iu.test(text))return {key:'cloud',ask,remote:true};
 if(ask&&/(?:місяц\p{L}*|\bmoon\b|księżyc)/iu.test(text))return {key:'moon',ask,remote:true};
 if(ask&&/(?:водоспад\p{L}*|осінн\p{L}* ліс|waterfall|autumn forest|wodospad)/iu.test(text))return {key:'forest',ask,remote:true};
 const topics={
  cup:/(?<!\p{L})(?:чашк\p{L}*|кухол\p{L}*|кухл\p{L}*|горнят\p{L}*|mug|cup|kubek)(?!\p{L})/iu,
  book:/(?<!\p{L})(?:книж\p{L}*|книг\p{L}*|book|książk\p{L}*)(?!\p{L})/iu,
  guitar:/(?<!\p{L})(?:гітар\p{L}*|guitar|gitar\p{L}*)(?!\p{L})/iu,
  window:/(?<!\p{L})(?:вікн\p{L}*|window|okno)(?!\p{L})/iu,
  dinner:/(?<!\p{L})(?:вечер\p{L}*|снідан\p{L}*|обід\p{L}*|dinner|kolacj\p{L}*)(?!\p{L})/iu,
 };
 if(ask)for(const [key,re] of Object.entries(topics))if(re.test(text))return {key,ask,life:true};
 if(/^(?:як\p{L}* (?:в тебе |у тебе )?погод|що за вікном|what.s the weather|jaka pogoda)/iu.test(text))return {key:'window',ask,life:true};
 if(/^(?:що (?:у |в )?тебе на (?:вечерю|обід)|що готуєш|what are you cooking)/iu.test(text))return {key:'dinner',ask,life:true};
 if(/^(?:що (?:ти )?(?:зараз )?читаєш|what are you reading|co czytasz)/iu.test(text))return {key:'book',ask,life:true};
 if(/^(?:що (?:ти )?(?:зараз )?робиш|чим (?:ти )?займаєшся|what are you doing|co robisz|покажи[.!? ]*$)/iu.test(text))return {key:'selfie',ask};
 if(ask&&/^(?:(?:будь ласка[ ,]+)?(?:скинь|надішли|пришли|покажи|зроби|(?:можеш|можна) (?:скинути|надіслати|показати|зробити))(?: мені)? (?:своє |якесь |одне )?(?:фото|селфі|знімок)|(?:send (?:me )?|show me )(?:a )?(?:photo|picture|selfie)|(?:pokaż|wyślij) (?:mi )?zdjęcie)[,.!? ]*(?: будь ласка[.!]?)?$/iu.test(text))return {key:'selfie',ask};
 if(ask&&photoNoun.test(text))return {key:'unsupported',ask};
 return null;
}
export function photoEligible(intent,last,pending,now){
 return !!intent&&intent.key!=='unsupported'&&!pending&&now-last>=PHOTO_COOLDOWN;
}
const names={
 uk:{selfie:'Селфі',cup:'Чашка чаю',book:'Книжка',guitar:'Гітара',window:'Вигляд із вікна',dinner:'Вечеря',cloud:'Хмари',moon:'Місяць',forest:'Лісовий водоспад'},
 en:{selfie:'Selfie',cup:'Cup of tea',book:'Book',guitar:'Guitar',window:'View from the window',dinner:'Dinner',cloud:'Clouds',moon:'The Moon',forest:'Forest waterfall'},
 pl:{selfie:'Selfie',cup:'Filiżanka herbaty',book:'Książka',guitar:'Gitara',window:'Widok z okna',dinner:'Kolacja',cloud:'Chmury',moon:'Księżyc',forest:'Leśny wodospad'},
};
export const photoName=(key,lang)=> (names[lang]??names.uk)[key];
const lines={
 uk:{selfie:['Ось, глянь, це я зараз.','Ось тобі мій свіжий кадр.'],cup:'Ось, глянь. Чай іще теплий.',book:'Ось книжка, яку я залишаю під рукою.',guitar:'Ось моя гітара. Стоїть там, де її легко взяти.',window:'Ось який зараз вигляд із мого вікна.',dinner:'Ось, глянь, що в мене сьогодні на вечерю.',cloud:'Ось фото хмар із Вікісховища. Глянь, які вони шаруваті.',moon:'Ось фото Місяця з Вікісховища. Видно навіть кратери.',forest:'Ось фото лісового водоспаду з Вікісховища.',fetching:'Зараз покажу фото.',cool:'Щойно надсилався кадр. Ще одне фото можна буде трохи згодом.',fail:'Фото зараз не відкрилося. Спробуємо іншим разом?',unsupported:'Такого фото не маю. Можу показати себе, кімнату, хмари чи Місяць.'},
 en:{selfie:['Here, have a look. This is me right now.','Here’s a quick selfie.'],cup:'Here’s my cup. The tea is still warm.',book:'Here’s the book I keep nearby.',guitar:'Here’s my guitar.',window:'Here’s the view from my window.',dinner:'Here’s what I’m having for dinner.',cloud:'Here’s a cloud photo from Wikimedia Commons.',moon:'Here’s a photo of the Moon from Wikimedia Commons.',forest:'Here’s a forest waterfall from Wikimedia Commons.',fetching:'I’ll pull up a photo from Wikimedia Commons.',cool:'I sent a photo just now. Let’s wait a little before the next one.',fail:'That photo didn’t open. We can try another time.',unsupported:'I don’t have that photo. I can show you a selfie, the room, clouds or the Moon.'},
 pl:{selfie:['Zobacz, tak teraz wyglądam.','Mam dla ciebie szybkie selfie.'],cup:'Zobacz, herbata jest jeszcze ciepła.',book:'Oto książka, którą trzymam pod ręką.',guitar:'Oto moja gitara.',window:'Taki mam widok z okna.',dinner:'Zobacz, co mam dziś na kolację.',cloud:'Oto zdjęcie chmur z Wikimedia Commons.',moon:'Oto zdjęcie Księżyca z Wikimedia Commons.',forest:'Oto leśny wodospad z Wikimedia Commons.',fetching:'Zaraz pokażę zdjęcie z Wikimedia Commons.',cool:'Przed chwilą było zdjęcie. Z następnym chwilę poczekajmy.',fail:'Zdjęcie się nie otworzyło. Spróbujemy innym razem?',unsupported:'Nie mam takiego zdjęcia. Mogę pokazać siebie, pokój, chmury albo Księżyc.'},
};
export function photoLine(key,lang,gender){
 const line=(lines[lang]??lines.uk)[key];
 return Array.isArray(line)?line[gender==='male'?1:0]:line;
}
export function commonsPhotoUrl(key){
 if(!Object.hasOwn(commons,key))return null;
 const url=new URL('https://commons.wikimedia.org/w/api.php');
 for(const [k,v] of Object.entries({action:'query',format:'json',formatversion:'2',origin:'*',prop:'imageinfo',
  iiprop:'url|mime|extmetadata',iiextmetadatafilter:'Artist|LicenseShortName|LicenseUrl',iiurlwidth:'640',titles:commons[key]}))url.searchParams.set(k,v);
 return url.href;
}
const https=(raw,host,prefix)=>{
 try{const u=new URL(raw);return u.protocol==='https:'&&u.hostname===host&&!u.port&&!u.username&&!u.password&&u.pathname.startsWith(prefix)?u.href:null}catch{return null}
};
const urlHasFilename=(src,name)=>{try{return decodeURIComponent(new URL(src).pathname).split('/').includes(name)}catch{return false}};
export function verifiedCommonsImage(key,payload,plainText){
 if(!Object.hasOwn(commons,key))return null;
 const page=payload?.query?.pages?.find(p=>p.title===commons[key]&&p.ns===6);
 const info=page?.imageinfo?.[0],x=info?.extmetadata;
 const thumb=https(info?.thumburl,'upload.wikimedia.org','/wikipedia/commons/')??
   https(info?.thumburl,'thumb.wikimedia.org','/wikipedia/commons/thumb/');
 const src=thumb?thumb.split(/[?#]/u,1)[0]:null;
 const fileName=commons[key].slice(5).replaceAll(' ','_');
 if(!src||!['image/jpeg','image/png'].includes(info?.mime)||!Number.isFinite(info?.thumbwidth)||info.thumbwidth>640||info.thumbwidth<240||
   !Number.isFinite(info?.thumbheight)||info.thumbheight>1600||!urlHasFilename(src,fileName))return null;
 const license=String(x?.LicenseShortName?.value??'');
 if(!/^CC (?:BY(?:-SA)? [234]\.0|0(?: 1\.0)?)$/u.test(license)&&license!=='CC0'&&license!=='CC0 1.0')return null;
 const expected=license.startsWith('CC0')||license.startsWith('CC 0')?'/publicdomain/zero/1.0/':
   '/licenses/'+(license.includes('BY-SA')?'by-sa':'by')+'/'+license.slice(-3)+'/';
 const licenseRaw=String(x?.LicenseUrl?.value??'').replace(/^http:/u,'https:');
 const licenseUrl=https(licenseRaw,'creativecommons.org',expected)??
   (licenseRaw==='https://creativecommons.org'+expected.slice(0,-1)?licenseRaw+'/':null);
 const author=plainText(String(x?.Artist?.value??'').slice(0,2000)).replace(/\s+/gu,' ').trim().slice(0,145);
 if(!licenseUrl||!author||/[<>]/u.test(author))return null;
 const source='https://commons.wikimedia.org/wiki/'+encodeURIComponent(commons[key].replaceAll(' ','_'));
 return {src,source,license,licenseUrl,author};
}
const plainText=html=>{
 // Decode text only; do not attach API markup to a document or load its resources.
 const el=document.createElement('textarea');
 el.innerHTML=html.replace(/<[^>]*>/gu,'');
 return el.value;
};
export async function fetchCommonsPhoto(key,signal){
 const url=commonsPhotoUrl(key);
 if(!url)return null;
 try{
   // Metadata and the image are on separate hosts; a slow metadata hop
   // must not use up the transfer budget for the already validated image.
   const options=ms=>{
     const timeout=AbortSignal.timeout(ms);
     return {signal:signal?AbortSignal.any([signal,timeout]):timeout,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'};
   };
   const response=await fetch(url,options(6500));
   if(!response.ok)return null;
   const photo=verifiedCommonsImage(key,await response.json(),plainText);
   if(!photo)return null;
   const image=await fetch(photo.src,options(10000));
   const type=image.headers.get('Content-Type')?.split(';',1)[0];
   if(!image.ok||!['image/jpeg','image/png'].includes(type)||Number(image.headers.get('Content-Length'))>2_500_000)return null;
   const blob=await image.blob();
   if(!blob.size||blob.size>2_500_000)return null;
   const {src:remoteSource,...credit}=photo;
   return {blob,credit};
 }catch{return null}
}
export async function fetchLifePhoto(key,signal){
 if(!Object.hasOwn(lifePhotoAssets,key))return null;
 const {path,...credit}=lifePhotoAssets[key];
 try{
   const deadline=AbortSignal.timeout(6500);
   const options={signal:signal?AbortSignal.any([signal,deadline]):deadline,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'};
   const reply=await fetch(new URL(path,document.baseURI),options);
   if(!reply.ok||!/^image\/webp(?:;|$)/i.test(reply.headers.get('Content-Type')??''))return null;
   const blob=await reply.blob();
   return blob.size>0&&blob.size<360_000?{blob,credit}:null;
 }catch{return null}
}
export function loadPhoto(src,signal){
 return new Promise((resolve,reject)=>{
   if(signal?.aborted){reject(signal.reason);return;}
   const img=new Image();
   const clear=()=>{img.onload=null;img.onerror=null;signal?.removeEventListener('abort',cancel)};
   const cancel=()=>{clear();img.removeAttribute('src');reject(signal.reason)};
   img.referrerPolicy='no-referrer';img.onload=()=>{clear();resolve(img)};
   img.onerror=()=>{clear();reject(Error('Photo unavailable'))};
   signal?.addEventListener('abort',cancel,{once:true});img.src=src;
 });
}
