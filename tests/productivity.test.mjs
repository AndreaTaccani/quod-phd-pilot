import assert from 'node:assert/strict';
import test from 'node:test';
import '../productivity.js';

const P=globalThis.QuodProductivity;
const today='2026-12-07'; // Monday; all fixtures are synthetic.
const context={today,defaultDate:today};
const task=(id,title,extra={})=>({id,title,status:'Next',role:'Research',planKind:'deep',...extra});

test('one line becomes a reading task with editable date and duration',()=>{
  const parsed=P.parseTask('Read Kings–Sprang tomorrow for 45 minutes',context);
  assert.equal(parsed.title,'Read Kings–Sprang');
  assert.equal(parsed.planDate,'2026-12-08');
  assert.equal(parsed.minutes,45);
  assert.equal(parsed.role,'Research');
  assert.equal(parsed.planKind,'reading');
  assert.equal(parsed.estimate.source,'typed');
  assert.equal(parsed.raw,'Read Kings–Sprang tomorrow for 45 minutes');
  assert.deepEqual(parsed.warnings,[]);
});

test('a title alone works without a project, date, or configuration',()=>{
  const parsed=P.parseTask('Check Lemma 3.2',{today});
  assert.equal(parsed.title,'Check Lemma 3.2');
  assert.equal(parsed.minutes,30);
  assert.equal(parsed.project,'');
  assert.equal(parsed.planDate,'');
  assert.equal(parsed.role,'Research');
  assert.equal(parsed.planKind,'deep');
  assert.equal(P.parseTask('Tomorrow',context).title,'Tomorrow');
  assert.equal(P.parseTask('',context).title,'');
});

test('work dates and deadlines remain distinct, including weekday rollover',()=>{
  const parsed=P.parseTask('Draft the introduction today due Friday at 2 pm for 1 hour 30 minutes',context);
  assert.equal(parsed.title,'Draft the introduction');
  assert.equal(parsed.planDate,today);
  assert.equal(parsed.date,'2026-12-11');
  assert.equal(parsed.startTime,'14:00');
  assert.equal(parsed.minutes,90);
  assert.equal(P.parseTask('Draft intro next Monday',context).planDate,'2026-12-14');
  assert.equal(P.parseTask('Draft intro Monday',context).planDate,today);
  assert.equal(P.parseTask('Draft intro on Tue',{today:'2026-12-31'}).planDate,'2027-01-05');
  assert.equal(P.parseTask('Draft intro 2026-12-31',context).planDate,'2026-12-31');
  assert.equal(P.parseTask('Draft intro due 2026-11-30',context).date,'2026-11-30');
});

test('duration shorthand, decimals and midnight/noon are interpreted consistently',()=>{
  assert.equal(P.parseTask('Draft intro for 1.5 hours',context).minutes,90);
  assert.equal(P.parseTask('Draft intro 1h30m',context).minutes,90);
  assert.equal(P.parseTask('Draft intro 45m',context).minutes,45);
  assert.equal(P.parseTask('Draft intro at 12 am',context).startTime,'00:00');
  assert.equal(P.parseTask('Draft intro at 12 pm',context).startTime,'12:00');
});

test('invalid or ambiguous metadata is preserved instead of silently rewritten',()=>{
  for(const input of ['Read paper 2026-02-30','Read paper at 25:00','Read paper 0 min','Read paper for 1000 minutes','Read paper 2026-01-01']) {
    const parsed=P.parseTask(input,context);
    assert.equal(parsed.title,input);
    assert.ok(parsed.warnings.length>0,input);
    assert.equal(parsed.planDate,today);
  }
  const duplicate=P.parseTask('Read paper tomorrow today',context);
  assert.equal(duplicate.title,'Read paper tomorrow');
  assert.ok(duplicate.warnings.length>0);
  assert.equal(P.parseTask('Read 45-minute theorem',context).title,'Read 45-minute theorem');
  assert.equal(P.parseTask('Study 2026 results',context).title,'Study 2026 results');
});

