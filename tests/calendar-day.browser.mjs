import assert from 'node:assert/strict';

export async function checkCalendarDay(browser,origin){
  const context=await browser.newContext({timezoneId:'Europe/Rome',serviceWorkers:'block',viewport:{width:1440,height:950}});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(6000);
  const day='2026-12-31',modal=page.locator('#modal'),single=page.locator('.calendar-single');
  const action=(key,value)=>page.locator('[data-action="'+key+'"]'+(value?'[data-value="'+value+'"]':''));
  const checkDate=async date=>{
    await page.locator('.calendar-single[data-day="'+date+'"]').waitFor();
    assert.equal(await page.locator('#calendar-jump').inputValue(),date);
    assert.equal(await page.locator('.calendar-week,.calendar-agenda').count(),0);
  };
  try{
    await page.clock.setFixedTime(new Date('2026-12-30T09:00:00+01:00'));
    await page.goto(origin+'/app.html');
    await page.locator('#workspace [data-form="quick-task"]').waitFor();
    await page.evaluate(date=>{
      state.tasks=[{id:'proof',title:'Prove the lemma',role:'Research',status:'Next',minutes:30},
        {id:'today',title:'Only today',status:'Next',role:'Research',minutes:15,planDate:today()},
        {id:'due',title:'Submit abstract',status:'Next',role:'Service',date,planDate:fromToday(6),minutes:10}];
      state.meetings=[{id:'chat',title:'Seminar',date,startTime:'10:00',minutes:45}];
      state.events=[{id:'school',title:'Winter school',kind:'School',start:today(),end:fromToday(2)}];
      const event=(id,start,end)=>({id,uid:id,title:id,start:+new Date(start),end:+new Date(end)});
      state.calendar=loadCalendar({events:[event('Lecture',date+'T09:15',date+'T10:30'),
        event('Overnight',today()+'T23:00',date+'T01:00')]});
      commit();
      go('calendar');
    },day);
    await page.locator('.calendar-week [data-action=calendar-open-day][data-value="'+day+'"]').click();
    await checkDate(day);
    for(const text of ['Lecture','Overnight','Seminar','Submit abstract','Winter school'])
      assert.equal(await single.getByText(text,{exact:true}).count(),1,text);
    assert.equal(await single.getByText('Only today').count(),0);
    assert.equal(await action('calendar-slot','10:00').count(),0);
    assert.equal(await action('calendar-slot','09:00').getAttribute('data-minutes'),'15');
    for(const width of [1440,768,390,320]){
      await page.setViewportSize({width,height:850});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Overflow at '+width);
      assert.ok(await single.evaluate(el=>el.clientWidth>=el.parentElement.clientWidth*.85),'Narrow planner at '+width);
    }
    await page.setViewportSize({width:390,height:850});
    await action('calendar-slot','10:45').click();
    assert.equal(await modal.locator('[name=quickStart]').inputValue(),'10:45');
    assert.ok(await modal.locator('[value=start]').isDisabled());
    await modal.locator('[name=idea]').fill('Write notes');
    await modal.locator('[value=add]').click();
    await modal.waitFor({state:'hidden'});
    await checkDate(day);
    await single.getByText('Write notes',{exact:true}).waitFor();
    await action('calendar-suggest').click();
    assert.equal(await page.evaluate(()=>pendingDayPlan.date),day);
    await modal.getByRole('button',{name:'Add selected tasks'}).click();
    await modal.waitFor({state:'hidden'});
    await action('calendar-shift','1').click();
    await checkDate('2027-01-01');
    await action('calendar-mode','week').click();
    await page.locator('.calendar-week [data-action=calendar-add-task][data-value="2027-01-01"]').click();
    await modal.waitFor();
    await page.keyboard.press('Escape');
    await checkDate('2027-01-01');
    await action('calendar-shift','-1').click();
    await action('calendar-mode','agenda').click();
    await action('calendar-open-day',day).click();
    await checkDate(day);
    await page.keyboard.press('c');
    assert.equal(await modal.locator('[name=quickDate]').inputValue(),day);
    await page.keyboard.press('Escape');
    await page.locator('#calendar-jump').fill('2026-12-29');
    await checkDate('2026-12-29');
    assert.equal(await action('calendar-slot').count(),0);
    await action('calendar-today').click();
    await checkDate('2026-12-30');
    await page.reload();
    await page.locator('#workspace [data-form="quick-task"]').waitFor();
    const copy=await page.evaluate(()=>validated(JSON.parse(JSON.stringify(state))));
    assert.equal(copy.tasks.find(t=>t.id==='proof').planDate,day);
    assert.equal(copy.tasks.find(t=>t.id==='today').planDate,'2026-12-30');
    const notes=copy.tasks.find(t=>t.title==='Write notes');
    assert.equal(notes.planDate,day);
    assert.equal(notes.startTime,'10:45');
    assert.equal(copy.calendar.events.length,2);
    assert.equal(copy.events[0].title,'Winter school');
    assert.deepEqual(errors,[]);
    console.log('Day planner passed at 320, 390, 768 and 1440 px, including date navigation, slots, suggestions and reload.');
  }finally{await context.close();}
}
