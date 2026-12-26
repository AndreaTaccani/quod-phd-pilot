import {durability,performanceChecks} from './durability.mjs';
import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const owner=randomUUID(), other=randomUUID();
const identities=new Map(), codes=new Map(), rows=new Map();
const users=new Map([['first@example.test',{id:owner,password:'test-password',confirmed:true}],['second@example.test',{id:other,password:'test-password',confirmed:true}]]);
const requests={signup:0,password:0,otp:0,reads:0,heads:0,patches:0,deltas:0};
const history=new Map(),reports=[];
const authUser=(email,record)=>({id:record.id,email,factors:record.factors||[],app_metadata:{},user_metadata:{},aud:'authenticated',created_at:new Date().toISOString(),email_confirmed_at:record.confirmed?new Date().toISOString():undefined});
function sessionFor(email,record,aal='aal1'){
  const user=authUser(email,record);
  const encode=obj=>Buffer.from(JSON.stringify(obj)).toString('base64url');
  const token=[encode({alg:'HS256',typ:'JWT'}),encode({aal,sub:user.id,exp:Math.floor(Date.now()/1000)+3600}),encode('local-test')].join('.');
  identities.set(token,user);
  return {access_token:token,refresh_token:randomUUID(),token_type:'bearer',expires_in:3600,user};
}
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.jpg':'image/jpeg','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    const parts=[];
    for await(const part of req) parts.push(part);
    const body=parts.length?JSON.parse(Buffer.concat(parts)):null;
    function json(data,code=200){res.writeHead(code,{'Content-Type':'application/json'}).end(JSON.stringify(data));}
    if(url.pathname==='/auth/v1/settings') return json({external:{google:false},disable_signup:false});
    if(url.pathname==='/auth/v1/signup'){
      requests.signup++;
      if(body.email==='limited@example.test') return json({code:'over_email_send_rate_limit',msg:'Email limit reached'},429);
      if(body.email==='unavailable@example.test') return json({code:'unexpected_failure',msg:'Signup is temporarily unavailable'},503);
      if(!body.email?.includes('@')||body.password?.length<8) return json({code:'validation_failed',msg:'Invalid email or password'},422);
      if(users.has(body.email)) return json({...authUser(body.email,users.get(body.email)),identities:[]});
      const record={id:randomUUID(),password:body.password,confirmed:body.email==='immediate@example.test'};
      users.set(body.email,record);
      if(record.confirmed) return json(sessionFor(body.email,record));
      assert.ok(body.code_challenge);
      codes.set(body.email,{code:randomUUID(),challenge:body.code_challenge});
      return json({...authUser(body.email,record),identities:[{id:record.id,provider:'email'}]});
    }
    if(url.pathname==='/auth/v1/recover'){
      assert.ok(body.code_challenge);
      assert.equal(url.searchParams.get('redirect_to'),origin+'/app');
      if(users.has(body.email)) codes.set(body.email,{code:randomUUID(),challenge:body.code_challenge});
      return json({});
    }
    if(url.pathname==='/auth/v1/otp'){
      requests.otp++;
      assert.ok(body.code_challenge);
      if(!users.has(body.email)) users.set(body.email,{id:randomUUID(),password:'test-password',confirmed:true});
      codes.set(body.email,{code:randomUUID(),challenge:body.code_challenge});return json({});
    }
    if(url.pathname==='/auth/v1/verify'){
      const record=users.get(body.email);
      if(!record||!codes.has(body.email)||body.token!=='12345678'||!['signup','recovery','email'].includes(body.type))return json({msg:'Bad code'},403);
      record.confirmed=true;
      codes.delete(body.email);
      return json(sessionFor(body.email,record));
    }
    if(url.pathname==='/auth/v1/token'){
      if(url.searchParams.get('grant_type')==='password'){
        requests.password++;
        const record=users.get(body.email);
        if(!record||record.password!==body.password) return json({code:'invalid_credentials',msg:'Invalid login credentials'},400);
        if(!record.confirmed) return json({code:'email_not_confirmed',msg:'Email not confirmed'},400);
        return json(sessionFor(body.email,record));
      }
      const match=[...codes].find(([,v])=>v.code===body.auth_code);
      if(!match||createHash('sha256').update(body.code_verifier||'').digest('base64url')!==match[1].challenge) return json({code:'flow_state_not_found',msg:'This confirmation link has expired'},400);
      const [email]=match; codes.delete(email);
      const record=users.get(email);record.confirmed=true;
      return json(sessionFor(email,record));
    }
    if(url.pathname.startsWith('/auth/')||url.pathname.startsWith('/rest/')){
      const user=identities.get(req.headers.authorization?.replace(/^Bearer /,''));
      if(!user) return json({},401);
      const record=users.get(user.email);
      if(url.pathname==='/auth/v1/user' && req.method==='PUT'){
        if(!body.password||body.password.length<8)return json({msg:'Weak password'},422);
        record.password=body.password;
      }
      if(url.pathname==='/auth/v1/user') return json(authUser(user.email,record));
      if(url.pathname==='/auth/v1/factors'){
        const id=randomUUID();
        record.factors=[{id,factor_type:'totp',status:'unverified',friendly_name:'Quod'}];
        return json({id,type:'totp',totp:{qr_code:'<svg xmlns="http://www.w3.org/2000/svg"></svg>'}});
      }
      if(url.pathname.endsWith('/challenge'))return json({id:randomUUID(),type:'totp',expires_at:Math.round(Date.now()/1000)+60});
      if(url.pathname.endsWith('/verify')){
        if(body.code!=='123456')return json({msg:'Wrong example code'},400);
        record.factors[0].status='verified';
        return json(sessionFor(user.email,record,'aal2'));
      }
      if(url.pathname==='/auth/v1/logout') return json({});
      if(url.pathname==='/rest/v1/rpc/quod_signal'){reports.push(body);return json(null)}
      const row=rows.get(user.id);
      if(url.pathname==='/rest/v1/quod_workspace_versions'){
        const versions=history.get(user.id)||[];
        if(url.searchParams.get('revision'))return json(versions.find(v=>v.revision===Number(url.searchParams.get('revision').slice(3))));
        return json(versions.map(({revision,saved_at})=>({revision,saved_at})).reverse());
      }
      if(req.method==='GET'){
        if(url.searchParams.get('select')==='revision'){requests.heads++;return json(row?[{revision:row.revision}]:[])}
        requests.reads++;return json(row?[row]:[]);
      }
      if(url.pathname.endsWith('/quod_workspace_changes')){
        requests.deltas++;
        const old=(history.get(user.id)||[]).find(x=>x.revision===body.since_revision);
        if(!old)return json(null);
        const before=JSON.parse(old.document),after=JSON.parse(row.document);
        return json({revision:row.revision,fields:Object.fromEntries(Object.entries(after).filter(([k,v])=>JSON.stringify(before[k])!==JSON.stringify(v))),removed:[]});
      }
      if(body.account_id!==user.id) return json({},403);
      if((row?.revision||0)!==body.expected_revision) return json(null);
      if(body.changes){
        requests.patches++;
        const doc={...JSON.parse(row.document),...body.changes.fields};
        for(const [key,edits] of Object.entries(body.changes.records)){
          const map=new Map([...doc[key],...edits.changed].map(r=>[r.id,r]));
          doc[key]=(edits.order||doc[key].map(r=>r.id)).map(id=>map.get(id));
        }
        body.contents=JSON.stringify(doc);
      }
      if(row)history.set(user.id,[...(history.get(user.id)||[]),{...row,saved_at:new Date().toISOString()}]);
      const next={revision:body.expected_revision+1,document:body.contents};
      rows.set(user.id,next);return json(next.revision);
    }
    if(url.pathname==='/app.html'){
      res.writeHead(308,{Location:'/app'+url.search}).end();return;
    }
    const file=resolve('dist','.'+(url.pathname==='/'?'/index.html':url.pathname==='/app'?'/app.html':url.pathname));
    const data=await readFile(file);
    res.writeHead(200,{'Content-Type':types[extname(file)]||'text/plain','Content-Security-Policy':policy}).end(data);
  }catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let browser,policy;