test('ordinary task verbs get useful defaults, with typed durations taking precedence',()=>{
  assert.equal(P.parseTask('Prepare the lecture',context).role,'Teaching');
  assert.equal(P.parseTask('Reply to supervisor',context).role,'Service');
  assert.equal(P.parseTask('Reply to supervisor',context).minutes,15);
  assert.equal(P.parseTask('Read a paper for 60 min',context).minutes,60);
  assert.equal(P.parseTask('Grade tutorial weekly',context).repeat,'Weekly');
  assert.equal(P.parseTask('Write notes every day',context).repeat,'Daily');
});

test('project names are linked only when an existing match is unambiguous',()=>{
  const projects=[{id:'p1',title:'Paper A2'},{id:'p2',title:'Witt filtration'}];
  const parsed=P.parseTask('Check the Paper A2 proof tomorrow',{...context,projects});
  assert.equal(parsed.project,'p1');
  assert.equal(parsed.title,'Check the Paper A2 proof');
  assert.equal(P.parseTask('Check proof in project Paper A2',{...context,projects}).project,'p1');
  assert.equal(P.parseTask('Check proof @"Paper A2"',{...context,projects}).title,'Check proof');
  const both=P.parseTask('Compare Paper A2 and Witt filtration',{...context,projects});
  assert.equal(both.project,'');
  assert.ok(both.warnings.length>0);
  const duplicate=P.parseTask('Check proof #Paper A2',{...context,projects:[...projects,{id:'p3',title:'Paper A2'}]});
  assert.equal(duplicate.project,'');
  assert.ok(duplicate.title.includes('Paper A2'));
  const unmatched=P.parseTask('Check proof #Unknown',{...context,projects});
  assert.equal(unmatched.project,'');
  assert.ok(unmatched.title.endsWith('#Unknown'));
});

const history=[1,2,3].map((n)=>task('h'+n,'Read a methods paper',{planKind:'reading',status:'Done',minutes:30,completedEstimate:30,actualMinutes:60,doneDate:'2026-12-0'+n}));

test('estimates require measured effort on three comparable completed tasks',()=>{
  const candidate={title:'Read new paper',planKind:'reading',role:'Research'};
  assert.equal(P.estimateDuration(candidate,{tasks:history.slice(0,2)}).source,'default');
  const learned=P.estimateDuration(candidate,{tasks:history});
  assert.equal(learned.minutes,60);
  assert.equal(learned.sampleCount,3);
  assert.equal(learned.source,'history');
  assert.equal(P.estimateDuration({...candidate,minutes:45},{tasks:history}).minutes,90);
  assert.equal(P.estimateDuration(candidate,{tasks:history.map(item=>({...item,actualMinutes:0}))}).source,'default');
  assert.equal(P.estimateDuration(candidate,{tasks:history.map(item=>({...item,example:true}))}).source,'default');
  assert.equal(P.estimateDuration({title:'Prove lemma'},{tasks:history}).source,'default');
  assert.equal(P.parseTask('Read new paper',{...context,tasks:history}).minutes,60);
  assert.equal(P.parseTask('Read new paper for 20 min',{...context,tasks:history}).minutes,20);
});

test('logged effort supports estimates without asking for tags or duplicate totals',()=>{
  const tasks=history.map(({actualMinutes,...item})=>item);
  const logs=tasks.flatMap(item=>[
    {task:item.id,kind:'Focus',minutes:50,seconds:3000},
    {task:item.id,kind:'Task done',minutes:500},
    {task:item.id,kind:'Effort',minutes:10}
  ]);
  assert.equal(P.estimateDuration({title:'Read something'},{tasks,logs}).minutes,60);
  assert.equal(P.estimateDuration({title:'Read something'},{tasks:tasks.map(item=>({...item,actualMinutes:40})),logs}).minutes,40);
});

