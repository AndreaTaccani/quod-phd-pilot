// The Auth provider enforces server rate limits. This local guard prevents
// accidental repeated submissions and stores no email addresses or tokens.
export function attemptWindow(store,now=Date.now){
  const key='quod.auth.attempts';
  return ()=>{
    const time=now();
    const attempts=JSON.parse(store.getItem(key)||'[]').filter(t=>t>time-60000&&t<=time);
    if(attempts.length>=8)throw Error('Please wait a minute before trying again.');
    store.setItem(key,JSON.stringify([...attempts,time]));
  };
}
export function authGuard(siteKey,form){
  const reserve=attemptWindow(sessionStorage);
  let widget,loader;
  function show(){
    if(!siteKey||loader)return;
    const mount=document.createElement('div');
    form.insertBefore(mount,form.querySelector('#email-submit'));
    const script=document.createElement('script');
    script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async=true;
    loader=script;
    script.onload=()=>{widget=window.turnstile.render(mount,{sitekey:siteKey,size:'flexible'})};
    script.onerror=()=>{mount.textContent='Verification could not load. Reconnect and reload the page.'};
    document.head.append(script);
  }
  return {
    show,
    options(){
      if(!siteKey){reserve();return {}}
      const captchaToken=widget!==undefined&&window.turnstile.getResponse(widget);
      if(!captchaToken)throw Error('Complete the verification before continuing.');
      reserve();
      return {captchaToken};
    },
    reset(){if(widget!==undefined)window.turnstile.reset(widget)}
  };
}
