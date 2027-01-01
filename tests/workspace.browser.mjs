import {checkCalendarDay} from './calendar-day.browser.mjs';
import {checkMeetings} from './meetings.browser.mjs';
import {checkResearchWeek} from './research-week.browser.mjs';
import {checkFunding} from './funding.browser.mjs';
import {checkProgramme} from './programma.browser.mjs';
import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {checkTimerSound} from './timer.browser.mjs';

const root=resolve(import.meta.dirname,'..');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://localhost');
    const file=resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
    if(!file.startsWith(root+sep)){res.writeHead(403).end();return;}
    res.writeHead(200,{'Content-Type':mime[extname(file)]||'text/plain'}).end(await readFile(file));
  } catch {res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
const errors=[];
try {
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  await checkCalendarDay(browser,origin);
  await checkMeetings(browser,origin);
  await checkTimerSound(browser,origin);
  await checkProgramme(browser,origin);
  await checkFunding(browser,origin);
  await checkResearchWeek(browser,origin);
  const context=await browser.newContext({timezoneId:'Europe/Paris',viewport:{width:1440,height:1040},serviceWorkers:'block'});
  const page=await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.install({time:new Date('2026-12-07T08:00:00Z')});
  const started=Date.now();
  await page.goto(origin+'/app.html');
  const quick=page.locator('#workspace [data-form="quick-task"]');
  await quick.waitFor();
  assert.deepEqual(await page.locator('nav[aria-label="Main navigation"] button').allTextContents(),['Today','Research','Plan','Review']);
  assert.equal(await page.locator('dialog[open]').count(),0,'No setup modal on first visit.');
  assert.equal(await quick.locator('input:visible').count(),1,'Only a task title is initially visible.');
  await quick.getByLabel('What will you work on?').fill('Check the first unresolved step');
  await quick.getByRole('button',{name:'Start now',exact:true}).click();
  await page.waitForFunction(()=>state.focus.status==='running');
  const firstStarted=Date.now()-started;
  assert.equal(await page.evaluate(()=>state.tasks.length),1);
  assert.equal(await page.evaluate(()=>active),'today');
  assert.equal(await page.evaluate(()=>state.tasks[0].planDate),'2026-12-07');
  await page.reload();
  await page.waitForFunction(()=>typeof state!=='undefined'&&state.focus.status==='running');
  assert.equal(await page.evaluate(()=>state.tasks[0].title),'Check the first unresolved step');
  await page.evaluate(()=>{pristineTimer('focus');state.support.park=null;commit();});

  // The Today form places both timing fields in the same row of Adjust details.
  await quick.getByLabel('Add to your day').fill('Read Kings-Sprang tomorrow at 4 pm for 45 minutes');
  const timing=quick.locator('.quick-options .form-pair').filter({has:page.locator('[name="quickDue"]')});
  const plannedTime=timing.getByLabel('Planned start time (optional)',{exact:true});
  const dueDate=timing.getByLabel('Due date (optional)',{exact:true});
  assert.equal(await plannedTime.isVisible(),false);
  await quick.getByText('Adjust details',{exact:true}).click();
  assert.equal(await plannedTime.isVisible(),true);
  assert.equal(await dueDate.isVisible(),true);
  assert.match(await quick.locator('[data-quick-preview]').textContent(),/at 16:00/);
  await plannedTime.fill('14:25');
  await dueDate.fill('2026-12-10');
  assert.match(await quick.locator('[data-quick-preview]').textContent(),/at 14:25.*Due/);
  assert.match(await quick.locator('[data-quick-preview]').textContent(),/45 min.*Reading/);
  assert.equal(await quick.getByRole('button',{name:'Start now',exact:true}).isEnabled(),false);
  await quick.getByRole('button',{name:'Add task',exact:true}).click();
  await page.reload();
  await page.waitForFunction(()=>typeof state!=='undefined'&&!checkingRecovery);
  const reading=await page.evaluate(()=>state.tasks.find(task=>task.title==='Read Kings-Sprang'));
  assert.equal(reading.minutes,45);
  assert.equal(reading.planDate,'2026-12-08');
  assert.equal(reading.startTime,'14:25');
  assert.equal(reading.date,'2026-12-10');
  assert.equal(reading.planKind,'reading');
  assert.equal(reading.role,'Research');
  const calendarEntries=await page.evaluate(taskId=>QuodCalendar.collectItems(state).filter(item=>item.recordId===taskId),reading.id);
  assert.equal(calendarEntries.find(item=>item.kind==='Planned task').start,Date.parse('2026-12-08T14:25:00+01:00'));
  assert.equal(calendarEntries.find(item=>item.kind==='Task deadline').startDate,'2026-12-10');

  // The keyboard shortcut opens the same controls in the task dialog.
  await page.locator('h1').click();
  await page.keyboard.press('c');
  const modal=page.locator('#modal');
  await modal.getByLabel('What will you work on?').fill('Write an outline tomorrow for 45 minutes');
  await modal.getByText('Adjust details',{exact:true}).click();
  await modal.getByRole('button',{name:'Add 10 minutes',exact:true}).click();
  assert.equal(await modal.getByLabel('Minutes (optional)',{exact:true}).inputValue(),'55');
  await modal.getByLabel('Work type',{exact:true}).selectOption('Teaching');
  await modal.getByLabel('When',{exact:true}).selectOption('date');
  await modal.getByLabel('Work date',{exact:true}).fill('2026-12-10');
  await modal.locator('.quick-options').getByLabel('Planned start time (optional)',{exact:true}).fill('09:30');
  await modal.getByRole('button',{name:'Save for later',exact:true}).click();
  const teaching=await page.evaluate(()=>state.tasks.find(task=>task.title==='Write an outline'));
  assert.equal(teaching.minutes,55);
  assert.equal(teaching.role,'Teaching');
  assert.equal(teaching.tag,'Teaching');
  assert.equal(teaching.planDate,'');
  assert.equal(teaching.startTime,'');
  // Optional goal prompts never make a saved title-only task unstartable.
  await page.evaluate(()=>{editDialog('tasks',state.tasks[0].id);});
  await modal.getByLabel('Concrete action',{exact:true}).fill('Check the next step');
  await modal.getByRole('button',{name:'Save task',exact:true}).click();
  assert.equal(await page.evaluate(()=>state.tasks[0].title),'Check the next step');
  assert.equal(await page.evaluate(()=>state.tasks[0].decisionReason||''),'');

  // Optional log fields preserve explicit zero; no task defaults leak into logs.
  await page.evaluate(()=>editDialog('logs','',{kind:'Reflection',title:'A note without measured time',minutes:0}));
  await modal.getByRole('button',{name:'Save log entry',exact:true}).click();
  assert.equal(await page.evaluate(()=>state.logs.at(-1).minutes),0);
  assert.equal(await page.evaluate(()=>state.logs.at(-1).status),undefined);

  // A plan honors both imported events and existing meetings/reservations.
  await page.evaluate(()=>{
    state=blank();state.settings.weekends=false;
    state.workHours.days[today()]={budget:60,teaching:0,research:null};
    state.tasks=[
      {id:'reserved',title:'Already planned',role:'Research',planKind:'deep',status:'Next',planDate:today(),minutes:15,quickPlanned:true},
      {id:'due',title:'Check the lemma',role:'Research',status:'Next',minutes:30,date:today()},
      {id:'later',title:'Read the next section',role:'Research',planKind:'reading',status:'Next',minutes:30},
      {id:'future',title:'Keep my future date',role:'Research',status:'Next',minutes:20,planDate:fromToday(2)}
    ];
    state.meetings=[{id:'meeting',title:'Supervisor meeting',date:today(),startTime:'10:00',minutes:30}];
    state.calendar=loadCalendar({events:[{id:'class',uid:'class',title:'Class',start:+new Date(today()+'T09:00:00'),end:+new Date(today()+'T10:00:00'),busy:true,allDay:false}]});
    commit();
  });
  await page.getByRole('button',{name:'Suggest my day',exact:true}).first().click();
  const plan=await page.evaluate(()=>pendingDayPlan);
  assert.equal(plan.suggestions.length,1);
  assert.equal(plan.suggestions[0].taskId,'due');
  assert.ok(plan.suggestions[0].startTime>='10:45');
  assert.equal(await page.evaluate(()=>state.tasks.find(task=>task.id==='due').planDate||''),'','Preview must not mutate tasks.');
  await modal.getByRole('button',{name:'Add selected tasks',exact:true}).click();
  assert.equal(await page.evaluate(()=>state.tasks.find(task=>task.id==='due').planDate),'2026-12-07');
  assert.equal(await page.evaluate(()=>state.tasks.find(task=>task.id==='future').planDate),'2026-12-09');
  assert.equal(await page.evaluate(()=>state.workHours.days[today()].budget),60);

  // A 6-hour target is not a cap: keep the full hour when 5 h 30 min is reserved.
  const savedBeforeOverBudget=await page.evaluate(()=>JSON.stringify(state));
  await page.evaluate(()=>{
    state=blank();state.settings.weekends=false;
    state.workHours.days[today()]={budget:360,teaching:0,research:null};
    state.tasks=[{id:'large-reservation',title:'Existing research',role:'Research',planKind:'deep',status:'Next',planDate:today(),minutes:330,startTime:'09:00'}];
    go('today');commit();
  });
  const quickBudgetForm=page.locator('#workspace [data-form="quick-task"]');
  await quickBudgetForm.locator('[name="idea"]').fill('Write the final proof for 1 hour');
  assert.match(await quickBudgetForm.locator('[data-quick-budget]').textContent(),/6 h 30 min of 6 h budget.*30 min over budget/);
  assert.equal(await quickBudgetForm.locator('button[value="add"]').isEnabled(),true);
  await quickBudgetForm.locator('button[value="add"]').click();
  await page.waitForFunction(()=>state.tasks.length===2);
  assert.deepEqual(await page.evaluate(()=>[state.tasks.at(-1).minutes,state.tasks.at(-1).planDate,state.workHours.days[today()].budget,researchCommitmentFor(today()).committedMinutes]),[60,'2026-12-07',360,390]);
  assert.match(await page.locator('.today-side').textContent(),/6 h 30 min of 6 h budget.*30 min over budget/);
  await page.reload();
  await page.waitForFunction(()=>typeof state!=='undefined'&&state.tasks.length===2&&!checkingRecovery);
  assert.equal(await page.evaluate(()=>researchCommitmentFor(today()).committedMinutes),390);
  // Checking off an unlogged hour releases it; recorded time stays recorded.
  assert.equal(await page.locator('[data-research-remaining]').textContent(),'6 h 30 min');
  const hourToggle=page.getByRole('button',{name:'Done: Write the final proof',exact:true});
  await hourToggle.click();
  await page.waitForFunction(()=>state.tasks.at(-1).status==='Done');
  assert.equal(await page.locator('[data-research-remaining]').textContent(),'5 h 30 min');
  assert.deepEqual(await page.evaluate(()=>researchCommitmentFor(today())),{spentMinutes:0,reservedMinutes:330,committedMinutes:330});
  assert.equal(await page.evaluate(()=>state.workHours.days[today()].budget),360);
  assert.doesNotMatch(await page.locator('.today-side').textContent(),/30 min over budget/);
  await page.reload();
  await page.waitForFunction(()=>typeof state!=='undefined'&&state.tasks.at(-1)?.status==='Done'&&!checkingRecovery);
  assert.equal(await page.locator('[data-research-remaining]').textContent(),'5 h 30 min');
  await page.locator('.completed-today>summary').click();
  await hourToggle.click();
  await page.waitForFunction(()=>state.tasks.at(-1).status==='Next');
  assert.equal(await page.locator('[data-research-remaining]').textContent(),'6 h 30 min');
  await page.evaluate(()=>{state.logs.push({id:id(),date:today(),kind:'Focus',title:'Recorded part of the proof',task:state.tasks.at(-1).id,role:'Research',seconds:1200,minutes:20});commit();});
  assert.equal(await page.locator('[data-research-remaining]').textContent(),'6 h 10 min');
  await hourToggle.click();
  await page.waitForFunction(()=>state.tasks.at(-1).status==='Done');
  assert.equal(await page.locator('[data-research-remaining]').textContent(),'5 h 30 min');
  assert.deepEqual(await page.evaluate(()=>researchCommitmentFor(today())),{spentMinutes:20,reservedMinutes:330,committedMinutes:350});
  // Reading presets also retain the full original estimate rather than clipping.
  await page.evaluate(()=>{state.tasks=state.tasks.slice(0,1);state.tasks[0].minutes=350;state.reading=[{id:'source',title:'A paper',stage:'To skim'}];commit();actions['plan-reading']('source');});
  assert.match(await modal.locator('[data-quick-preview]').textContent(),/30 min/);
  await modal.getByRole('button',{name:'Close',exact:true}).click();
  await page.evaluate(raw=>{state=validated(JSON.parse(raw));go('today');commit();},savedBeforeOverBudget);

  // Zero budget remains a useful warning, never a hidden setup requirement.
  await page.evaluate(()=>{state.workHours.days[today()].budget=0;commit();});
  await page.locator('#workspace [data-form="quick-task"] [name="idea"]').fill('A small real task for 5 minutes');
  await page.locator('#workspace [data-form="quick-task"] button[value="start"]').click();
  await page.waitForFunction(()=>state.focus.status==='running');
  assert.equal(await page.evaluate(()=>state.focus.sessionTitle),'A small real task');
  await page.evaluate(()=>{pristineTimer('focus');state.support.park=null;commit();});

  // Calendar import preview, repeatable import and portable export.
  await page.locator('nav[aria-label="Main navigation"]').getByRole('button',{name:'Plan',exact:true}).click();
  const calendar='BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:weekly-teaching\r\nDTSTART;TZID=Europe/Paris:20261208T090000\r\nDTEND;TZID=Europe/Paris:20261208T103000\r\nRRULE:FREQ=WEEKLY;COUNT=3\r\nSUMMARY:Algebra tutorial\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
  async function importCalendar(){
    await page.getByRole('button',{name:'Import calendar',exact:true}).click();
    await modal.locator('input[type="file"]').setInputFiles({name:'teaching.ics',mimeType:'text/calendar',buffer:Buffer.from(calendar)});
    await modal.getByRole('button',{name:'Preview events',exact:true}).click();
    await modal.getByRole('heading',{name:'Review calendar import',exact:true}).waitFor();
  }
  const before=await page.evaluate(()=>state.calendar.events.length);
  await importCalendar();
  assert.equal(await page.evaluate(()=>state.calendar.events.length),before);
  await modal.getByRole('button',{name:'Import events',exact:true}).click();
  assert.equal(await page.evaluate(()=>state.calendar.events.length),before+3);
  await importCalendar();
  await modal.getByRole('button',{name:'Import events',exact:true}).click();
  assert.equal(await page.evaluate(()=>state.calendar.events.length),before+3);
  const exported=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export Quod calendar',exact:true}).click();
  const calendarFile=await exported;
  const output=await readFile(await calendarFile.path(),'utf8');
  assert.match(output,/BEGIN:VCALENDAR\r\n/);
  assert.match(output,/Supervisor meeting/);
  assert.doesNotMatch(output,/Algebra tutorial/,'External events are not re-exported as new Quod events.');

  // Context wins over project guesses; explicit changes clear incompatible links.
  await page.evaluate(()=>{
    state=blank();state.settings.weekends=false;
    state.projects=[
      {id:'alpha',title:'Alpha study',status:'In progress',sections:[{id:'alpha-section',title:'First part',project:'alpha'}]},
      {id:'beta',title:'Beta study',status:'In progress'}
    ];
    state.milestones=[{id:'alpha-milestone',title:'Alpha result',project:'alpha'}];
    go('today');commit();
    quickTaskDialog({project:'alpha',section:'alpha-section',milestone:'alpha-milestone',title:'Check the Beta study proof'});
  });
  assert.match(await modal.locator('[data-quick-preview]').textContent(),/Alpha study/);
  await modal.getByRole('button',{name:'Add task',exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>{
    const task=state.tasks.at(-1);return [task.project,task.section,task.milestone];
  }),['alpha','alpha-section','alpha-milestone']);
  await page.evaluate(()=>quickTaskDialog({project:'alpha',section:'alpha-section',milestone:'alpha-milestone',title:'Check another proof in project Beta study'}));
  await modal.getByRole('button',{name:'Add task',exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>{
    const task=state.tasks.at(-1);return [task.project,task.section,task.milestone];
  }),['beta','','']);
  await page.evaluate(()=>quickTaskDialog({project:'alpha',section:'alpha-section',milestone:'alpha-milestone',title:'Check a manual project change'}));
  await modal.getByText('Adjust details',{exact:true}).click();
  await modal.getByLabel('Project',{exact:true}).selectOption('beta');
  await modal.getByRole('button',{name:'Add task',exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>{
    const task=state.tasks.at(-1);return [task.project,task.section,task.milestone];
  }),['beta','','']);

  // Enabling repetition preserves scheduled work and never changes its deadline.
  async function recurrenceFixture(mode) {
    await page.evaluate(mode=>{
      state=blank();state.settings.weekends=false;
      state.tasks=[21,14,7].map((ago,index)=>({id:'repeat-history-'+index,title:'Write weekly summary',status:'Done',role:'Research',planKind:'deep',
        doneDate:fromToday(-ago),date:fromToday(-ago),minutes:30}));
      if(mode!=='completed') state.tasks.push({id:'repeat-open',title:'Write weekly summary',status:'Next',role:'Research',planKind:'deep',minutes:30,
        planDate:mode==='planned'?fromToday(3):'',date:fromToday(5),created:12345});
      go('today');commit();
    },mode);
    await page.getByRole('button',{name:'Repeat this task',exact:true}).click();
  }
  await recurrenceFixture('planned');
  assert.equal(await modal.locator('[name="date"]').count(),0,'An existing work date is explained, not replaced by a suggested date.');
  assert.match(await modal.textContent(),/Already planned for/);
  await modal.getByRole('button',{name:'Enable repeat',exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>{
    const task=state.tasks.find(item=>item.id==='repeat-open');return [state.tasks.length,task.repeat,task.planDate,task.date,task.created];
  }),[4,'Weekly','2026-12-10','2026-12-12',12345]);
  await recurrenceFixture('unplanned');
  await modal.getByLabel('Next work date',{exact:true}).fill('2026-12-09');
  await modal.getByRole('button',{name:'Enable repeat',exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>{
    const task=state.tasks.find(item=>item.id==='repeat-open');return [state.tasks.length,task.planDate,task.date];
  }),[4,'2026-12-09','2026-12-12']);
  await recurrenceFixture('completed');
  await modal.getByLabel('Next work date',{exact:true}).fill('2026-12-09');
  await modal.getByRole('button',{name:'Add repeating task',exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>{
    const task=state.tasks.find(item=>item.status==='Next');return [state.tasks.length,task.planDate,task.date];
  }),[4,'2026-12-09',''],'A new recurrence has a work date, without inheriting or inventing a deadline.');

  // A stale preview is rejected before any task is changed.
  await page.clock.setSystemTime(new Date('2026-12-07T08:01:00Z'));
  await page.evaluate(()=>{
    state=blank();state.settings.weekends=false;
    state.tasks=[{id:'stale-plan',title:'Check a new calculation',status:'Next',role:'Research',planKind:'deep',minutes:30}];
    go('today');commit();
  });
  await page.getByRole('button',{name:'Suggest my day',exact:true}).first().click();
  assert.equal(await page.evaluate(()=>pendingDayPlan.suggestions[0].startTime),'09:05');
  const beforeStaleApply=await page.evaluate(()=>JSON.stringify(state.tasks));
  await page.clock.setSystemTime(new Date('2026-12-07T08:06:00Z'));
  await modal.getByRole('button',{name:'Add selected tasks',exact:true}).click();
  assert.match(await modal.locator('[data-error]').textContent(),/request a fresh plan/);
  assert.equal(await page.evaluate(()=>JSON.stringify(state.tasks)),beforeStaleApply);
  await modal.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.getByRole('button',{name:'Suggest my day',exact:true}).first().click();
  assert.equal(await page.evaluate(()=>pendingDayPlan.suggestions[0].startTime),'09:10');
  await modal.getByRole('button',{name:'Add selected tasks',exact:true}).click();
  assert.equal(await page.evaluate(()=>state.tasks[0].startTime),'09:10');

  // Presets, learned estimates, recurrence and project organization are actionable.
  await page.evaluate(()=>{
    state=blank();state.settings.weekends=false;
    state.projects=[{id:'heat',title:'Heat operator',status:'In progress'}];
    state.tasks=[{id:'old',title:'Draft the Heat operator comparison',role:'Research',planKind:'deep',status:'Next',minutes:45,carryCount:3,lastTouched:today()},
      ...[21,14,7].map((ago,index)=>({id:'repeated-'+index,title:'Prepare tutorial',status:'Done',role:'Teaching',planKind:'small',doneDate:fromToday(-ago),minutes:30,actualMinutes:40})),
      ...[5,4,3].map((ago,index)=>({id:'read-'+index,title:'Read methods '+index,status:'Done',role:'Research',planKind:'reading',doneDate:fromToday(-ago),minutes:30,actualMinutes:50}))];
    go('today');commit();
  });
  await page.getByRole('button',{name:'Try a smaller step',exact:true}).click();
  assert.match(await modal.locator('[data-quick-preview]').textContent(),/5 min/);
  await modal.getByRole('button',{name:'Add task',exact:true}).click();
  assert.equal(await page.evaluate(()=>state.tasks.at(-1).minutes),5);
  await page.getByRole('button',{name:'Repeat this task',exact:true}).click();
  await modal.getByRole('button',{name:'Add repeating task',exact:true}).click();
  assert.equal(await page.evaluate(()=>state.tasks.filter(task=>task.title==='Prepare tutorial'&&task.status==='Next'&&task.repeat==='Weekly').length),1);
  await page.locator('nav[aria-label="Main navigation"]').getByRole('button',{name:'Research',exact:true}).click();
  await page.getByRole('button',{name:'Link task',exact:true}).first().click();
  assert.equal(await page.evaluate(()=>state.tasks.find(task=>task.id==='old').project),'heat');
  await page.getByRole('button',{name:'Add task',exact:true}).first().click();
  await modal.getByLabel('What will you work on?').fill('Read a new paper');
  assert.match(await modal.locator('[data-quick-preview]').textContent(),/50 min/);
  await modal.getByRole('button',{name:'Add task',exact:true}).click();
  await page.evaluate(()=>{state.tasks[0].planDate=today();commit();go('today');});

  // Validate responsive content and preserve review screenshots as test artifacts.
  const artifacts=resolve(root,'test-artifacts');
  await mkdir(artifacts,{recursive:true});
  await page.screenshot({path:resolve(artifacts,'today-desktop.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Today fits a phone width.');
  await page.screenshot({path:resolve(artifacts,'today-mobile.png'),fullPage:true});
  await page.getByRole('button',{name:'Toggle menu',exact:true}).click();
  await page.locator('nav[aria-label="Main navigation"]').getByRole('button',{name:'Plan',exact:true}).click();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Calendar fits a phone width.');
  await page.screenshot({path:resolve(artifacts,'calendar-mobile.png'),fullPage:true});
  await page.reload();
  await page.waitForFunction(()=>typeof state!=='undefined'&&state.projects.length===1);
  assert.equal(await page.evaluate(()=>state.tasks.find(task=>task.id==='old').project),'heat');
  assert.deepEqual(errors,[]);
  console.log('Workspace browser flows passed: title-only start, persistence, keyboard capture, parsing/overrides, optional details, capacity guidance, calendar-aware plan preview, recurrence, project links, .ics import/export, and mobile layout.');
  console.log('Automated first-session path completed in '+firstStarted+' ms (test timing, not a usability study).');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
}