test('new work budgets function before setup and learn only from recorded days',()=>{
  assert.equal(P.suggestResearchBudget({today}).minutes,240);
  assert.equal(P.suggestResearchBudget({today,teaching:90}).minutes,150);
  assert.equal(P.suggestResearchBudget({today,target:0,teaching:90}).minutes,150);
  assert.equal(P.suggestResearchBudget({today,target:180,teaching:90}).minutes,90);
  const days=[{date:'2026-11-30',research:120},{date:'2026-11-23',research:150},{date:'2026-11-16',research:180}];
  const learned=P.suggestResearchBudget({today,days});
  assert.equal(learned.minutes,150);
  assert.equal(learned.source,'history');
  assert.equal(learned.sampleCount,3);
  assert.equal(P.suggestResearchBudget({today,days:days.slice(1)}).source,'default');
  assert.equal(P.suggestResearchBudget({today,days,rest:true}).minutes,0);
  assert.equal(P.suggestResearchBudget({today,days,teaching:60}).minutes,90);
  assert.equal(P.suggestResearchBudget({today,days:[...days,{date:'2026-11-09',research:900,rest:true},{date:'2026-12-08',research:900}]}).minutes,150);
});

test('manual daily totals replace logs, while unrecorded days do not count as zero',()=>{
  const logs=['2026-12-01','2026-12-02','2026-12-03'].map(date=>({date,role:'Research',kind:'Focus',minutes:200}));
  const days=Object.fromEntries(logs.map(log=>[log.date,{research:60,teaching:0}]));
  assert.equal(P.suggestResearchBudget({today,logs,days}).minutes,60);
  assert.equal(P.suggestResearchBudget({today,days:{'2026-12-01':{budget:60}}}).source,'default');
  assert.equal(P.suggestResearchBudget({today,logs,days:{...days,'2026-12-02':{research:0}}}).minutes,60);
});

test('teaching patterns are learned from three matching weekdays without settings',()=>{
  const date='2026-12-08', dates=['2026-11-17','2026-11-24','2026-12-01'];
  const logs=dates.map((day,index)=>({date:day,kind:'Effort',role:'Teaching',minutes:[90,120,120][index]}));
  const inferred=P.suggestTeaching(date,{today,logs});
  assert.equal(inferred.minutes,120);
  assert.equal(inferred.weekday,'Tuesday');
  assert.equal(inferred.sampleCount,3);
  assert.equal(P.suggestTeaching(date,{today,logs:logs.slice(0,2)}),null);
  assert.equal(P.suggestTeaching('2026-12-09',{today,logs}),null);
  assert.equal(P.suggestTeaching(date,{today,logs:[...logs,{date:'2026-12-08',kind:'Effort',role:'Teaching',minutes:900}]}).minutes,120);
  const manual=Object.fromEntries(dates.map(day=>[day,{teaching:0}]));
  assert.equal(P.suggestTeaching(date,{today,logs,days:manual}).minutes,0);
  assert.equal(P.suggestTeaching(date,{today,logs,restDays:['2026-12-01']}),null);
});

test('teaching logs use linked roles and explicit historical totals without counting examples',()=>{
  const dates=['2026-11-17','2026-11-24','2026-12-01'];
  const tasks=[task('class','Teach',{role:'Teaching'}),task('demo','Teach',{role:'Teaching',example:true})];
  const logs=dates.flatMap(date=>[
    {date,task:'class',kind:'Focus',minutes:50,seconds:3600},
    {date,task:'class',kind:'Effort',minutes:30},
    {date,task:'demo',kind:'Focus',minutes:200}
  ]);
  assert.equal(P.suggestTeaching('2026-12-08',{today,tasks,logs}).minutes,90);
  assert.equal(P.suggestTeaching('2026-12-08',{today,tasks,logs,days:dates.map(date=>({date,teaching:45}))}).minutes,45);
});