try{
  execFileSync(process.execPath,['accounts/build.mjs'],{env:{...process.env,SUPABASE_URL:origin,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_localtest'}});
  policy=(await readFile('dist/_headers','utf8')).match(/Content-Security-Policy: (.+)/)[1];
  const executablePath=process.env.CHROME_PATH || (process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':undefined);
  browser=await chromium.launch({executablePath});
  await durability(browser,origin);
  await performanceChecks(browser,origin);
  async function login(page,email){
    await page.goto(origin+'/app.html?signin=1');
    await page.getByLabel('Email address').fill(email);
    await page.getByText('Send sign-in link',{exact:true}).click();
    await page.getByText(/Check your inbox/).waitFor();
    await page.goto(origin+'/app.html?code='+codes.get(email).code);
    await page.locator('#account-menu').waitFor();
    if(await page.locator('#account-dialog').isVisible()) await page.locator('#account-close').click();
  }
  const a=await browser.newContext(), b=await browser.newContext(), p=await a.newPage(), q=await b.newPage();
  const errors=[];
  for(const page of [p,q]) page.on('pageerror',e=>errors.push(e.message));
  await login(p,'first@example.test');
  const backup=await p.evaluate(()=>{const s=blank();s.projects.push({id:'paper',title:'Private paper'});s.milestones.push({id:'cloud-milestone',title:'Account milestone',project:'paper',status:'Planned'});return JSON.stringify(s);});
  await p.locator('#account-menu').click();
  assert.deepEqual(reports,[]);
  await p.locator('#metrics summary').click();
  const consent=p.locator('#metrics input');
  assert.equal(await consent.isChecked(),false);
  const report=async action=>{
    const awaited=p.waitForResponse(r=>r.url().endsWith('/rpc/quod_signal'));
    await action();await awaited;
  };
  await report(()=>consent.check());
  await report(()=>p.evaluate(()=>window.dispatchEvent(new ErrorEvent('error',{message:'never send private text'}))));
  await report(()=>consent.uncheck());
  assert.deepEqual(reports,[{signal:'open'},{signal:'runtime'},{signal:'forget'}]);
  await p.locator('#metrics summary').click();
  await p.locator('#import-backup').click();
  await p.locator('#modal input[type=file]').setInputFiles({name:'pilot.json',mimeType:'application/json',buffer:Buffer.from(backup)});
  await p.locator('#modal button[type=submit]').click();
  await p.locator('[data-action=restore-confirm]').click();
  await p.waitForFunction(()=>document.querySelector('#sync-status').textContent==='Saved to your account');
  assert.equal(JSON.parse(rows.get(owner).document).projects[0].title,'Private paper');
  const initialReads=requests.reads,initialHeads=requests.heads;
  await p.locator('#account-menu').click();
  await p.locator('#sync-now').click();
  await p.waitForFunction(()=>document.querySelector('#sync-status').textContent==='Saved to your account');
  assert.ok(requests.heads>initialHeads);assert.equal(requests.reads,initialReads);
  await p.locator('#account-close').click();
  await login(q,'first@example.test');
  assert.equal(await q.evaluate(()=>state.projects[0].title),'Private paper');
  await p.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await a.setOffline(true);
  await p.reload();
  await p.locator('#account-menu').waitFor();
  await p.evaluate(()=>{state.projects[0].title='Offline research';commit();});
  await q.evaluate(()=>{state.projects[0].title='New cloud research';commit();});
  await q.waitForFunction(()=>document.querySelector('#sync-status').textContent==='Saved to your account');
  await a.setOffline(false);
  await p.waitForFunction(()=>document.querySelector('#sync-status').textContent.includes('Another device'));
  assert.equal(await p.evaluate(()=>state.projects[0].title),'Offline research');
  assert.equal(JSON.parse(rows.get(owner).document).projects[0].title,'New cloud research');
  await p.locator('#account-menu').click();
  const file=p.waitForEvent('download');
  await p.locator('#open-cloud').click();
  const downloaded=await file;
  assert.equal(JSON.parse(await readFile(await downloaded.path(),'utf8')).projects[0].title,'Offline research');
  await p.waitForFunction(()=>typeof state!=='undefined' && state.projects[0]?.title==='New cloud research');
  await a.setOffline(true);
  await p.evaluate(()=>{state.projects[0].title='Second offline draft';commit();});
  await p.reload();
  await p.locator('#account-menu').waitFor();
  assert.equal(await p.evaluate(()=>state.projects[0].title),'Second offline draft');
  await a.setOffline(false);
  await p.waitForFunction(()=>document.querySelector('#sync-status').textContent==='Saved to your account');
  assert.equal(JSON.parse(rows.get(owner).document).projects[0].title,'Second offline draft');
  await q.reload();
  await q.locator('#account-menu').waitFor();
  assert.equal(await q.evaluate(()=>state.projects[0].title),'Second offline draft');
  assert.ok(requests.patches>0);assert.ok(requests.deltas>0);
  await q.locator('#account-menu').click();
  await q.locator('#cloud-history summary').click();
  await q.locator('#cloud-version option').first().waitFor({state:'attached'});
  await q.locator('#review-version').click();
  await q.locator('[data-action=restore-confirm]').waitFor();
  await q.keyboard.press('Escape');
  assert.equal(await q.evaluate(()=>state.projects[0].title),'Second offline draft');
  const duplicate=await a.newPage();
  await duplicate.goto(origin+'/app');
  await duplicate.getByText('Quod is open in another tab',{exact:true}).waitFor();
  await duplicate.close();
  await p.locator('#account-menu').click();
  await p.locator('#sign-out').click();
  await p.getByLabel('Email address').waitFor();
  await login(p,'second@example.test');
  assert.equal(await p.evaluate(()=>state.projects.length),0);

  // Anonymous work must survive reload and account creation without entering a cloud account.
  const guestContext=await browser.newContext(), guestPage=await guestContext.newPage();
  guestPage.on('pageerror',e=>errors.push(e.message));
  await guestPage.goto(origin+'/app');
  await guestPage.waitForFunction(()=>window.quodAccount?.guest===true && typeof state!=='undefined' && !checkingRecovery);
  assert.equal(await guestPage.locator('#account-gate').isVisible(),false);
  assert.equal(await guestPage.evaluate(()=>state.projects.length),0);
  await guestPage.evaluate(()=>{
    state.projects.push({id:'paper',title:'Guest paper',sections:[{id:'guest-section',project:'paper',title:'Proof'}]});
    state.milestones.push({id:'guest-milestone',title:'Finish proof',project:'paper',status:'Planned'});
    state.tasks.push({id:'guest-task',title:'Check the induction step',project:'paper',section:'guest-section',milestone:'guest-milestone',role:'Research',status:'Next',minutes:30});
    state.reading.push({id:'guest-reference',title:'Guest reference',stage:'Synthesized',reviewMilestone:'guest-milestone',recallNote:'guest-note',readLog:'guest-log'});
    state.notes.push({id:'guest-note',title:'A useful argument',body:'The argument is local.',paper:'guest-reference',milestone:'guest-milestone'});
    state.logs.push({id:'guest-log',title:'Guest reference',kind:'Reading',paper:'guest-reference',date:today(),created:Date.now()});
    state.settings.researchStage='mid';
    state.projects[0].weeklyObjectives={'2030-01-07':'Test the base case'};
    state.tasks[0].sourceOutcome='obstruction';
    state.logs.push({id:'obstruction',title:'Failed induction',kind:'Learning',researchOutcome:'Obstruction',project:'paper',outcomeTask:'guest-task',date:today()});
    state.events.push({id:'academic',title:'Conference',status:'Registered',projects:['paper'],reading:['guest-reference']},
      {id:'hidden',title:'Other event',status:'Declined',removedLinks:{tasks:[],tasksPositions:[],pipelinePositions:[0],
        pipeline:[{id:'support',kind:'Grant',title:'Bursary',status:'Closed',allocations:[{event:'hidden'}],steps:[{task:'hidden-task'}],
          removedFunding:{status:'Identified',tasksPositions:[0],tasks:[{id:'hidden-task',title:'Request support',academicId:'support'}]}}]}});
    state.pipeline.push({id:'funding',title:'Travel',kind:'Grant',allocations:[{event:'academic'}],steps:[{task:'guest-task',stepProject:'paper'}]});
    state.support.captures.push({id:'guest-idea',title:'A new idea',date:today(),created:Date.now(),archived:true,task:'guest-task'});
    if(state.calendar) state.calendar.events.push({id:'guest-event',uid:'guest-event-uid',title:'Guest seminar',start:Date.now()+3600000,end:Date.now()+7200000,allDay:false,source:'import'});
    commit();
  });
  await guestPage.reload();
  await guestPage.waitForFunction(()=>window.quodAccount?.guest===true && typeof state!=='undefined' && !checkingRecovery);
  assert.equal(await guestPage.evaluate(()=>state.projects[0].title),'Guest paper');
  await guestPage.evaluate(async()=>{await navigator.serviceWorker.ready;});
  if(!await guestPage.evaluate(()=>!!navigator.serviceWorker.controller)) await guestPage.reload();
  await guestPage.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await guestContext.setOffline(true);
  await guestPage.reload();
  await guestPage.waitForFunction(()=>window.quodAccount?.guest===true && typeof state!=='undefined' && !checkingRecovery);
  assert.equal(await guestPage.evaluate(()=>state.projects[0].title),'Guest paper','Guest work must reopen offline');
  await guestContext.setOffline(false);
  await guestPage.locator('#account-menu').click();
  const guestDownload=guestPage.waitForEvent('download');
  await guestPage.locator('#account-export').click();
  assert.equal(JSON.parse(await readFile(await (await guestDownload).path(),'utf8')).projects[0].title,'Guest paper');
  await guestPage.locator('#guest-sign-in').click();
  await guestPage.locator('#continue-guest').click();
  assert.equal(await guestPage.evaluate(()=>state.projects[0].title),'Guest paper','Cancelling sign-in must return to the same guest workspace');
  await guestPage.reload();
  await guestPage.waitForFunction(()=>window.quodAccount?.guest===true && typeof state!=='undefined' && !checkingRecovery);
  await guestPage.locator('#account-menu').click();
  await guestPage.locator('#guest-sign-in').click();
  await guestPage.locator('#toggle-signup').click();
  const guestBefore=await guestPage.evaluate(async()=>(await import('/device.js')).readDevice('quod.guest.v1'));
  await guestPage.getByLabel('Email address').fill('signup@example.test');
  await guestPage.locator('#email-form input[name=password]').fill('short');
  const beforeValidation=requests.signup;
  await guestPage.locator('#email-submit').click();
  assert.equal(requests.signup,beforeValidation,'A short password must not reach signup');
  await guestPage.getByLabel('Email address').fill('invalid-email');
  await guestPage.locator('#email-form input[name=password]').fill('test-password');
  await guestPage.locator('#email-submit').click();
  assert.equal(requests.signup,beforeValidation,'An invalid email must not reach signup');
  await guestPage.getByLabel('Email address').fill('signup@example.test');
  await guestPage.locator('#email-submit').click();
  await guestPage.getByText('Check your inbox to confirm your account. If you already have an account, sign in.',{exact:true}).waitFor();
  assert.equal(await guestPage.evaluate(async()=>(await import('/device.js')).readDevice('quod.guest.v1')),guestBefore,'Signup must keep the original guest workspace');
  const newOwner=users.get('signup@example.test').id;
  assert.equal(rows.has(newOwner),false,'Unconfirmed signup must not create cloud work');
  await guestPage.goto(origin+'/app?code='+codes.get('signup@example.test').code);
  await guestPage.waitForFunction(()=>window.quodAccount && !window.quodAccount.guest && typeof state!=='undefined');
  await guestPage.locator('#guest-transfer').waitFor();
  assert.equal(await guestPage.evaluate(()=>state.projects.length),0,'Confirmation must not silently import guest data');
  await guestContext.setOffline(true);
  await guestPage.locator('#import-guest').click();
  await guestPage.waitForFunction(()=>state.projects.length===1 && document.querySelector('#import-guest').disabled===false);
  assert.notEqual(await guestPage.evaluate(async()=>(await import('/device.js')).readDevice('quod.guest.v1')),null,'The guest source must remain until cloud saving succeeds');
  await guestPage.locator('#import-guest').click();
  assert.equal(await guestPage.evaluate(()=>state.projects.length),1,'Retrying an offline transfer must not duplicate records');
  await guestPage.reload();
  await guestPage.waitForFunction(()=>typeof state!=='undefined' && state.projects[0]?.title==='Guest paper');
  assert.notEqual(await guestPage.evaluate(async()=>(await import('/device.js')).readDevice('quod.guest.v1')),null);
  await guestContext.setOffline(false);
  await guestPage.waitForFunction(()=>document.querySelector('#guest-transfer').hidden && document.querySelector('#sync-status').textContent==='Saved to your account');
  assert.equal(await guestPage.evaluate(async()=>(await import('/device.js')).readDevice('quod.guest.v1')),null);
  const imported=JSON.parse(rows.get(newOwner).document);
  assert.equal(imported.projects[0].title,'Guest paper');
  assert.equal(imported.settings.researchStage,'mid');
  assert.equal(imported.projects[0].weeklyObjectives['2030-01-07'],'Test the base case');
  assert.equal(imported.tasks[0].sourceOutcome,imported.logs[1].id);
  assert.equal(imported.logs[1].outcomeTask,imported.tasks[0].id);
  assert.equal(imported.logs[1].project,imported.projects[0].id);
  assert.equal(imported.events[0].status,'Registered');
  assert.equal(imported.events[0].projects[0],imported.projects[0].id);
  assert.equal(imported.events[0].reading[0],imported.reading[0].id);
  assert.equal(imported.pipeline[0].allocations[0].event,imported.events[0].id);
  assert.equal(imported.pipeline[0].steps[0].task,imported.tasks[0].id);
  assert.equal(imported.pipeline[0].steps[0].stepProject,imported.projects[0].id);
  const hidden=imported.events[1].removedLinks.pipeline[0];
  assert.equal(hidden.allocations[0].event,imported.events[1].id);
  assert.equal(hidden.removedFunding.tasks[0].academicId,hidden.id);
  assert.equal(hidden.steps[0].task,hidden.removedFunding.tasks[0].id);
  assert.equal(imported.tasks[0].project,imported.projects[0].id);
  assert.equal(imported.tasks[0].section,imported.projects[0].sections[0].id);
  assert.equal(imported.projects[0].sections[0].project,imported.projects[0].id);
  assert.equal(imported.tasks[0].milestone,imported.milestones[0].id);
  assert.equal(imported.reading[0].reviewMilestone,imported.milestones[0].id);
  assert.equal(imported.reading[0].recallNote,imported.notes[0].id);
  assert.equal(imported.reading[0].readLog,imported.logs[0].id);
  assert.equal(imported.notes[0].paper,imported.reading[0].id);
  assert.equal(imported.logs[0].paper,imported.reading[0].id);
  assert.equal(imported.support.captures[0].title,'A new idea');
  assert.equal(imported.support.captures[0].task,imported.tasks[0].id);
  if(imported.calendar) assert.equal(imported.calendar.events[0].title,'Guest seminar');
  assert.notEqual(imported.projects[0].id,'paper');
  if(await guestPage.locator('#account-dialog').isVisible()) await guestPage.locator('#account-close').click();
  await guestPage.locator('#account-menu').click();
  await guestPage.locator('#sign-out').click();
  await guestPage.getByLabel('Email address').waitFor();
  await guestPage.getByLabel('Email address').fill('signup@example.test');
  await guestPage.locator('#email-form input[name=password]').fill('wrong-password');
  await guestPage.locator('#email-submit').click();
  await guestPage.getByText('Invalid login credentials',{exact:true}).waitFor();
  await guestPage.locator('#email-form input[name=password]').fill('test-password');
  await guestPage.locator('#email-submit').click();
  await guestPage.waitForFunction(()=>typeof state!=='undefined' && state.projects[0]?.title==='Guest paper');

  // Duplicate signup and service failures keep local work and re-enable the form.
  const failureContext=await browser.newContext(), failurePage=await failureContext.newPage();
  failurePage.on('pageerror',e=>errors.push(e.message));
  await failurePage.goto(origin+'/app');
  await failurePage.waitForFunction(()=>window.quodAccount?.guest===true && typeof state!=='undefined' && !checkingRecovery);
  await failurePage.evaluate(()=>{
    state.projects.push({id:'paper',title:'Another guest project'});
    state.tasks.push({id:'dangling-task',title:'Disconnected guest task',project:'missing-project',milestone:'cloud-milestone',role:'Research',status:'Next',minutes:30});
    commit();
  });
  const failureGuest=await failurePage.evaluate(async()=>(await import('/device.js')).readDevice('quod.guest.v1'));
  await failurePage.locator('#account-menu').click();
  await failurePage.locator('#guest-sign-in').click();
  await failurePage.locator('#toggle-signup').click();
  await failurePage.getByLabel('Email address').fill('first@example.test');
  await failurePage.locator('#email-form input[name=password]').fill('test-password');
  await failurePage.locator('#email-submit').click();
  await failurePage.getByText('Check your inbox to confirm your account. If you already have an account, sign in.',{exact:true}).waitFor();
  assert.equal(await failurePage.locator('#account-gate').isVisible(),true);
  assert.equal(await failurePage.evaluate(async()=>(await import('/device.js')).readDevice('quod.guest.v1')),failureGuest);
  for(const [email,message] of [['limited@example.test','Too many requests. Wait before trying again.'],['unavailable@example.test','Signup is temporarily unavailable']]){
    await failurePage.getByLabel('Email address').fill(email);
    await failurePage.locator('#email-submit').click();
    await failurePage.getByText(message,{exact:true}).waitFor();
    assert.equal(await failurePage.locator('#email-submit').isEnabled(),true);
    assert.equal(await failurePage.evaluate(async()=>(await import('/device.js')).readDevice('quod.guest.v1')),failureGuest);
  }
  await failurePage.locator('#toggle-signup').click();
  await failurePage.getByLabel('Email address').fill('first@example.test');
  await failurePage.locator('#email-form input[name=password]').fill('test-password');
  await failurePage.locator('#email-submit').click();
  await failurePage.waitForFunction(()=>typeof state!=='undefined' && state.projects[0]?.title==='Second offline draft');
  await failurePage.locator('#guest-transfer').waitFor();
  const priorCloud=JSON.parse(rows.get(owner).document);
  assert.equal(priorCloud.projects.length,1);
  await failurePage.locator('#import-guest').click();
  await failurePage.waitForFunction(()=>document.querySelector('#guest-transfer').hidden && document.querySelector('#sync-status').textContent==='Saved to your account');
  assert.equal(await failurePage.evaluate(async()=>(await import('/device.js')).readDevice('quod.guest.v1')),null);
  const merged=JSON.parse(rows.get(owner).document);
  assert.equal(merged.projects.length,2);
  assert.equal(merged.projects.find(project=>project.id==='paper').title,'Second offline draft','Guest import must not replace the existing account project');
  assert.equal(merged.projects.find(project=>project.id!=='paper').title,'Another guest project');
  assert.equal(merged.tasks.find(task=>task.title==='Disconnected guest task').project,'');
  assert.equal(merged.tasks.find(task=>task.title==='Disconnected guest task').milestone,'','A dangling guest link must not attach to an account-only milestone');
  assert.equal(merged.milestones.find(milestone=>milestone.id==='cloud-milestone').title,'Account milestone');
  await failurePage.locator('#account-close').click();
  await failurePage.locator('#account-menu').click();
  await failurePage.locator('#sign-out').click();
  await failurePage.getByLabel('Email address').waitFor();
  await failurePage.locator('#continue-guest').click();
  await failurePage.waitForFunction(()=>window.quodAccount?.guest===true && typeof state!=='undefined' && !checkingRecovery);
  assert.equal(await failurePage.evaluate(()=>state.projects.length),0,'Signed-out account work must never appear in guest mode');

  // Providers that issue a session at signup enter the account without an email callback.
  const immediateContext=await browser.newContext(), immediatePage=await immediateContext.newPage();
  immediatePage.on('pageerror',e=>errors.push(e.message));
  await immediatePage.goto(origin+'/app?signin=1');
  await immediatePage.locator('#toggle-signup').click();
  await immediatePage.getByLabel('Email address').fill('immediate@example.test');
  await immediatePage.locator('#email-form input[name=password]').fill('test-password');
  await immediatePage.locator('#email-submit').click();
  await immediatePage.waitForFunction(()=>window.quodAccount && !window.quodAccount.guest && typeof state!=='undefined');
  assert.equal(await immediatePage.locator('#account-email').textContent(),'immediate@example.test');
  await immediatePage.locator('#account-menu').click();
  await immediatePage.locator('#two-factor summary').click();
  await immediatePage.locator('#manage-factor').click();
  await immediatePage.locator('#setup-factor input').fill('123456');
  await immediatePage.locator('#setup-factor button').click();
  await immediatePage.getByText('Two-step sign-in is on.',{exact:true}).waitFor();
  await immediatePage.locator('#sign-out').click();
  await immediatePage.getByLabel('Email address').fill('immediate@example.test');
  await immediatePage.locator('#email-form input[name=password]').fill('test-password');
  await immediatePage.locator('#email-submit').click();
  await immediatePage.locator('#verify-login input').fill('000000');
  await immediatePage.locator('#verify-login button[type=submit]').click();
  await immediatePage.getByText(/Could not verify the code/).waitFor();
  assert.equal(await immediatePage.locator('#workspace main').count(),0);
  await immediatePage.locator('#verify-login input').fill('123456');
  await immediatePage.locator('#verify-login button[type=submit]').click();
  await immediatePage.locator('#account-menu').waitFor();
  for(const type of ['signup','recovery','email']){
    const byCode=await browser.newPage();
    byCode.setDefaultTimeout(7500);
    byCode.on('pageerror',e=>errors.push(e.message));
    await byCode.goto(origin+'/app?signin=1');
    await byCode.getByLabel('Email address').fill('code@example.test');
    if(type==='signup'){
      await byCode.locator('#toggle-signup').click();
      await byCode.locator('#email-form input[name=password]').fill('fixture-code-test');
    }
    await byCode.locator(type==='signup'?'#email-submit':type==='recovery'?'#forgot-password':'#email-link').click();
    await byCode.locator('#email-code input').fill('11111111');
    await byCode.locator('#email-code button[type=submit]').click();
    await byCode.getByText(/could not be verified/).waitFor();
    await byCode.locator('#email-code input').fill('12345678');
    await byCode.locator('#email-code button[type=submit]').click();
    await byCode.locator('#account-menu').waitFor();
    if(type==='recovery')await byCode.locator('#set-password input').waitFor();
    else assert.equal(await byCode.locator('#account-dialog').isVisible(),false);
    await byCode.close();
  }
  // Recovery must not skip the authenticator, alter a workspace or reuse a link.
  const recovered=await browser.newPage();
  recovered.setDefaultTimeout(7500);
  recovered.on('pageerror',e=>errors.push(e.message));
  await recovered.goto(origin+'/app?signin=1');
  const account='immediate@example.test',previous=rows.get(users.get(account).id)?.document;
  await recovered.getByLabel('Email address').fill(account);
  await recovered.locator('#forgot-password').click();
  await recovered.getByText(/matching account/).waitFor();
  const link=origin+'/app?code='+codes.get(account).code;
  await recovered.goto(link);
  await recovered.locator('#verify-login input').fill('123456');
  assert.equal(await recovered.locator('#account-dialog').isVisible(),false);
  await recovered.locator('#verify-login button[type=submit]').click();
  await recovered.locator('#set-password input').fill('replaced-for-fixture');
  assert.equal(recovered.url(),origin+'/app');
  await recovered.locator('#set-password button').click();
  await recovered.getByText(/Password saved/).waitFor();
  assert.equal(users.get(account).password,'replaced-for-fixture');
  assert.equal(rows.get(users.get(account).id)?.document,previous);
  await recovered.locator('#delete-account summary').click();
  assert.match(await recovered.locator('#delete-account a').first().getAttribute('href'),/^mailto:privacy@usequod.com/);
  const replay=await browser.newPage();
  await replay.goto(link);
  await replay.getByText(/link could not be opened/).waitFor({timeout:5000});
  assert.equal(await replay.locator('#account-menu').isVisible(),false);
  console.log('Recovery passed, including MFA, expired link handling, new password, and non-destructive deletion request.');
  assert.deepEqual(errors,[]);
  console.log('Local auth fixture passed: guest persistence, explicit additive transfer with linked records, password signup/confirmation, immediate signup, duplicate accounts, validation/errors, existing workspace preservation, email links, backup import, cross-device saves, offline reload, conflict recovery, and account isolation. Real email delivery and production authentication were not exercised.');
}finally{await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
