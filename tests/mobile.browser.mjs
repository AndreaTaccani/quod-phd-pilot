import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {extname} from 'node:path';
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright-core';

const server=createServer(async(req,res)=>{
  const u=new URL(req.url,'http://localhost');
  if(u.pathname==='/auth/v1/settings')return res.writeHead(200,{'Content-Type':'application/json'}).end('{"external":{"google":false}}');
  if(/^\/(app|index|privacy|welcome)\.html$/.test(u.pathname))return res.writeHead(308,{Location:u.pathname.replace(/(index)?\.html$/,'')+u.search}).end();
  const file=({'/':'/index.html','/app':'/app.html','/privacy':'/privacy.html','/welcome':'/welcome.html'})[u.pathname]||u.pathname;
  const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg'};
  try{
    const body=await readFile('dist'+file);
    res.writeHead(200,{'Content-Type':mime[extname(file)]||'text/plain','Content-Security-Policy':policy}).end(body);
  }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const policyBuild={...process.env,QUOD_PROVIDER_ADDRESS:'Example 1, 12345 Test <script>bad()</script> & Co',SUPABASE_URL:origin,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_localtest'};
let policy,browser;
try{
  execFileSync(process.execPath,['accounts/build.mjs'],{env:policyBuild});
  policy=(await readFile('dist/_headers','utf8')).match(/Content-Security-Policy: (.+)/)[1];
  const manifest=JSON.parse(await readFile('dist/manifest.webmanifest','utf8'));
  assert.equal(manifest.id,'./');assert.equal(manifest.start_url,'./app');assert.equal(manifest.display,'standalone');
  const useWebKit=process.env.QUOD_WEBKIT==='1';
  const engine=useWebKit?(process.env.WEBKIT_MODULE?(await import(process.env.WEBKIT_MODULE)).webkit:webkit):chromium;
  browser=await engine.launch({executablePath:useWebKit?process.env.WEBKIT_PATH:process.env.CHROME_PATH});
  for(const [width,height] of [[320,568],[390,844],[844,390],[1440,940]]){
    const context=await browser.newContext({viewport:{width,height},isMobile:width<1000,hasTouch:width<1000});
    const p=await context.newPage(),errors=[];
    p.setDefaultTimeout(9500);
    p.on('pageerror',e=>errors.push(e.message));
    const fits=async label=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' overflows at '+width);
    const shot=async label=>{if(process.env.QA_SHOTS)await p.screenshot({path:process.env.QA_SHOTS+label+width+'.png'})};
    await p.goto(origin);
    await fits('landing');await shot('landing');
    await p.locator('article summary').click();await fits('example');
    await p.locator('footer a[href$="#provider"]').click();
    assert.match(await p.locator('#service-address').innerText(),/<script>bad/);
    assert.equal(await p.locator('article script').count(),0);
    await fits('privacy');
    await p.goto(origin+'/app?signin=1');
    await p.locator('#email-submit').waitFor();
    await fits('sign-in');await shot('auth');
    await p.locator('#toggle-signup').click();
    assert.equal(await p.locator('#forgot-password').isVisible(),false);
    await p.locator('#continue-guest').click();
    const example=p.locator('[data-action="try-task"]');
    await example.waitFor();await fits('first run');await shot('guest');
    const task=p.locator('.quick-entry input[name=idea]');
    await example.click();
    assert.equal(await p.evaluate(()=>state.tasks.length),0);
    assert.match(await task.inputValue(),/25 minutes/);
    await task.fill('Read the next lemma for 20 minutes');await example.click();
    assert.match(await task.inputValue(),/next lemma/);
    await p.locator('.quick-entry [value=add]').click();
    await p.waitForFunction(()=>state.tasks.length===1);
    await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
    assert.equal(await p.evaluate(()=>!!document.querySelector('link[rel=apple-touch-icon]')),true);
    if(!useWebKit){
      const cdp=await context.newCDPSession(p);
      const data=await cdp.send('Page.getAppManifest');
      assert.deepEqual(data.errors,[]);
      const checks=await cdp.send('Page.getInstallabilityErrors');
      assert.deepEqual(checks.installabilityErrors,[]);
    }
    if(await p.locator('.menu-toggle').isVisible())await p.locator('.menu-toggle').click();
    await p.locator('#account-menu').click();
    await p.locator('#install-info summary').click();
    assert.equal(await p.locator('#delete-account').isVisible(),false);
    await fits('account');await shot('install');
    assert.match(await p.locator('#offline-state').textContent(),/cached/);
    await p.locator('#account-close').click();
    await context.setOffline(true);
    await p.goto(origin+'/app');
    await p.waitForFunction(()=>typeof state!=='undefined'&&state.tasks.length===1);
    await task.fill('Offline draft for 15 minutes');
    await p.locator('.quick-entry [value=add]').click();
    await p.waitForFunction(()=>state.tasks.length===2);
    await p.reload();
    await p.waitForFunction(()=>typeof state!=='undefined'&&state.tasks.length===2);
    assert.match(await p.evaluate(()=>state.tasks.at(-1).title),/Offline draft/);
    await p.locator('.topbar [data-action=quick-task]').click();
    const modal=p.locator('#modal'),input=name=>modal.locator('[name="'+name+'"]');
    await input('idea').fill('Meet with colleague today for 25 minutes');
    await input('quickKind').selectOption({label:'Meeting'});
    await input('quickStart').fill('11:30');
    await input('attendees').fill('Alex');
    await fits('meeting');
    assert.ok(await modal.evaluate(d=>d.scrollWidth<=d.clientWidth+1),'meeting dialog overflows at '+width);
    await shot('meeting');
    await modal.getByRole('button',{name:'Add meeting',exact:true}).click();
    await p.waitForFunction(()=>state.tasks.length===3);
    await p.reload();
    await p.waitForFunction(()=>typeof state!=='undefined'&&state.tasks.length===3);
    const saved=await p.evaluate(()=>{
      const m=state.tasks.find(t=>t.role==='Meeting');
      const items=QuodCalendar.collectItems(state,{from:today(),to:fromToday(1)});
      return [m.attendees,m.startTime,m.minutes,items.filter(e=>e.kind==='Meeting'&&e.recordId===m.id).length];
    });
    assert.deepEqual(saved,['Alex','11:30',25,1]);
    await fits('today with a meeting');await shot('day');
    assert.equal(await p.evaluate(async()=>{for(const key of await caches.keys())for(const req of await(await caches.open(key)).keys())if(/\/auth\/|\/rest\/|\?code=/.test(req.url))return true;return false}),false);
    await p.goto(origin+'/privacy');await p.locator('#provider').waitFor();
    await context.setOffline(false);
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,height,'passed');
    await context.close();
  }
}finally{await browser?.close();server.closeAllConnections();server.close();}