test('research commitments count unlinked effort and exclude examples or other roles',()=>{
  const tasks=[task('example','Example work',{example:true,planDate:today,minutes:60}),task('class','Teach',{role:'Teaching',status:'Done'})];
  const logs=[
    {date:today,kind:'Effort',minutes:90},
    {date:today,kind:'Writing',minutes:30},
    {date:today,kind:'Focus',minutes:300,seconds:3600},
    {date:today,kind:'Focus',minutes:500,seconds:0},
    {date:today,kind:'Reflection',minutes:500},
    {date:today,kind:'Effort',minutes:500,role:'Personal'},
    {date:today,kind:'Effort',minutes:500,task:'class'},
    {date:today,kind:'Effort',minutes:500,task:'example'},
    {date:today,kind:'Effort',minutes:500,example:true},
    {date:'2026-12-06',kind:'Effort',minutes:500}
  ];
  assert.deepEqual(P.researchCommitment({today,tasks,logs}),{spentMinutes:180,reservedMinutes:0,committedMinutes:180});
  const filteredPlan=P.suggestDayPlan({today,tasks:[...tasks,task('new','New work',{minutes:90})],logs,budgetMinutes:240});
  assert.equal(filteredPlan.suggestions.length,0);
  assert.equal(filteredPlan.remainingMinutes,60);
  assert.equal(filteredPlan.spentMinutes,180);
  assert.equal(filteredPlan.reservedMinutes,0);
  assert.equal(filteredPlan.committedMinutes,180);
});

test('partial same-task effort reduces its remaining reservation without counting twice',()=>{
  const tasks=[task('ongoing','Continue proof',{planDate:today,minutes:90}),task('new','New task',{minutes:30})];
  const logs=[{date:today,kind:'Focus',task:'ongoing',minutes:30}];
  assert.deepEqual(P.researchCommitment({today,tasks,logs}),{spentMinutes:30,reservedMinutes:60,committedMinutes:90});
  const plan=P.suggestDayPlan({today,tasks,logs,budgetMinutes:120});
  assert.equal(plan.suggestions[0].taskId,'new');
  assert.equal(plan.suggestions[0].startTime,'10:00');
  assert.equal(plan.plannedMinutes,90);
  assert.equal(plan.committedMinutes,90);
  assert.equal(plan.remainingMinutes,0);
});

test('completed work releases its reservation but preserves actual recorded effort',()=>{
  const tasks=[task('done','Finished proof',{planDate:today,status:'Done',minutes:120}),task('unlogged','Finished review',{planDate:today,status:'Done',minutes:30})];
  const logs=[{date:today,kind:'Focus',task:'done',minutes:45}];
  assert.deepEqual(P.researchCommitment({today,tasks,logs}),{spentMinutes:45,reservedMinutes:0,committedMinutes:45});
  assert.deepEqual(P.researchCommitment({today,tasks,logs:[]}),{spentMinutes:0,reservedMinutes:0,committedMinutes:0});
  assert.deepEqual(P.researchCommitment({today,tasks,logs:[...logs,{date:today,kind:'Effort',minutes:15}]}),{spentMinutes:60,reservedMinutes:0,committedMinutes:60});
});

test('manual daily totals replace logs, preserve pending work and make zero authoritative',()=>{
  const tasks=[task('ongoing','Continue proof',{planDate:today,minutes:90}),task('done','Finished review',{planDate:today,status:'Done',minutes:60})];
  const logs=[{date:today,kind:'Focus',task:'ongoing',minutes:30},{date:today,kind:'Effort',minutes:15}];
  assert.deepEqual(P.researchCommitment({today,tasks,logs,dailyResearchMinutes:120}),{spentMinutes:120,reservedMinutes:60,committedMinutes:180});
  assert.deepEqual(P.researchCommitment({today,tasks,logs,dailyResearchMinutes:0}),{spentMinutes:0,reservedMinutes:90,committedMinutes:90});
  const correction=P.researchCommitment({today,tasks,logs,dailyResearchMinutes:30});
  assert.equal(correction.spentMinutes,30);
  assert.equal(correction.reservedMinutes,70);
  assert.equal(correction.committedMinutes,100);
  const before=JSON.stringify({tasks,logs});
  const plan=P.suggestDayPlan({today,tasks,logs,budgetMinutes:240,dailyResearchMinutes:120});
  assert.equal(plan.spentMinutes,120);
  assert.equal(plan.reservedMinutes,60);
  assert.equal(plan.committedMinutes,180);
  assert.equal(plan.remainingMinutes,60);
  assert.equal(JSON.stringify({tasks,logs}),before);
});

