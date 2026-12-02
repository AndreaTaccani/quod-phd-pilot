import {WorkspaceSync} from './sync.js';

const el=id=>document.getElementById(id);
const gate=el('account-gate'), form=el('email-form'), bar=el('account-bar'), menu=el('account-dialog');
const config=window.quodConfig;
const client=window.supabase.createClient(config.url,config.key,{auth:{flowType:'pkce'}});
const demo=new URLSearchParams(location.search).get('demo')==='1';
if(!demo && new URLSearchParams(location.search).get('pilot')==='1') sessionStorage.setItem('quod.joinPilot','1');
let owner, sync, timer, signingOut=false;

function showGate(title,message,showForm=false,retry=false){
  gate.hidden=false;
  el('gate-heading').textContent=title;
  el('gate-message').textContent=message;
  form.hidden=!showForm;
  el('retry-open').hidden=!retry;
}
function status(message){
  if(window.quodDeviceSaved?.()===false) message='Changes need a backup. Download your workspace from Account.';
  el('sync-status').textContent=message;
  el('account-detail').textContent=message;
  el('conflict-actions').hidden=!sync?.conflict;
  const updated=sync?.conflict==='updated';
  el('version-message').textContent=updated?'There is a newer saved version in your account.':'Both devices have edits. Download the work from this device before opening the cloud version.';
  el('open-cloud').textContent=updated?'Open updated workspace':'Download this copy and open cloud version';
}
async function loadWorkspace(){
  for(const src of config.scripts){
    const script=document.createElement('script');
    script.src=src;
    await new Promise((resolve,reject)=>{script.onload=resolve;script.onerror=reject;document.head.append(script);});
  }
  gate.hidden=true;
  bar.hidden=demo;
}
function apiFor(userId){
  return {
    async read(){
      const {data,error}=await client.from('quod_workspaces').select('revision,document').eq('owner_id',userId).maybeSingle();
      if(error) throw error;
      return data;
    },
    async write(revision,document){
      if(!window.quodDeviceSaved?.()) throw Error('Device copy needs recovery.');
      const {data,error}=await client.rpc('quod_save_workspace',{account_id:userId,expected_revision:revision,contents:document});
      if(error) throw error;
      return data;
    }
  };
}
function schedule(){
  if(!sync||sync.closed) return;
  status(navigator.onLine?'Changes waiting to sync':'Offline · changes saved on this device');
  clearTimeout(timer);
  timer=setTimeout(()=>sync.sync(),650);
}
function invalidate(){
  if(sync) sync.closed=true;
  if(menu.open) menu.close();
  el('workspace').replaceChildren();
  bar.hidden=true;
  location.reload();
}
async function enter(session){
  owner=session.user.id;
  el('account-email').textContent=session.user.email;
  const key='quod.account.v1.'+owner;
  // One editor per account on this browser. Different devices use database revisions.
  if(!navigator.locks) throw Error('Open Quod in a browser with Web Locks support.');
  await navigator.locks.request(key,{ifAvailable:true},async lock=>{
    if(!lock){showGate('Quod is open in another tab','Continue there, or close that tab and try again.',false,true);return;}
    sync=new WorkspaceSync(localStorage,key,apiFor(owner),status);
    await sync.sync(true);
    if(sessionStorage.getItem('quod.joinPilot')){
      const url=new URL(location.href);
      url.searchParams.set('pilot','1');
      history.replaceState(null,'',url);
      sessionStorage.removeItem('quod.joinPilot');
    }
    window.quodAccount={key,mountStatus(){
      const footer=el('workspace').querySelector('.sidebar-bottom');
      if(footer) footer.replaceChildren(bar);
      else el('workspace').after(bar);
    },onSave:schedule,onSaveFailure:()=>status('Changes need a backup. Download your workspace from Account.')};
    await loadWorkspace();
    sync.applyCloud=window.quodApplyCloud;
    if(sync.local && !sync.conflict && window.quodDeviceSaved()) sync.sync();
    let lastCheck=Date.now();
    setInterval(()=>{
      if(!sync.closed && !document.hidden && Date.now()-lastCheck>=30000){
        lastCheck=Date.now();sync.sync();
      }
    },5000);
    window.addEventListener('online',()=>sync.sync());
    window.addEventListener('offline',()=>status('Offline · work stays on this device until it syncs.'));
    window.addEventListener('focus',()=>{if(!signingOut)sync.sync();});
    await new Promise(()=>{});
  });
}
async function start(){
  if(demo) return loadWorkspace();
  const {data,error}=await client.auth.getSession();
  // The SDK exchanges the emailed PKCE code before resolving session initialization.
  if(error || !data.session){
    showGate('Sign in to Quod',error?'Your link could not be opened. Request a fresh link in this browser.':'Open your saved workspace.',true);
    return;
  }
  await enter(data.session);
}
client.auth.onAuthStateChange((event,session)=>{
  if(demo||signingOut) return;
  if(owner && (!session || session.user.id!==owner)) invalidate();
  else if(!owner && !form.hidden && session && event==='SIGNED_IN') location.reload();
});
const redirectTo=location.origin+location.pathname;
const message=el('gate-message');
const password=form.elements.password;
let creatingAccount=false;
el('toggle-signup').onclick=()=>{
  creatingAccount=!creatingAccount;
  el('gate-heading').textContent=creatingAccount?'Create your Quod account':'Sign in to Quod';
  message.textContent=creatingAccount?'Choose a password with at least eight characters.':'Open your saved workspace.';
  el('email-submit').textContent=creatingAccount?'Create account':'Sign in with email';
  el('toggle-signup').textContent=creatingAccount?'Back to sign in':'Create account';
  el('email-link').hidden=creatingAccount;
  password.autocomplete=creatingAccount?'new-password':'current-password';
  password.minLength=creatingAccount?8:0;
  password.value='';
  form.elements.email.focus();
};
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const mode=event.submitter?.value==='link'?'link':creatingAccount?'signup':'signin';
  const email=form.elements.email.value.trim();
  if(mode!=='link' && !password.value){password.focus();message.textContent='Enter your password.';return;}
  if(mode==='signup' && password.value.length<8){message.textContent='Choose a password with at least eight characters.';return;}
  const buttons=Array.from(form.querySelectorAll('button'));
  buttons.forEach(button=>button.disabled=true);
  try{
    if(mode==='link'){
      const {error}=await client.auth.signInWithOtp({email,options:{emailRedirectTo:redirectTo}});
      if(error) throw error;
      message.textContent='Check your inbox and open the sign-in link in this browser.';
    }else if(mode==='signup'){
      const {data,error}=await client.auth.signUp({email,password:password.value,options:{emailRedirectTo:redirectTo}});
      if(error) throw error;
      if(data.session) location.reload();
      else message.textContent='Check your inbox to confirm your account. If you already have an account, sign in.';
    }else{
      const {error}=await client.auth.signInWithPassword({email,password:password.value});
      if(error) throw error;
      location.reload();
    }
  }catch(error){
    message.textContent=error.status===429?'Too many requests. Wait before trying again.':error.message||'Sign-in is unavailable. Try again.';
  }finally{buttons.forEach(button=>button.disabled=false);}
});
const google=el('google-login');
if(!demo) fetch(config.url+'/auth/v1/settings',{headers:{apikey:config.key}})
  .then(response=>response.ok?response.json():null)
  .then(settings=>{google.hidden=!settings?.external?.google;}).catch(()=>{});
