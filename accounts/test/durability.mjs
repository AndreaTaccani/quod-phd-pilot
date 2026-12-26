import assert from 'node:assert/strict';

export async function durability(browser,origin){
  const context=await browser.newContext({serviceWorkers:'block',timezoneId:'Europe/Rome'});
  const p=await context.newPage(),errors=[];
  p.setDefaultTimeout(15000);
  p.on('pageerror',err=>errors.push(err.message));
  try{
    await p.goto(origin+'/app?signin=1');
    await p.locator('#email-form').waitFor();
    await p.evaluate(()=>{
      const previous={version:1,events:[{id:'e',title:'Registered event',status:'Registered'}],tasks:[],projects:[],rest:[],logs:[],reading:[],milestones:[],meetings:[],notes:[],drafts:[],
        pipeline:[{id:'f',title:'Travel',kind:'Grant',allocations:[{event:'e'}],removedFunding:{tasks:[]}}],futureExtension:{untouched:true}};
      localStorage.setItem('quod.guest.v1',JSON.stringify(previous));
    });
    await p.locator('#continue-guest').click();
    await p.waitForFunction(()=>window.quodAccount?.device&&typeof state!=='undefined'&&!checkingRecovery);
    assert.deepEqual(await p.evaluate(()=>[state.events[0].status,state.pipeline[0].allocations[0].event,state.futureExtension.untouched,localStorage.getItem('quod.guest.v1')]),['Registered','e',true,null]);
    const measured=await p.evaluate(async()=>{
      const next=JSON.parse(window.quodCurrentWorkspace());
      next.notes=Array.from({length:100},(_,i)=>({id:'s'+i,title:'Notes '+i,body:'n'.repeat(60000)}));
      const raw=JSON.stringify(next);
      window.quodImportBackup();
      const f=document.querySelector('#modal form'),files=new DataTransfer();
      files.items.add(new File([raw],'large.json',{type:'application/json'}));
      f.elements.file.files=files.files;
      f.requestSubmit();
      return raw.length;
    });
    assert.ok(measured>6000000);
    await p.locator('[data-action=restore-confirm]').click();
    await p.waitForFunction(()=>state.notes.length===100&&!window.quodAccount.device.pending);
    assert.equal(await p.evaluate(()=>window.quodDeviceSaved()),true);
    await p.reload();
    await p.waitForFunction(()=>typeof state!=='undefined'&&!checkingRecovery);
    assert.deepEqual(await p.evaluate(()=>[state.notes[99].body.length,state.futureExtension.untouched,state.pipeline[0].removedFunding.tasks.length]),[60000,true,0]);
    const checks=await p.evaluate(async()=>{
      const {openDevice,readDevice}=await import('/device.js');
      const current=window.quodAccount.device,key='quod.guest.v1';
      const older=await openDevice(key);
      state.settings.name='Saved later';commit();await current.flush();
      let rejected=false;
      try{await older.replace('{"stale":true}',older.getItem(key))}catch{rejected=true}
      const persisted=JSON.parse(await readDevice(key));
      const safety=await recoveryStore('readonly',s=>s.get('before-replace'));
      const original=JSON.parse(safety.raw);
      return [rejected,persisted.settings.name,original.notes.length,original.events[0].id];
    });
    assert.deepEqual(checks,[true,'Saved later',0,'e']);
    const failure=await p.evaluate(async()=>{
      const {readDevice}=await import('/device.js');
      const raw=window.quodCurrentWorkspace();
      const spy=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(...args){
        if(this.name==='parts'){
          IDBObjectStore.prototype.put=spy;
          const req=spy.apply(this,args);
          req.onsuccess=()=>this.transaction.abort();
          return req;
        }
        return spy.apply(this,args);
      };
      try{await replaceWorkspace(blank(),'empty')}finally{IDBObjectStore.prototype.put=spy}
      return [state.notes.length,JSON.parse(await readDevice('quod.guest.v1')).notes.length,raw===window.quodCurrentWorkspace()];
    });
    assert.deepEqual(failure,[100,100,true]);
    assert.deepEqual(errors,[]);
    console.log('Legacy migration, 6 MB import, restart, stale-tab rejection, safety copy and aborted restore passed.');
  }finally{await context.close()}
}

export async function performanceChecks(browser,origin){
  const ctx=await browser.newContext({serviceWorkers:'block'});
  const p=await ctx.newPage();
  const errors=[];
  p.on('pageerror',err=>errors.push(err.message));
  try{
    await p.goto(origin+'/app');await p.locator('[data-form="quick-task"]').waitFor();
    const metrics=await p.evaluate(async()=>{
      const rows=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
      state.logs=rows(10000,i=>({id:'l'+i,title:'Test '+i,kind:'Focus',date:fromToday(-Math.floor(i/4)),minutes:30,role:'Research',created:Date.now()-i*60000}));
      state.reading=rows(1200,i=>({id:'p'+i,title:'Reference '+i,stage:'Reading'}));
      state.notes=rows(1200,i=>({id:'n'+i,title:'My note '+i,paper:'p'+i,body:'Notes'}));
      go('log');
      const elapsed=[];
      for(let i=0;i<5;i++){
        const start=performance.now();render();document.body.getBoundingClientRect();
        elapsed.push(performance.now()-start);
      }
      const elements=document.querySelectorAll('*').length;
      const count=()=>document.querySelectorAll('#main .list-row').length;
      const first=count();
      document.querySelector('[data-action="task-page"][data-value="history|1"]').click();
      const second=document.querySelector('#main').textContent.includes('41–80 of 10000');
      go('reading');
      const reading=count();
      state.events=rows(30,i=>({id:'e'+i,title:'Event '+i,watch:true,url:'https://test.example/event/'+i,status:'Registered'}));
      state.pipeline=rows(15,i=>({id:'g'+i,title:'Grant '+i,kind:'Grant',watch:true,url:'https://test.example/grant/'+i,status:'Preparing'}));
      state.events.push({id:'gone',title:'Gone',status:'Declined',watch:true,url:'https://test.example/removed'});
      let requests=0,inflight=0,max=0,calls=0;
      const old=render;
      render=()=>{calls++;return old()};
      window.fetch=async()=>{
        requests++;inflight++;max=Math.max(max,inflight);
        await new Promise(r=>setTimeout(r,3));
        inflight--;
        return {ok:true,headers:new Headers(),text:async()=> 'January 10, 2027'};
      };
      go('pipeline');
      for(let i=0;i<100&&inflight;i++)await new Promise(r=>setTimeout(r,20));
      const initialRenders=calls;
      go('today');go('pipeline');
      return {elements,first,second,reading,requests,max,initialRenders,median:elapsed.sort((a,b)=>a-b)[2]};
    });
    console.log('Rendering and monitor',metrics);
    assert.equal(metrics.first,40);assert.ok(metrics.second);
    assert.ok(metrics.elements<1500);assert.ok(metrics.reading<=90);
    assert.equal(metrics.requests,45);assert.equal(metrics.max,3);assert.equal(metrics.initialRenders,1);
    assert.deepEqual(errors,[]);
  }finally{await ctx.close()}
}