test('daily plans respect the budget and preserve existing and future reservations',()=>{
  const tasks=[
    task('already','Write existing task',{minutes:60,planDate:today,startTime:'09:00'}),
    task('future','Future task',{minutes:30,planDate:'2026-12-08'}),
    task('waiting','Blocked task',{minutes:15,status:'Waiting'}),
    task('done','Completed task',{minutes:15,status:'Done'}),
    task('big','Large task',{minutes:90}),
    task('due','Due task',{minutes:30,date:today}),
    task('next','Next action',{minutes:30}),
    task('last','Extra action',{minutes:30})
  ];
  const original=JSON.stringify(tasks);
  const plan=P.suggestDayPlan({today,tasks,budgetMinutes:120});
  assert.deepEqual(plan.suggestions.map(item=>item.taskId),['due','next']);
  assert.equal(plan.plannedMinutes,60);
  assert.equal(plan.remainingMinutes,0);
  assert.equal(plan.suggestions[0].startTime,'10:00');
  assert.equal(plan.suggestions[0].reason,'Due today');
  assert.equal(JSON.stringify(tasks),original);
  assert.equal(P.suggestDayPlan({today,tasks,budgetMinutes:0}).suggestions.length,0);
});

test('busy events and all-day absences prevent overlapping suggestions',()=>{
  const tasks=[task('one','Read a paper',{minutes:60,planKind:'reading'}),task('two','Write a page',{minutes:60})];
  const events=[{date:today,startTime:'09:00',endTime:'10:00'},{date:today,startTime:'09:30',endTime:'10:30'}];
  const plan=P.suggestDayPlan({today,tasks,budgetMinutes:120,busyEvents:events});
  assert.equal(plan.suggestions[0].startTime,'10:30');
  assert.equal(plan.suggestions[1].startTime,'11:30');
  const away=[{allDay:true,startDate:today,endDate:'2026-12-08'}];
  assert.equal(P.suggestDayPlan({today,tasks,budgetMinutes:120,busyEvents:away}).suggestions.length,0);
  assert.equal(P.suggestDayPlan({today,tasks,busyEvents:[{...away[0],busy:false}]}).suggestions[0].startTime,'09:00');
});

test('planning a future day never moves a task deliberately assigned to an earlier date',()=>{
  const tasks=[task('tomorrow','Tomorrow commitment',{planDate:'2026-12-08',minutes:30}),task('free','Unscheduled work',{minutes:30})];
  const proposal=P.suggestDayPlan({today:'2026-12-14',tasks,budgetMinutes:240});
  assert.deepEqual(proposal.suggestions.map(item=>item.taskId),['free']);
  assert.equal(tasks[0].planDate,'2026-12-08');
});

test('an untimed reservation that cannot fit prevents piling more work into gaps',()=>{
  const tasks=[task('reserved','Two-hour research block',{planDate:today,minutes:120}),task('new','New short task',{minutes:15})];
  const busyEvents=[{date:today,startTime:'10:00',endTime:'17:00'}];
  const proposal=P.suggestDayPlan({today,tasks,budgetMinutes:240,busyEvents});
  assert.deepEqual(proposal.suggestions,[]);
  assert.deepEqual(proposal.unplacedTaskIds,['reserved']);
  assert.ok(proposal.skipped.some(item=>item.reason.includes('Existing planned work')));
});

test('absolute calendar instants and current time work in the device timezone',()=>{
  const tasks=[task('one','Write page',{minutes:30})];
  const start=+new Date(today+'T14:00:00'), end=+new Date(today+'T15:00:00');
  const now=+new Date(today+'T13:56:00');
  const plan=P.suggestDayPlan({today,tasks,now,busyEvents:[{start,end}]});
  assert.equal(plan.suggestions[0].startTime,'15:00');
  assert.equal(P.suggestDayPlan({today,tasks,now:+new Date(today+'T18:00:00')}).suggestions.length,0);
});

