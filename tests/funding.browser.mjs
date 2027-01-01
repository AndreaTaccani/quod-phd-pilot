import assert from 'node:assert/strict';

// Exercise the real dialogs and persistence in a fresh, isolated browser profile.
export async function checkFunding(browser,origin){
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1280,height:940}});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(10000);
  const action=(name,id)=>page.locator('[data-action="'+name+'"]'+(id?'[data-value="'+id+'"]':''));
  const click=(name,id)=>action(name,id).click();
  const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('quod.phd-pilot.v1')));
  const open=async()=>{
    if(await action('menu').isVisible())await click('menu');
    await click('page','pipeline');
    await click('acTab','Funding');
  };
  try{
    await page.goto(origin+'/app.html');
    await page.locator('#workspace [data-form="quick-task"]').waitFor();
    await page.evaluate(()=>{
      const fixture=blank();
      fixture.events=['A','B'].map(id=>({id,title:'Conference '+id,status:'Registered',kind:'Conference',priority:'A',start:'2035-02-01'}));
      fixture.pipeline=['award','shared'].map((id,i)=>({
        id,title:i?'Shared travel support':'Housing award',kind:'Grant',status:i?'Preparing':'Awarded',date:'2035-01-08',
        allocations:(i?['A','B']:['A']).map(event=>({event,amount:'100',paid:i?'':'70'})),
        steps:[{id:'step-'+id,title:'Follow up',task:'joint'}]
      }));
      fixture.tasks=['sole','joint','project'].map(id=>({
        id,title:'Prepare '+id,status:'Next',role:'Service',academicId:'award',project:id==='project'?'p':''
      }));
      fixture.projects=[{id:'p',title:'Research'}];
      localStorage.setItem('quod.phd-pilot.v1',JSON.stringify(fixture));
    });
    await page.reload();
    await open();
    await page.locator('#acSearch').fill('conference b');
    assert.equal(await action('acDismissGrant').count(),1);
    await click('acClear');
    await click('acDismissGrant','shared');
    assert.match(await page.locator('dialog').innerText(),/2 linked events/);
    await page.keyboard.press('Escape');
    await click('acDismissGrant','award');
    await click('acDismissGrantConfirm','award');
    const hidden=await read();
    assert.equal(hidden.events[0].status,'Registered');
    assert.equal(hidden.pipeline[0].status,'Closed');
    assert.deepEqual(hidden.tasks.map(t=>t.id),['joint','project']);
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    assert.equal((await read()).tasks.length,3);
    await click('acDismissGrant','award');
    await click('acDismissGrantConfirm','award');
    await click('acTab','Events');
    await click('acDismiss','A');
    await click('acDismissConfirm','A');
    assert.deepEqual((await read()).pipeline.map(g=>g.id),['shared']);
    await page.setViewportSize({width:375,height:812});
    await page.reload();
    await open();
    await click('acTab','Events');
    await click('acMode','Removed');
    await click('acRestore','A');
    await click('acTab','Funding');
    assert.equal(await action('acDismissGrant','award').count(),0);
    await click('acFundingMode','Removed');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await click('acRestoreGrant','award');
    const restored=await read();
    assert.equal(restored.events[0].status,'Registered');
    assert.equal(restored.pipeline[0].status,'Awarded');
    assert.equal(restored.pipeline[0].allocations[0].paid,'70');
    assert.deepEqual(restored.tasks.map(t=>t.id),['sole','joint','project']);
    assert.deepEqual(errors,[]);
  }finally{await context.close()}
}