google.onclick=async ()=>{
  try{
    const {error}=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo}});
    if(error) throw error;
  }catch(error){message.textContent=error.message||'Google sign-in is unavailable.';}
};
el('set-password').onsubmit=async event=>{
  event.preventDefault();
  const editor=event.currentTarget;
  const button=editor.querySelector('button');
  button.disabled=true;
  try{
    const {error}=await client.auth.updateUser({password:editor.elements.password.value});
    if(error) throw error;
    editor.reset();
    el('password-status').textContent='Password saved. Use it to sign in on your other devices.';
  }catch(error){el('password-status').textContent=error.message||'Could not set the password.';}
  finally{button.disabled=false;}
};
el('retry-open').onclick=()=>location.reload();
el('account-menu').onclick=()=>menu.showModal();
el('account-close').onclick=()=>menu.close();
el('sync-now').onclick=()=>sync.sync();
el('account-export').onclick=()=>window.quodExportCurrent();
el('import-backup').onclick=()=>{menu.close();window.quodImportBackup();};
el('open-cloud').onclick=async event=>{
  if(!sync.conflict) return;
  const btn=event.currentTarget;
  btn.disabled=true;
  try{
    if(sync.busy) await sync.busy;
    const row=await sync.remote.read();
    if(!row) throw Error();
    // Validate before downloading or replacing either copy.
    window.quodValidateWorkspace(row.document);
    if(!window.quodDeviceSaved() || await sync.hasLocalEdits()) window.quodExportCurrent();
    sync.closed=true;
    await sync.adopt(row);
    location.reload();
  }catch{sync.closed=false;status('Could not open the cloud version. Your device copy has been kept.');}
  finally{btn.disabled=false;}
};
el('sign-out').onclick=async event=>{
  const btn=event.currentTarget;
  btn.disabled=true;
  try{
    if(!window.quodDeviceSaved() || !await sync.sync()){status('Sign out after syncing or resolving the other version. You can download your current workspace here.');return;}
    const savedBeforeSignout=sync.local;
    signingOut=true;sync.closed=true;
    const {error}=await client.auth.signOut({scope:'local'});
    if(error) throw error;
    if(sync.local===savedBeforeSignout){
      localStorage.removeItem(sync.key);
      localStorage.removeItem(sync.metaKey);
      window.quodCloseRecovery?.();
      indexedDB.deleteDatabase(sync.key+'.recovery');
    }
    invalidate();
  }catch{signingOut=false;sync.closed=false;status('Could not sign out. Try again when connected.');}
  finally{btn.disabled=false;}
};
if('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(()=>{});
window.addEventListener('pageshow',event=>{if(event.persisted&&!demo) location.reload();});
start().catch(()=>showGate('Couldn’t open your workspace','Connect to the internet and try again. Quod keeps saved work on this device.',false,true));
