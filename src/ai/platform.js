export function isAndroidApp(host=globalThis.window){
  const cap=host?.Capacitor;
  return cap?.isNativePlatform?.()===true&&cap.getPlatform?.()==='android';
}

export function nativePlugin(name,host=globalThis.window){
  if(!isAndroidApp(host))return null;
  const cap=host.Capacitor;
  if(typeof cap.isPluginAvailable==='function'&&!cap.isPluginAvailable(name))return null;
  return cap.Plugins?.[name]??null;
}

export function viewportMetrics(layoutHeight,viewport,restingHeight,editing,keyboardHeight=0){
  const height=Math.round(viewport?.height||layoutHeight);
  const top=Math.max(0,Math.round(viewport?.offsetTop||0));
  const bottom=Math.max(0,Math.round(layoutHeight-height-top));
  // adjustResize can shrink both viewports. In that case the baseline, not
  // their difference, tells us why the available space changed.
  const notZoomed=Math.abs((viewport?.scale||1)-1)<.05;
  const keyboard=notZoomed&&(keyboardHeight>0||bottom>=90||(editing&&restingHeight-height>=90));
  const alreadyCovered=Math.max(0,restingHeight-height-top);
  const uncovered=keyboard?Math.max(0,Math.round(keyboardHeight-alreadyCovered)):0;
  return {height:Math.max(0,height-uncovered),bottom:keyboard?bottom+uncovered:0,keyboard};
}

export function backDestination({keyboard,editing,panel,view,step,avatar,activity}){
  if(keyboard)return 'keyboard';
  if(panel)return 'panel';
  if(view==='create'&&step>0)return 'previous-step';
  if(view==='create'&&avatar)return 'room';
  if(activity!=='room')return 'room';
  return 'exit';
}

export function isTextEditor(element){
  return !!element&&(element.matches?.('input:not([type=checkbox],[type=radio],[type=button],[type=submit]),textarea,[contenteditable=true]')??false);
}

export function trackAndroidViewport(host=window){
  if(!isAndroidApp(host))return ()=>{};
  const root=host.document.documentElement;
  const viewport=host.visualViewport;
  const keyboardPlugin=nativePlugin('Keyboard',host);
  let restingHeight=host.innerHeight,frame=0,keyboardHeight=0,active=true;
  const handles=[];
  root.dataset.nativeAndroid='';
  const update=()=>{
    frame=0;
    const editing=isTextEditor(host.document.activeElement);
    const m=viewportMetrics(host.innerHeight,viewport,restingHeight,editing,keyboardHeight);
    if(!m.keyboard&&!editing)restingHeight=Math.max(m.height,host.innerHeight);
    root.dataset.nativeKeyboard=String(m.keyboard);
    root.style.setProperty('--native-viewport-height',m.height+'px');
    root.style.setProperty('--native-viewport-bottom',m.bottom+'px');
  };
  const schedule=()=>{if(!frame)frame=host.requestAnimationFrame(update)};
  function listen(event,callback){
    if(!keyboardPlugin?.addListener)return;
    Promise.resolve(keyboardPlugin.addListener(event,data=>{if(active){callback(data);schedule()}}))
      .then(handle=>{if(active)handles.push(handle);else return handle?.remove()}).catch(()=>{});
  }
  const shown=data=>{keyboardHeight=Math.max(0,Number(data?.keyboardHeight)||0)};
  listen('keyboardWillShow',shown);
  listen('keyboardDidShow',shown);
  listen('keyboardDidHide',()=>{keyboardHeight=0});
  update();
  host.addEventListener('resize',schedule);
  host.document.addEventListener('focusin',schedule);
  host.document.addEventListener('focusout',schedule);
  viewport?.addEventListener('resize',schedule);
  viewport?.addEventListener('scroll',schedule);
  return ()=>{
    active=false;handles.forEach(handle=>Promise.resolve(handle?.remove()).catch(()=>{}));
    if(frame)host.cancelAnimationFrame(frame);
    host.removeEventListener('resize',schedule);
    host.document.removeEventListener('focusin',schedule);
    host.document.removeEventListener('focusout',schedule);
    viewport?.removeEventListener('resize',schedule);
    viewport?.removeEventListener('scroll',schedule);
    delete root.dataset.nativeAndroid;delete root.dataset.nativeKeyboard;
    root.style.removeProperty('--native-viewport-height');
    root.style.removeProperty('--native-viewport-bottom');
  };
}

export function listenForAndroidBack(onBack,host=window){
  const app=nativePlugin('App',host);
  if(!app?.addListener)return ()=>{};
  let active=true,listener;
  Promise.resolve(app.addListener('backButton',()=>{if(active)onBack(app)}))
    .then(handle=>{listener=handle;if(!active)return handle?.remove()})
    .catch(()=>{});
  return ()=>{active=false;Promise.resolve(listener?.remove()).catch(()=>{})};
}