test('explicit priorities and saved restart notes rank candidates',()=>{
  const tasks=[task('first','First task',{minutes:30}),task('resume','Resume proof',{minutes:30}),task('priority','High priority',{minutes:30,primaryDay:today})];
  const plan=P.suggestDayPlan({today,tasks,budgetMinutes:60,logs:[{task:'resume',restartNote:'Check the missing hypothesis'}]});
  assert.deepEqual(plan.suggestions.map(item=>item.taskId),['priority','resume']);
});

test('task durations are not silently changed and small work stays bounded by suggestions',()=>{
  const tasks=[...history,task('read','Read paper',{minutes:20,planKind:'reading'}),task('mail','Reply email',{role:'Service',planKind:'small',minutes:15}),task('mail2','Reply colleague',{role:'Service',planKind:'small',minutes:15}),task('mail3','Book room',{role:'Service',planKind:'small',minutes:15})];
  const plan=P.suggestDayPlan({today,tasks,budgetMinutes:20,maintenanceLimit:2});
  assert.equal(plan.suggestions[0].minutes,20);
  assert.equal(plan.suggestions.length,3);
  assert.equal(plan.remainingMinutes,0);
});

test('a preferred work time is suggested only after at least three similar sessions',()=>{
  const tasks=[task('reading','Read paper',{planKind:'reading',minutes:30})];
  const logs=[1,2,3].map(i=>({task:'reading',kind:'Focus',date:'2026-12-0'+i,startTime:'11:00'}));
  assert.equal(P.suggestDayPlan({today,tasks,logs}).suggestions[0].startTime,'11:00');
  assert.equal(P.suggestDayPlan({today,tasks,logs:logs.slice(0,2)}).suggestions[0].startTime,'09:00');
  assert.ok(P.suggestDayPlan({today,tasks,logs}).suggestions[0].reason.includes('3 similar sessions'));
});

test('recurring completions lead to a proposal, without creating tasks',()=>{
  const completed=['2026-11-20','2026-11-27','2026-12-04'].map((date,index)=>task('repeat'+index,'Grade tutorials',{status:'Done',doneDate:date,role:'Teaching',planKind:'small'}));
  const original=JSON.stringify(completed);
  const suggestions=P.suggestRecurringTasks(completed,{today});
  assert.equal(suggestions.length,1);
  assert.equal(suggestions[0].repeat,'Weekly');
  assert.equal(suggestions[0].sampleCount,3);
  assert.equal(suggestions[0].nextDate,'2026-12-11');
  assert.equal(JSON.stringify(completed),original);
  assert.equal(P.suggestRecurringTasks(completed.slice(1),{today}).length,0);
  assert.equal(P.suggestRecurringTasks([...completed,task('scheduled','Grade tutorials',{repeat:'Weekly'})],{today}).length,0);
  const open=task('open','Grade tutorials');
  assert.equal(P.suggestRecurringTasks([...completed,open],{today})[0].taskId,'open');
});

test('project organization neither invents projects nor overrides existing links',()=>{
  const projects=[{id:'p1',title:'Paper A2'},{id:'p2',title:'Witt filtration'}];
  const tasks=[task('good','Draft Paper A2'),task('multiple','Compare Paper A2 and Witt filtration'),task('assigned','Draft Paper A2',{project:'p2'}),task('milestone','Draft Paper A2',{milestone:'m1'}),task('none','Draft new paper')];
  const result=P.suggestProjectLinks(tasks,projects,{milestones:[{id:'m1',project:'p1'}]});
  assert.deepEqual(result.map(item=>[item.taskId,item.projectId]),[['good','p1']]);
  assert.equal(P.suggestProjectLinks(tasks,[]).length,0);
});

