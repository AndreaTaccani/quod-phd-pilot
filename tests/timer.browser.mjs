import assert from 'node:assert/strict';

export async function checkTimerSound(browser,origin) {
  const context=await browser.newContext({serviceWorkers:'block'});
  context.setDefaultTimeout(10000);
  const open=async()=>{
    const page=await context.newPage();
    await page.goto(origin+'/app.html');
    await page.waitForFunction(()=>typeof state!=='undefined'&&!checkingRecovery);
    await page.evaluate(()=>go('focus'));
    return page;
  };
  const button=(page,name)=>page.getByRole('button',{name,exact:true});
  const prepare=(page,mode,seconds)=>page.evaluate(({mode,seconds})=>{
    pristineTimer(mode);
    state.support.park=null;
    if(modal.open) closeDialog(true);
    state.focus.remaining=seconds;
    commit();
  },{mode,seconds});
  const scheduled=page=>page.waitForFunction(()=>timerChime?.when!=null);
  try {
    let page=await open();
    // Measure the production note envelope in the browser's audio renderer.
    const peaks=await page.evaluate(async()=>{
      const sampleRate=44100;
      const audio=new OfflineAudioContext(1,sampleRate*2,sampleRate);
      scheduleTimerNotes(audio,0.3);
      const samples=(await audio.startRendering()).getChannelData(0);
      return [[0,0.29],[0.31,0.39],[0.54,0.56],[0.59,0.69],[1.02,1.3]].map(([start,end])=>
        samples.subarray(start*sampleRate,end*sampleRate).reduce((max,x)=>Math.max(max,Math.abs(x)),0));
    });
    assert.deepEqual([peaks[0],peaks[2],peaks[4]],[0,0,0]);
    assert.ok(peaks[1]>0.05&&peaks[3]>0.05);

    // Start and pause from the UI; a second tab must not duplicate the alarm.
    await prepare(page,'focus',30);
    await button(page,'Start focus').click();
    await scheduled(page);
    const initial=await page.evaluate(()=>{
      window.firstTimerAudio=timerChime.audio;
      return {delay:timerChime.when-timerChime.audio.currentTime,end:state.focus.end};
    });
    assert.ok(initial.delay>25&&initial.delay<=30);
    const second=await open();
    assert.equal(await second.evaluate(()=>timerChime),null);
    await button(second,'Enable sound in this tab').click();
    await scheduled(second);
    await page.waitForFunction(()=>firstTimerAudio.state==='closed');
    assert.equal(await second.evaluate(()=>state.focus.end),initial.end);
    await second.evaluate(()=>{window.previousAudio=timerChime.audio;});
    await button(second,'Pause').click();
    await second.waitForFunction(()=>previousAudio.state==='closed'&&state.focus.status==='paused');
    await button(second,'Resume').click();
    await scheduled(second);
    await second.evaluate(()=>{window.previousAudio=timerChime.audio;});
    await button(second,'End and log session').click();
    await second.waitForFunction(()=>previousAudio.state==='closed'&&state.focus.mode==='break');
    assert.equal(await second.evaluate(()=>state.logs.at(-1).blockCompleted),false);
    await page.close();
    await second.close();

    // The preference survives a new document and an expired muted timer logs once.
    page=await open();
    await prepare(page,'focus',30);
    await button(page,'Timer settings').click();
    const sound=page.getByLabel('Play a sound when focus or break time ends');
    assert.ok(await sound.isChecked());
    await sound.uncheck();
    await button(page,'Save timer settings').click();
    await page.reload();
    await page.waitForFunction(()=>typeof state!=='undefined'&&!checkingRecovery);
    assert.equal(await page.evaluate(()=>state.focus.soundEnabled),false);
    await page.evaluate(()=>go('focus'));
    await prepare(page,'focus',1);
    await button(page,'Start focus').click();
    assert.equal(await page.evaluate(()=>timerChime),null);
    const before=await page.evaluate(()=>state.logs.length);
    await page.waitForFunction(()=>state.focus.mode==='break'&&state.focus.status==='idle');
    assert.equal(await page.evaluate(()=>state.logs.length),before+1);
    assert.equal(await page.evaluate(()=>state.logs.at(-1).blockCompleted),true);
    await page.close();

    // Reload a running break, explicitly arm it, then let its audio play to the end.
    page=await open();
    await prepare(page,'break',30);
    await button(page,'Timer settings').click();
    await page.getByLabel('Play a sound when focus or break time ends').check();
    await button(page,'Save timer settings').click();
    await prepare(page,'break',30);
    await button(page,'Start break').click();
    await scheduled(page);
    const end=await page.evaluate(()=>state.focus.end);
    await page.close();
    page=await open();
    assert.equal(await page.evaluate(()=>state.focus.end),end);
    assert.equal(await page.evaluate(()=>timerChime),null);
    assert.ok(await button(page,'Enable sound in this tab').isVisible());
    await button(page,'Pause').click();
    await page.evaluate(()=>{state.focus.remaining=1.5;commit();});
    await button(page,'Resume').click();
    await scheduled(page);
    await page.evaluate(()=>{window.finishedBreak=timerChime;});
    await page.waitForFunction(()=>state.focus.status==='idle'&&state.focus.mode==='focus'&&finishedBreak.audio.state==='closed');
    assert.ok(await page.evaluate(()=>finishedBreak.audio.currentTime>=finishedBreak.when+0.65));
    assert.equal(await page.evaluate(()=>state.logs.length),before+1);

    // Audio reaches the focus deadline even while the display tick is stalled.
    await prepare(page,'focus',2);
    await page.evaluate(()=>{window.usualTick=timerTick;timerTick=()=>{};});
    await button(page,'Start focus').click();
    await scheduled(page);
    await page.evaluate(()=>{window.finishedFocus=timerChime;});
    const other=await context.newPage();
    await other.bringToFront();
    await page.waitForFunction(()=>finishedFocus.audio.state==='closed',null,{polling:100});
    assert.ok(await page.evaluate(()=>finishedFocus.audio.currentTime>=finishedFocus.when+0.65));
    assert.equal(await page.evaluate(()=>state.focus.status),'running');
    await other.close();
    await page.evaluate(()=>{timerTick=usualTick;timerTick();});
    assert.equal(await page.evaluate(()=>state.logs.length),before+2);

    // No Quod document is open when this focus timer expires.
    await prepare(page,'focus',2);
    await button(page,'Start focus').click();
    await scheduled(page);
    const due=await page.evaluate(()=>state.focus.end);
    await page.close();
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,due-Date.now())+100));
    page=await open();
    await page.waitForFunction(()=>state.focus.mode==='break');
    assert.deepEqual(await page.evaluate(()=>[state.logs.length,state.logs.at(-1).seconds,state.logs.at(-1).blockCompleted,timerChime]),[before+3,2,true,null]);
    await page.reload();
    await page.waitForFunction(()=>typeof state!=='undefined'&&!checkingRecovery);
    assert.equal(await page.evaluate(()=>state.logs.length),before+3);
  } finally {await context.close();}
}
