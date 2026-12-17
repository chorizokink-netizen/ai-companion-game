// These motion/server fixtures use deterministic browser speech. Keep their
// local-TTS rejection in the page itself: WebKit's routed Fetch can fail due to
// access checks when a pending WAV request races a navigation after hang-up.
export async function stubLocalPiper(page,site){
  const voice=new URL('voice/',site);
  await page.addInitScript(({origin,pathname})=>{
    const realFetch=window.fetch.bind(window);
    window.fetch=(input,init)=>{
      let url;
      try{url=new URL(input instanceof Request?input.url:input,location.href)}catch{}
      if(url?.origin===origin&&url.pathname.startsWith(pathname))
        return Promise.resolve(new Response('unavailable in motion fixture',{status:404}));
      return realFetch(input,init);
    };
  },{origin:voice.origin,pathname:voice.pathname});
  // The graph loader is also exercised, but with invalid model fixture bytes.
  await page.route(url=>url.origin===voice.origin&&url.pathname.startsWith(voice.pathname),
    route=>route.fulfill({status:200,body:'unavailable in motion fixture'}));
}