test('repeated carry-over offers an actionable starter and preserves the original task',()=>{
  const original=task('proof','Prove the comparison lemma',{carryCount:3,minutes:90});
  const before=JSON.stringify(original), proposal=P.suggestSmallerStep(original,{today});
  assert.equal(proposal.minutes,5);
  assert.ok(proposal.title.startsWith('Write the first unresolved step'));
  assert.equal(proposal.sampleCount,3);
  assert.equal(JSON.stringify(original),before);
  assert.equal(P.suggestSmallerStep({...original,carryCount:1},{today}),null);
  assert.equal(P.suggestSmallerStep({...original,status:'Done'},{today}),null);
  const withResponse=P.suggestSmallerStep({...original,response:'Check the definition of flatness'},{today});
  assert.equal(withResponse.title,'Check the definition of flatness');
  assert.ok(P.suggestSmallerStep(task('old','Read old paper',{lastTouched:'2026-11-01'}),{today}));
});

test('a six-hour budget remains unchanged when explicitly allowing a one-hour task after five and a half hours',()=>{
  const tasks=[task('reserved','Existing work',{planDate:today,startTime:'09:00',minutes:330}),task('extra','Write final proof',{minutes:60})];
  const options={today,tasks,budgetMinutes:360,workStart:'09:00',workEnd:'17:00'};
  const before=JSON.stringify(options);
  const normal=P.suggestDayPlan(options);
  assert.equal(normal.suggestions.length,0);
  assert.equal(normal.committedMinutes,330);
  assert.equal(normal.remainingMinutes,30);
  const override=P.suggestDayPlan({...options,allowOverBudget:true});
  assert.equal(override.suggestions.length,1);
  assert.equal(override.suggestions[0].taskId,'extra');
  assert.equal(override.suggestions[0].minutes,60);
  assert.equal(override.suggestions[0].startTime,'14:30');
  assert.equal(override.budgetMinutes,360);
  assert.equal(override.committedMinutes+override.addedMinutes,390);
  assert.equal(override.remainingMinutes,0);
  assert.ok(override.suggestions[0].reason.includes('Beyond your research budget'));
  assert.equal(JSON.stringify(options),before);
  // An override never overrides the calendar or silently moves existing work.
  const blocked=P.suggestDayPlan({...options,allowOverBudget:true,busyEvents:[{date:today,startTime:'14:30',endTime:'17:00'}]});
  assert.equal(blocked.suggestions.length,0);
  assert.equal(P.suggestDayPlan({...options,budgetMinutes:0,allowOverBudget:true}).suggestions[0].minutes,60);
});

test('recorded research counts toward the target but explicit extra tasks retain their full duration',()=>{
  const tasks=[task('extra','Write final proof',{minutes:60})],logs=[{date:today,kind:'Effort',role:'Research',minutes:330}];
  const options={today,tasks,logs,budgetMinutes:360};
  assert.equal(P.suggestDayPlan(options).suggestions.length,0);
  const plan=P.suggestDayPlan({...options,allowOverBudget:true});
  assert.equal(plan.spentMinutes,330);
  assert.equal(plan.addedMinutes,60);
  assert.equal(plan.committedMinutes+plan.addedMinutes-plan.budgetMinutes,30);
});

test('checking and reopening a one-hour task releases and restores its remaining estimate without changing the budget',()=>{
  const existing=task('existing','Existing research',{planDate:today,minutes:330});
  const extra=task('extra','Write final proof',{planDate:today,minutes:60});
  const tasks=[existing,extra],options={today,tasks,budgetMinutes:360};
  assert.deepEqual(P.researchCommitment(options),{spentMinutes:0,reservedMinutes:390,committedMinutes:390});
  extra.status='Done';
  assert.deepEqual(P.researchCommitment(options),{spentMinutes:0,reservedMinutes:330,committedMinutes:330});
  const logs=[{date:today,kind:'Task done',task:'extra'}];
  assert.deepEqual(P.researchCommitment({...options,logs}),{spentMinutes:0,reservedMinutes:330,committedMinutes:330});
  assert.equal(P.suggestDayPlan(options).remainingMinutes,30);
  extra.status='Next';
  assert.deepEqual(P.researchCommitment(options),{spentMinutes:0,reservedMinutes:390,committedMinutes:390});
  assert.equal(options.budgetMinutes,360);
});

