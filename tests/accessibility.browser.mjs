import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'..');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost'),file=resolve(root,'.'+url.pathname);
    if(!file.startsWith(root+sep)){res.writeHead(403).end();return;}
    res.writeHead(200,{'Content-Type':mime[extname(file)]||'text/plain'}).end(await readFile(file));
  }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
let browser,completed=0;
const errors=[],widths=[320,390,768,1024,1440];
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  const context=await browser.newContext({timezoneId:'UTC',reducedMotion:'reduce',serviceWorkers:'block'});
  const page=await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.install({time:new Date('2026-12-07T09:00:00Z')});
  await page.goto(origin+'/app.html');
  await page.waitForFunction(()=>typeof state!=='undefined'&&!checkingRecovery);
  for(let seed=1;seed<=100;seed++){
    const width=widths[(seed-1)%widths.length];
    await page.setViewportSize({width,height:844});
    await page.evaluate(()=>{state=blank();state.settings.weekends=false;go('today');commit();});
    await page.locator('#main h1').focus();
    await page.keyboard.press('c');
    const modal=page.locator('#modal'),idea=modal.locator('[name=idea]');
    await idea.waitFor();
    assert.equal(await page.evaluate(()=>document.activeElement.name),'idea','seed '+seed+' dialog focus');
    assert.equal(await idea.evaluate(el=>!!document.getElementById(el.getAttribute('aria-describedby'))),true);
    const title='Read section '+seed;
    await idea.fill(title);
    await modal.getByRole('button',{name:'Add task',exact:true}).focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>state.tasks.length===1&&!modal.open);
    const completion=page.getByRole('button',{name:'Done: '+title,exact:true});
    const rect=await completion.boundingBox();
    assert.ok(rect.width>=44&&rect.height>=44,'seed '+seed+' target size');
    await completion.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>state.tasks[0].status==='Done');
    assert.equal(await page.evaluate(()=>document.activeElement!==document.body),true,'seed '+seed+' completion focus');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'seed '+seed+' page overflow');
    if(width<=690){
      await page.getByRole('button',{name:'Toggle menu',exact:true}).click();
      assert.equal(await page.evaluate(()=>document.querySelector('#main').inert),true);
      assert.equal(await page.evaluate(()=>!!document.activeElement.closest('.sidebar')),true);
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(()=>document.querySelector('#main').inert),false);
    }
    completed++;
  }
  await page.setViewportSize({width:1024,height:844});
  await page.evaluate(()=>go('settings'));
  const shortcut=page.getByLabel('Enable C as a keyboard shortcut to add a task');
  await shortcut.uncheck();
  await page.getByRole('button',{name:'Save preferences',exact:true}).click();
  await page.waitForFunction(()=>state.settings.captureShortcut===false);
  await page.locator('#main h1').focus();
  await page.keyboard.press('c');
  assert.equal(await page.locator('#modal').isVisible(),false);
  await page.reload();
  await page.waitForFunction(()=>typeof state!=='undefined'&&state.settings.captureShortcut===false);
  await page.locator('#main h1').focus();
  await page.keyboard.press('c');
  assert.equal(await page.locator('#modal').isVisible(),false);
  await page.locator('.topbar').getByRole('button',{name:'Add task',exact:true}).click();
  await page.locator('#modal [name=idea]').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#modal').isVisible(),false);
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.action),'quick-task');
  assert.deepEqual(errors,[]);
  console.log('Accessibility browser scenarios completed: '+completed+'/100 (five viewport widths, keyboard entry/completion, focus, touch targets, mobile navigation, shortcut preference).');
}finally{
  await browser?.close();
  server.closeAllConnections();
  await new Promise(r=>server.close(r));
  console.log('Completed browser iterations: '+completed+'/100');
}
