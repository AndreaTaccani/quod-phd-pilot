import {installMetrics} from './metrics.js';
import {verifyLogin,installFactors} from './factors.js';
import {authGuard} from './auth.js';
import {openDevice,readDevice} from './device.js';
import {workspaceAPI} from './remote.js';
import {installHistory} from './history.js';
import {WorkspaceSync} from './sync.js';

const el=id=>document.getElementById(id);
const gate=el('account-gate'), form=el('email-form'), bar=el('account-bar'), menu=el('account-dialog');
const config=window.quodConfig;
document.querySelector('.skip')?.setAttribute('href','#account-gate');
const client=window.supabase.createClient(config.url,config.key,{auth:{flowType:'pkce'}});
const guard=authGuard(config.turnstile,form);
const query=new URLSearchParams(location.search);
const demo=query.get('demo')==='1';
const guestKey='quod.guest.v1';
const authIntent=query.has('code')||query.get('signin')==='1'||query.has('error')||/access_token=|error=|type=recovery/.test(location.hash);
let noteFailure;
let owner, sync, timer, signingOut=false, guest=false, workspaceLoaded=false;
let guestSnapshot=null, guestTransferPending=null;

function showGate(title,message,showForm=false,retry=false){
  gate.hidden=false;
  document.querySelector('.skip')?.setAttribute('href','#account-gate');
  el('workspace').hidden=true;
  bar.hidden=true;
  el('gate-heading').textContent=title;
  el('gate-message').textContent=message;
  form.hidden=!showForm;
  if(showForm)guard.show();
  el('retry-open').hidden=!retry;
  el('continue-guest').hidden=Boolean(owner);
  if(!gate.contains(document.activeElement)) el('gate-heading').focus();
}
function status(message){
  if(window.quodDeviceSaved?.()===false) message='Changes need a backup. Download your workspace from Account.';
  if(/Cloud save unavailable|Device save failed|Changes need a backup/.test(message))noteFailure?.();
  el('sync-status').textContent=message;
  el('account-detail').textContent=message;
  el('conflict-actions').hidden=!sync?.conflict;
  const updated=sync?.conflict==='updated';
  el('version-message').textContent=updated?'There is a newer saved version in your account.':'Both devices have edits. Download the work from this device before opening the cloud version.';
  el('open-cloud').textContent=updated?'Open updated workspace':'Download this copy and open cloud version';
  if(guestTransferPending && message==='Saved to your account') finishGuestTransfer();
}
async function loadWorkspace(){
  if(!workspaceLoaded){
    for(const src of config.scripts){
      const script=document.createElement('script');
      script.src=src;
      await new Promise((resolve,reject)=>{script.onload=resolve;script.onerror=reject;document.head.append(script);});
    }
    workspaceLoaded=true;
  }
  gate.hidden=true;
  document.querySelector('.skip')?.setAttribute('href','#main');
  el('workspace').hidden=false;
  bar.hidden=demo;
}
function mountStatus(){
  const footer=el('workspace').querySelector('.sidebar-bottom');
  if(footer){if(bar.parentNode!==footer)footer.replaceChildren(bar)}
  else el('workspace').after(bar);
}
function setAccountMode(isGuest){
  guest=isGuest;
  el('account-title').textContent=isGuest?'Your workspace on this device':'Your account';
  el('account-email').hidden=isGuest;
  el('guest-account-actions').hidden=!isGuest;
  for(const id of ['account-password','sync-now','sign-out']) el(id).hidden=isGuest;
  el('account-menu').textContent=isGuest?'Save across devices':'Account';
}
function openSignIn(){
  if(menu.open) menu.close();
  setAuthMode(false);
  sessionStorage.setItem('quod.signin','1');
  if(guest) sessionStorage.setItem('quod.reviewGuest','1');
  showGate('Sign in to Quod','Save your work across devices.',true);
}
window.quodOpenSignIn=openSignIn;
window.quodOpenAccount=()=>menu.showModal();
async function enterGuest(){
  sessionStorage.removeItem('quod.signin');
  const url=new URL(location.href);
  for(const key of ['signin','code','error','error_description','error_code']) url.searchParams.delete(key);
  if(/access_token=|error=|type=recovery/.test(url.hash)) url.hash='';
  history.replaceState(null,'',url);
  if(workspaceLoaded && guest){form.reset();return loadWorkspace()}
  const open=async()=>{
    setAccountMode(true);
    const device=await openDevice(guestKey);
    window.quodAccount={key:guestKey,device,guest:true,mountStatus,
      onSave:()=>{status('Saving on this device…');device.flush().then(()=>status('Saved on this device')).catch(()=>status('Download a backup before closing.'))},
      onSaveFailure:()=>status('Changes need a backup. Download your workspace from Account.')};
    status('Saved on this device');
    await loadWorkspace();
  };
  if(!navigator.locks) return open();
  await navigator.locks.request(guestKey,{ifAvailable:true},async lock=>{
    if(!lock){showGate('Quod is open in another tab','Continue there, or close that tab and try again.',false,true);return;}
    await open();
    await new Promise(()=>{});
  });
}
const workCollections=['events','projects','milestones','tasks','reading','notes','drafts','pipeline','meetings','logs'];
const workLabels={events:'academic events',projects:'projects',milestones:'milestones',tasks:'tasks',reading:'references',notes:'notes',drafts:'drafts',pipeline:'pipeline items',meetings:'meetings',logs:'log entries'};
async function fingerprint(raw){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
async function reviewGuest(){
  if(guest||!window.quodValidateWorkspace) return;
  try{
    guestSnapshot=await readDevice(guestKey);
    const source=guestSnapshot&&window.quodValidateWorkspace(guestSnapshot);
    const counts=source?workCollections.filter(key=>source[key]?.length).map(key=>source[key].length+' '+workLabels[key]):[];
    if(source?.support?.captures?.length) counts.push(source.support.captures.length+' captured ideas');
    if(source?.calendar?.events?.length) counts.push(source.calendar.events.length+' calendar events');
    const available=counts.length>0;
    let duplicates=0;
    if(source?.calendar?.events?.length&&window.quodCurrentWorkspace){
      const current=window.quodValidateWorkspace(window.quodCurrentWorkspace());
      const identity=event=>event.uid+'::'+(event.instance??(event.allDay?event.startDate:String(event.start)));
      const existing=new Set((current.calendar?.events||[]).map(identity));
      duplicates=source.calendar.events.filter(event=>existing.has(identity(event))).length;
    }
    el('guest-summary').textContent=counts.join(' · ')+(duplicates?'. '+duplicates+' calendar events already exist in your account; the account versions will be kept. Download the device copy if you want to retain both versions.':'');
    el('guest-transfer').hidden=!available;
    el('review-guest').hidden=!available;
    if(!available) guestSnapshot=null;
  }catch{
    guestSnapshot=null;
    el('guest-transfer').hidden=true;
    el('review-guest').hidden=true;
  }
}
function mergeGuest(current,source){
  const emptyAccount=workCollections.every(key=>current[key].length===0)&&!current.support.captures.length&&!current.calendar?.events.length;
  if(emptyAccount){
    current.settings=source.settings;
    current.workHours=source.workHours;
    if(current.calendar&&source.calendar){
      current.calendar.workStart=source.calendar.workStart;
      current.calendar.workEnd=source.calendar.workEnd;
    }
  }
  const maps=Object.fromEntries(workCollections.map(key=>[key,new Map(source[key].map(item=>[item.id,crypto.randomUUID()]))]));
  maps.sections=new Map(source.projects.flatMap(project=>(project.sections||[]).map(section=>[section.id,crypto.randomUUID()])));
  // Removed records are part of the backup too. Allocate their IDs before
  // reconnecting checklists, tasks, applications and research notes.
  const nestedGrants=source.events.flatMap(event=>event.removedLinks?.pipeline||[]);
  const nestedTasks=[...source.events.flatMap(event=>event.removedLinks?.tasks||[]),
    ...[...source.pipeline,...nestedGrants].flatMap(grant=>grant.removedFunding?.tasks||[])];
  for(const [key,items] of [['pipeline',nestedGrants],['tasks',nestedTasks]]){
    for(const item of items){
      if(!item.id||maps[key].has(item.id))throw Error('Conflicting removed records. The device copy was kept.');
      maps[key].set(item.id,crypto.randomUUID());
    }
  }
  const refs={outcomeTask:'tasks',sourceOutcome:'logs',stepProject:'projects',project:'projects',restartProject:'projects',milestone:'milestones',reviewMilestone:'milestones',section:'sections',paper:'reading',task:'tasks',parent:'tasks',returnTask:'tasks',spawned:'tasks',spawnedFrom:'tasks',draft:'drafts',finishLog:'logs',completion:'logs',cvEntry:'logs',readLog:'logs',recallNote:'notes'};
  const offsets={pipeline:current.pipeline.length,tasks:current.tasks.length};
  const remap=item=>{
    const copy={...item};
    for(const [field,key] of Object.entries(refs)) if(copy[field]) copy[field]=maps[key].get(copy[field])||'';
    if(copy.academicId)copy.academicId=maps.events.get(copy.academicId)||maps.pipeline.get(copy.academicId)||'';
    if(copy.submission)copy.submission=maps.pipeline.get(copy.submission)||'';
    for(const key of ['projects','reading']){
      if(Array.isArray(copy[key]))copy[key]=copy[key].map(id=>maps[key].get(id)).filter(Boolean);
    }
    if(Array.isArray(copy.steps))copy.steps=copy.steps.map(step=>typeof step==='object'&&step?remap(step):step);
    if(Array.isArray(copy.allocations))copy.allocations=copy.allocations.map(a=>({...a,event:maps.events.get(a.event)||''}));
    for(const field of ['removedLinks','removedFunding']){
      if(!copy[field])continue;
      const bundle={...copy[field]};
      for(const key of ['pipeline','tasks']){
        if(!Array.isArray(bundle[key]))continue;
        bundle[key]=bundle[key].map(row=>({...remap(row),id:maps[key].get(row.id)}));
        const positions=key+'Positions';
        if(Array.isArray(bundle[positions]))bundle[positions]=bundle[positions].map(n=>n+offsets[key]);
      }
      copy[field]=bundle;
    }
    // A guest pilot is imported as ordinary work; no active mode or timer is carried over.
    delete copy.pilotId;
    delete copy.pilotStep;
    return copy;
  };
  const records={};
  for(const key of workCollections){
    const added=source[key].map(item=>{
      const copy={...remap(item),id:maps[key].get(item.id)};
      if(key==='projects' && item.sections) copy.sections=item.sections.map(section=>({...remap(section),id:maps.sections.get(section.id)}));
      return copy;
    });
    records[key]=added.map(item=>item.id);
    current[key].push(...added);
  }
  const captures=(source.support?.captures||[]).map(item=>({...remap(item),id:crypto.randomUUID()}));
  current.support.captures.push(...captures);
  const events=(source.calendar?.events||[]).map(event=>({...event}));
  const calendarIds=[];
  let duplicateEvents=0;
  if(events.length && current.calendar){
    const identity=event=>event.uid+'::'+(event.instance??(event.allDay?event.startDate:String(event.start)));
    const existing=new Set(current.calendar.events.map(identity));
    for(const event of events){
      const key=identity(event);
      if(existing.has(key)){duplicateEvents++;continue;}
      event.id=key;
      event.instance=event.instance??(event.allDay?event.startDate:String(event.start));
      current.calendar.events.push(event);
      calendarIds.push(event.id);
      existing.add(key);
    }
    for(const item of source.calendar.imports||[]) if(!current.calendar.imports.some(existing=>JSON.stringify(existing)===JSON.stringify(item))) current.calendar.imports.push(item);
    current.calendar.imports=current.calendar.imports.slice(-10);
  }
  current.rest=[...new Set([...current.rest,...source.rest])];
  return {document:JSON.stringify(current),records,captures:captures.map(item=>item.id),calendarIds,duplicateEvents};
}
let finishingTransfer=false;
function includesGuestTransfer(saved,pending){
  return Object.entries(pending.records).every(([key,ids])=>ids.every(id=>saved[key].some(item=>item.id===id)))&&
    pending.captures.every(id=>saved.support.captures.some(item=>item.id===id))&&
    (pending.calendarIds||[]).every(id=>saved.calendar?.events.some(item=>item.id===id));
}
async function finishGuestTransfer(){
  if(finishingTransfer||!guestTransferPending||!sync||sync.closed) return;
  finishingTransfer=true;
  try{
    const finish=async()=>{
      const pending=guestTransferPending, saved=window.quodValidateWorkspace(sync.local);
      if(!includesGuestTransfer(saved,pending)) return;
      const device=await openDevice(guestKey);
      const raw=device.getItem(guestKey);
      if(raw && await fingerprint(raw)===pending.hash){
        await device.remove(raw);
        indexedDB.deleteDatabase(guestKey+'.recovery');
        el('guest-transfer-status').textContent='Your work is now saved to this account.';
      }else if(raw){
        el('guest-transfer-status').textContent='The imported work is saved. The device copy changed, so it has been kept.';
      }
      localStorage.removeItem('quod.guest.transfer.v1.'+owner);
      guestTransferPending=null;
      reviewGuest();
    };
    if(navigator.locks) await navigator.locks.request(guestKey,finish);
    else await finish();
  }catch{
    // Keeping the separate device copy is safe if a storage write or validation fails.
  }finally{finishingTransfer=false;}
}
async function importGuest(){
  const button=el('import-guest'), notice=el('guest-transfer-status');
  if(!guestSnapshot||guest||!sync) return;
  button.disabled=true;
  if(guestTransferPending){
    if(includesGuestTransfer(window.quodValidateWorkspace(window.quodCurrentWorkspace()),guestTransferPending)){
      notice.textContent='This work is already added. Retrying the cloud save.';
      await sync.sync();
      button.disabled=false;
      return;
    }
    // A restore/reset can remove a previous unsynced import. Its source is still available.
    guestTransferPending=null;
    localStorage.removeItem('quod.guest.transfer.v1.'+owner);
  }
  const apply=async lock=>{
    if(navigator.locks&&!lock) throw Error('Close the tab using the device workspace, then try again.');
    if(sync.busy) await sync.busy;
    if(sync.conflict) throw Error('Resolve the other saved version before adding your device work.');
    if(!window.quodDeviceSaved()) throw Error('Download or recover the current device copy before importing.');
    if(await readDevice(guestKey)!==guestSnapshot){reviewGuest();throw Error('The device work changed. Review the updated counts and try again.');}
    const source=window.quodValidateWorkspace(guestSnapshot);
    const expected=sync.local;
    const current=window.quodValidateWorkspace(expected??window.quodCurrentWorkspace());
    const merged=mergeGuest(current,source);
    const pending={hash:await fingerprint(guestSnapshot),records:merged.records,captures:merged.captures,calendarIds:merged.calendarIds};
    // Close the account dialog so the app's atomic replacement hook can verify no edit is open.
    menu.close();
    if(!window.quodApplyCloud(merged.document,expected)){
      menu.showModal();
      throw Error('Finish the open editor or focus session before importing.');
    }
    guestTransferPending=pending;
    localStorage.setItem('quod.guest.transfer.v1.'+owner,JSON.stringify(pending));
    notice.textContent='Work added. The separate device copy will stay until it has synced.'+(merged.duplicateEvents?' '+merged.duplicateEvents+' calendar events already in your account were kept.':'');
    menu.showModal();
    await sync.sync();
  };
  try{
    if(navigator.locks) await navigator.locks.request(guestKey,{ifAvailable:true},apply);
    else await apply(true);
  }catch(error){notice.textContent=error.message||'Could not import. Both workspaces have been kept.';}
  finally{button.disabled=false;}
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
  sessionStorage.removeItem('quod.signin');
  setAccountMode(false);
  el('account-email').textContent=session.user.email;
  const key='quod.account.v1.'+owner;
  // One editor per account on this browser. Different devices use database revisions.
  if(!navigator.locks) throw Error('Open Quod in a browser with Web Locks support.');
  await navigator.locks.request(key,{ifAvailable:true},async lock=>{
    if(!lock){showGate('Quod is open in another tab','Continue there, or close that tab and try again.',false,true);return;}
    const device=await openDevice(key);
    noteFailure=installMetrics(client,owner,el('metrics'));
    sync=new WorkspaceSync(device,key,workspaceAPI(client,owner,()=>window.quodDeviceSaved?.()),status);
    await sync.sync(true);
    window.quodAccount={key,device,mountStatus,onSave:schedule,onSaveFailure:()=>status('Changes need a backup. Download your workspace from Account.')};
    await loadWorkspace();
    sync.applyCloud=window.quodApplyCloud;
    try{
      const pending=JSON.parse(localStorage.getItem('quod.guest.transfer.v1.'+owner));
      if(pending&&typeof pending.hash==='string'&&pending.records&&Object.entries(pending.records).every(([key,ids])=>workCollections.includes(key)&&Array.isArray(ids))&&Array.isArray(pending.captures)&&(!pending.calendarIds||Array.isArray(pending.calendarIds))) guestTransferPending=pending;
    }catch{}
    installHistory(sync,menu);
    installFactors(client.auth,menu);
    await reviewGuest();
    if(guestSnapshot&&sessionStorage.getItem('quod.reviewGuest')) menu.showModal();
    sessionStorage.removeItem('quod.reviewGuest');
    if(sync.local && !sync.conflict && window.quodDeviceSaved()&&await sync.hasLocalEdits())sync.sync();
    let lastCheck=Date.now();
    const check=()=>{
      if(!signingOut&&!sync.closed&&!document.hidden&&Date.now()-lastCheck>=30000){
        lastCheck=Date.now();sync.sync();
      }
    };
    setInterval(check,30000);
    document.addEventListener('visibilitychange',check);
    window.addEventListener('online',()=>sync.sync());
    window.addEventListener('offline',()=>status('Offline · work stays on this device until it syncs.'));
    window.addEventListener('focus',check);
    await new Promise(()=>{});
  });
}
async function start(){
  if(demo) return loadWorkspace();
  const {data,error}=await client.auth.getSession();
  // The SDK exchanges the emailed PKCE code before resolving session initialization.
  if(error || !data.session){
    if(!error&&!authIntent&&!sessionStorage.getItem('quod.signin')) return enterGuest();
    showGate('Sign in to Quod',error?'Your link could not be opened. Request a fresh link in this browser.':'Open your saved workspace.',true);
    return;
  }
  await verifyLogin(client.auth,data.session,showGate);
  await enter(data.session);
}
client.auth.onAuthStateChange((event,session)=>{
  if(demo||signingOut) return;
  if(owner && (!session || session.user.id!==owner)) invalidate();
  else if(!owner && (guest||!form.hidden) && session && event==='SIGNED_IN') location.reload();
});
const redirectTo=location.origin+'/app';
const message=el('gate-message');
const password=form.elements.password;
let creatingAccount=false;
function setAuthMode(create){
  creatingAccount=create;
  el('gate-heading').textContent=creatingAccount?'Create your Quod account':'Sign in to Quod';
  message.textContent=creatingAccount?'Choose a password with at least eight characters.':'Open your saved workspace.';
  el('email-submit').textContent=creatingAccount?'Create account':'Sign in with email';
  el('toggle-signup').textContent=creatingAccount?'Back to sign in':'Create account';
  el('email-link').hidden=creatingAccount;
  password.autocomplete=creatingAccount?'new-password':'current-password';
  password.minLength=creatingAccount?8:0;
  password.value='';
  form.elements.email.focus();
}
el('toggle-signup').onclick=()=>setAuthMode(!creatingAccount);
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const mode=event.submitter?.value==='link'?'link':creatingAccount?'signup':'signin';
  const email=form.elements.email.value.trim();
  if(mode!=='link' && !password.value){password.focus();message.textContent='Enter your password.';return;}
  if(mode==='signup' && password.value.length<8){message.textContent='Choose a password with at least eight characters.';return;}
  const buttons=Array.from(form.querySelectorAll('button'));
  buttons.forEach(button=>button.disabled=true);
  try{
    const protection=guard.options();
    if(mode==='link'){
      const {error}=await client.auth.signInWithOtp({email,options:{...protection,emailRedirectTo:redirectTo}});
      if(error) throw error;
      message.textContent='Check your inbox and open the sign-in link in this browser.';
    }else if(mode==='signup'){
      const {data,error}=await client.auth.signUp({email,password:password.value,options:{...protection,emailRedirectTo:redirectTo}});
      if(error) throw error;
      if(data.session) location.reload();
      else message.textContent='Check your inbox to confirm your account. If you already have an account, sign in.';
    }else{
      const {error}=await client.auth.signInWithPassword({email,password:password.value,options:protection});
      if(error) throw error;
      location.reload();
    }
  }catch(error){
    message.textContent=error.status===429?'Too many requests. Wait before trying again.':error.message||'Sign-in is unavailable. Try again.';
  }finally{guard.reset();buttons.forEach(button=>button.disabled=false);}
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
el('continue-guest').onclick=()=>enterGuest().catch(()=>showGate('Couldn’t open this device workspace','Download a backup if browser storage is unavailable, or try again.',false,true));
el('guest-sign-in').onclick=openSignIn;
el('review-guest').onclick=()=>{reviewGuest();menu.showModal();};
el('import-guest').onclick=importGuest;
el('export-guest').onclick=async()=>{
  const raw=await readDevice(guestKey);
  if(!raw) return;
  const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;link.download='quod-device-workspace.json';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
el('account-menu').onclick=()=>menu.showModal();
el('account-close').onclick=()=>menu.close();
menu.addEventListener('close',()=>{el('set-password').reset();el('password-status').textContent=''});
window.addEventListener('pagehide',()=>{password.value='';el('set-password').reset()});
el('sync-now').onclick=()=>sync?.sync();
el('account-export').onclick=()=>window.quodExportCurrent();
el('import-backup').onclick=()=>{menu.close();window.quodImportBackup();};
el('open-cloud').onclick=async event=>{
  if(!sync.conflict) return;
  const btn=event.currentTarget;
  btn.disabled=true;
  try{
    if(sync.busy) await sync.busy;
    const expected=sync.local;
    const row=await sync.remote.read();
    if(!row) throw Error();
    // Validate before downloading or replacing either copy.
    window.quodValidateWorkspace(row.document);
    if(!window.quodDeviceSaved() || await sync.hasLocalEdits()) window.quodExportCurrent();
    sync.closed=true;
    await sync.adopt(row,expected);
    location.reload();
  }catch{sync.closed=false;status('Could not open the cloud version. Your device copy has been kept.');}
  finally{btn.disabled=false;}
};
el('sign-out').onclick=async event=>{
  const btn=event.currentTarget;
  let signedOut=false;
  btn.disabled=true;
  try{
    if(!window.quodDeviceSaved() || !await sync.sync()){status('Sign out after syncing or resolving the other version. You can download your current workspace here.');return;}
    const savedBeforeSignout=sync.local;
    signingOut=true;sync.closed=true;
    const {error}=await client.auth.signOut({scope:'local'});
    if(error) throw error;
    signedOut=true;
    if(sync.local===savedBeforeSignout){
      await sync.store.remove(savedBeforeSignout);
      window.quodCloseRecovery?.();
      indexedDB.deleteDatabase(sync.key+'.recovery');
    }
    sessionStorage.setItem('quod.signin','1');
    invalidate();
  }catch{if(signedOut){invalidate();return}signingOut=false;sync.closed=false;status('Could not sign out. Try again when connected.');}
  finally{btn.disabled=false;}
};
if('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(()=>{});
window.addEventListener('pageshow',event=>{if(event.persisted&&!demo) location.reload();});
start().catch(()=>showGate('Couldn’t open your workspace','Connect to the internet and try again. Quod keeps saved work on this device.',false,true));