test('finishing a partly timed task removes only unworked reservation; reopening does not double count effort',()=>{
  const t=task('hour','An hour of work',{planDate:today,minutes:60}),logs=[{date:today,kind:'Focus',task:'hour',seconds:1200,minutes:20}];
  const options={today,tasks:[t],logs};
  assert.deepEqual(P.researchCommitment(options),{spentMinutes:20,reservedMinutes:40,committedMinutes:60});
  t.status='Done';
  assert.deepEqual(P.researchCommitment(options),{spentMinutes:20,reservedMinutes:0,committedMinutes:20});
  assert.deepEqual(P.researchCommitment({...options,dailyResearchMinutes:0}),{spentMinutes:0,reservedMinutes:0,committedMinutes:0});
  t.status='Next';
  assert.deepEqual(P.researchCommitment(options),{spentMinutes:20,reservedMinutes:40,committedMinutes:60});
});

test('finished timed tasks no longer block a future suggestion slot',()=>{
  const tasks=[task('finished','Finished early',{planDate:today,startTime:'09:00',minutes:60,status:'Done'}),task('new','Next proof',{minutes:60})];
  const plan=P.suggestDayPlan({today,tasks,budgetMinutes:60,workStart:'09:00',workEnd:'10:00'});
  assert.equal(plan.plannedMinutes,0);
  assert.equal(plan.suggestions.length,1);
  assert.equal(plan.suggestions[0].taskId,'new');
  assert.equal(plan.suggestions[0].startTime,'09:00');
});

test('meeting appointments parse separately from arranging one or preparing for it',()=>{
  const parsed=P.parseTask('Meet with my advisor tomorrow at 14:30 for 45 minutes',context);
  assert.deepEqual([parsed.role,parsed.planDate,parsed.startTime,parsed.minutes],['Meeting','2026-12-08','14:30',45]);
  for(const name of ['Meeting with a collaborator','Team meeting','Supervisor meeting','Meeting']) {
    const m=P.parseTask(name,context);
    assert.equal(m.role,'Meeting');
    assert.equal(m.minutes,30);
  }
  assert.equal(P.parseTask('Schedule a meeting',context).role,'Service');
  assert.equal(P.parseTask('Prepare for a meeting',context).role,'Research');
  assert.equal(P.parseTask('Read the meeting notes',context).role,'Research');
});

test('a meeting blocks its time once and does not consume research or admin limits',()=>{
  const tasks=[task('m','Group meeting',{role:'Meeting',planKind:'small',planDate:today,startTime:'09:00',minutes:60}),
    task('tba','Unscheduled check-in',{role:'Meeting',planKind:'small',minutes:30}),
    task('a','Send agenda',{role:'Service',planKind:'small',minutes:10}),
    task('r','Read paper',{minutes:60})];
  const options={today,tasks,maintenanceLimit:1,budgetMinutes:60,startTime:'09:00',endTime:'11:10'};
  const result=P.suggestDayPlan(options);
  assert.deepEqual(result.suggestions.map(x=>[x.taskId,x.startTime]),[['a','10:00'],['r','10:10']]);
  assert.equal(P.researchCommitment(options).committedMinutes,0);
  assert.equal(result.addedMinutes,60);
});

test('bare weekdays use the selected planner week while explicit dates retain their meaning',()=>{
  const selected={today:'2027-01-01',calendarDay:'2027-01-08'};
  const parse=title=>P.parseTask(title,selected);
  assert.equal(parse('Check notes Friday').planDate,'2027-01-08');
  assert.equal(parse('Check notes on Mon at 9 am').planDate,'2027-01-04');
  assert.equal(parse('Check notes Sunday').planDate,'2027-01-10');
  assert.equal(parse('Check notes today').planDate,'2027-01-01');
  assert.equal(parse('Check notes tomorrow').planDate,'2027-01-02');
  assert.equal(parse('Check notes 2027-01-18').planDate,'2027-01-18');
  assert.equal(parse('Check notes Friday due Sunday').date,'2027-01-03');
  assert.equal(P.parseTask('Check notes Monday',{...selected,calendarDay:selected.today}).planDate,'2027-01-04');
});
