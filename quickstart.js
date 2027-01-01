'use strict';

// Small, optional entry points over the existing workspace records.
let pendingDayPlan=null;

function primarySection(page) {
  if(['projects','roadmap','pipeline'].includes(page)) return 'projects';
  if(['calendar','tasks','advisor'].includes(page)) return 'calendar';
  if(['log','wellbeing'].includes(page)) return 'log';
  if(page==='reading') return 'reading';
  if(['today','focus','room'].includes(page)) return 'today';
  return '';
}
function contextNavigation() {
  const group=primarySection(active);
  const links=group==='projects'?[['projects','Projects'],['roadmap','Milestones']]:
    group==='calendar'?[['calendar','Calendar'],['tasks','All tasks'],['advisor','Meeting notes']]:
    group==='log'?[['log','Progress'],['wellbeing','Wellbeing']]:[];
  if(!links.length) return '';
  return '<nav class="context-nav" aria-label="'+e(group==='projects'?'Project tools':group==='calendar'?'Calendar tools':'Progress tools')+'">'+
    links.map(([key,label])=>'<button type="button" class="chip-button'+(active===key?' selected':'')+'" data-action="page" data-value="'+key+'"'+(active===key?' aria-current="page"':'')+'>'+e(label)+'</button>').join('')+'</nav>';
}
function projectsHomeView() {
  return projectsView()+projectSuggestionsPanel();
}

function meetingFields(item={},quick=false) {
  return '<fieldset class="meeting-fields" data-meeting-fields hidden disabled><legend>Meeting details</legend>'+
    field('Attendees','attendees',item.attendees,{placeholder:'Names only, no invitations sent'})+
    '<details class="details-options"'+(quick?'':' open')+'><summary>Agenda and notes</summary><div class="form-grid">'+
    area('Questions','questions',item.questions,'What do we need to decide?',false,2)+
    area('Materials and links','materials',item.materials,'Paper, slides or call link',false,2)+
    area('Notes and next actions','notes',item.notes,'One follow-up per line',false,3)+'</div></details></fieldset>';
}
function quickTaskForm({compact=false,preset={}}={}) {
  const previewId='quick-preview-'+id();
  const type=select('Work type','quickKind',[['auto','Automatic'],['deep','Research'],['reading','Reading'],['Meeting','Meeting'],['Teaching','Teaching'],['Service','Admin'],['Personal','Personal']],'auto');
  const details=pair(select('When','quickWhen',[['auto','Automatic'],['today','Today'],['tomorrow','Tomorrow'],['later','Keep for later'],['date','Choose a date']],'auto'),
    field('Minutes (optional)','minutes','',{type:'number',min:1,max:720,placeholder:'Automatic'}))+
    '<div data-quick-date hidden>'+field('Work date','quickDate',preset.planDate||today(),{type:'date',min:today()})+'</div>'+
    pair(field('Planned start time (optional)','quickStart',preset.startTime||'',{type:'time'}),
      field('Due date (optional)','quickDue','',{type:'date'}))+
    meetingFields({},true)+
    select('Project','quickProject',[['auto','Suggest from the task'],['','No project'],...refs('projects').slice(1)],'auto');
  return '<form class="quick-task-form" data-form="quick-task" data-preset="'+e(JSON.stringify(preset))+'">'+
    field(compact?'Add to your day':'What will you work on?','idea',preset.title||'',{required:true,maxLength:1000,placeholder:'Read one section for 30 min',describedBy:previewId})+
    '<div class="quick-line">'+type+'<div class="quick-preview" id="'+e(previewId)+'" data-quick-preview aria-live="polite" aria-atomic="true">Today · 30 min · Research</div></div>'+
    '<p class="budget-notice" data-quick-budget role="status" hidden></p>'+
    '<details class="details-options quick-options"><summary>Adjust details</summary><div class="form-grid">'+details+'</div></details>'+
    '<p class="error-text" data-error role="alert" hidden></p><div class="quick-actions">'+
    '<button class="btn primary" type="submit" value="add">Add task</button><button class="btn secondary" type="submit" value="start">'+glyph('play')+'Start now</button>'+
    '<button class="btn ghost" type="submit" value="later">Save for later</button></div></form>';
}
function quickTaskPanel(compact=false) {
  const welcome=compact?'':'<div class="quick-welcome"><h2>Start with one thing.</h2>'+
    '<button type="button" class="chip-button" data-action="try-task">Try an example</button></div>';
  return '<section class="panel quick-entry'+(compact?' compact-entry':'')+'">'+welcome+quickTaskForm({compact})+'</section>';
}
function quickTaskDialog(preset=calendarTaskPreset()) {
  if(viewMode!=='normal') return captureDialog();
  dialog('Add task',quickTaskForm({preset}));
  updateQuickTaskPreview($('[data-form="quick-task"]',modal));
}
function quickTaskCandidate(target,data) {
  const preset=JSON.parse(target.dataset.preset||'{}');
  const parsed=QuodProductivity.parseTask(data.idea||'',{today:today(),defaultDate:today(),calendarDay:active==='calendar'?preset.planDate:undefined,projects:state.projects,tasks:state.tasks,logs:state.logs});
  const recognized=arr(parsed.recognized);
  const candidate={...preset,...parsed};
  // The project the user opened is stronger evidence than a name in the title.
  // An explicit project suffix or the project selector can still override it.
  if(preset.project&&!recognized.some(x=>x.field==='project'&&x.source==='typed')) candidate.project=preset.project;
  if(preset.milestone) candidate.milestone=preset.milestone;
  if(preset.section) candidate.section=preset.section;
  if(preset.paper) candidate.paper=preset.paper;
  if(preset.minutes&&!recognized.some(x=>x.field==='minutes'&&x.source==='typed')) candidate.minutes=preset.minutes;
  if(preset.planDate!==undefined&&!recognized.some(x=>x.field==='planDate')) candidate.planDate=preset.planDate;
  if(preset.role&&!recognized.some(x=>x.field==='role'&&x.source==='typed')) candidate.role=preset.role;
  if(preset.planKind&&!recognized.some(x=>x.field==='planKind'&&x.source==='typed')) candidate.planKind=preset.planKind;
  if(data.quickWhen==='today') candidate.planDate=today();
  if(data.quickWhen==='tomorrow') candidate.planDate=fromToday(1);
  if(data.quickWhen==='later') candidate.planDate='';
  if(data.quickWhen==='date') candidate.planDate=data.quickDate;
  if(data.intent==='later') candidate.planDate='';
  candidate.startTime=candidate.planDate?(data.quickStart||candidate.startTime):'';
  if(hasText(data.minutes)) candidate.minutes=Number(data.minutes);
  if(data.quickKind&&data.quickKind!=='auto') {
    candidate.role=['deep','reading'].includes(data.quickKind)?'Research':data.quickKind;
    candidate.planKind=['deep','reading'].includes(data.quickKind)?data.quickKind:'small';
    candidate.tag=data.quickKind==='reading'?'Reading':data.quickKind==='deep'?'Research':data.quickKind==='Service'?'Admin':data.quickKind;
    candidate.category=data.quickKind==='deep'?'research':data.quickKind.toLowerCase();
    if(!hasText(data.minutes)&&!preset.minutes&&!recognized.some(x=>x.field==='minutes'&&x.source==='typed')) {
      candidate.estimate=QuodProductivity.estimateDuration({...candidate,minutes:undefined},{tasks:state.tasks,logs:state.logs});
      candidate.minutes=candidate.estimate.minutes;
    }
  }
  if(data.quickProject!=='auto'&&data.quickProject!==undefined) {
    candidate.project=data.quickProject;
    if(!candidate.project) {candidate.milestone='';candidate.section='';}
  }
  if(candidate.project) {
    const milestone=find('milestones',candidate.milestone);
    if(milestone?.project&&milestone.project!==candidate.project) candidate.milestone='';
    if(candidate.section&&!arr(find('projects',candidate.project)?.sections).some(section=>section.id===candidate.section)) candidate.section='';
  }
  if(data.quickDue) candidate.date=data.quickDue;
  candidate.role=roles.includes(candidate.role)?candidate.role:'Research';
  candidate.planKind=candidate.role==='Research'?(candidate.planKind==='reading'?'reading':'deep'):'small';
  candidate.minutes=Number(candidate.minutes)||25;
  if(candidate.role==='Meeting'){
    for(const field of ['attendees','questions','materials','notes'])if(hasText(data[field]))candidate[field]=data[field];
  }
  candidate.status='Next';
  candidate.quickPlanned=true;
  return candidate;
}
// A budget forecasts workload; it must never change a chosen task duration.
function quickBudgetMessage(candidate) {
  if(!hasText(candidate.title)||candidate.role!=='Research'||!validDay(candidate.planDate)||
     !Number.isInteger(candidate.minutes)||candidate.minutes<1||candidate.minutes>720) return '';
  const budget=researchBudget(candidate.planDate);
  const projected=researchCommitmentFor(candidate.planDate).committedMinutes+candidate.minutes;
  if(projected<=budget) return '';
  return 'With this task: '+workDuration(Math.ceil(projected))+' of '+workDuration(budget)+' budget · '+
    workDuration(Math.ceil(projected-budget))+' over budget. You can still add or start it.';
}
function quickTaskSummary(candidate) {
  const workDate=candidate.planDate===today()?'Today':displayDate(candidate.planDate);
  const schedule=candidate.planDate?workDate+(candidate.startTime?' at '+candidate.startTime:''):'Saved for later';
  return [schedule,
    workDuration(candidate.minutes),candidate.planKind==='reading'?'Reading':candidate.role==='Service'?'Admin':candidate.role,
    find('projects',candidate.project)?.title,candidate.date?'Due '+displayDate(candidate.date):'',
    candidate.repeat&&candidate.repeat!=='None'?candidate.repeat:''].filter(Boolean).join(' · ');
}
function meetingConflict(candidate) {
  if(candidate.role!=='Meeting'||!validDay(candidate.planDate)||!validTime(candidate.startTime))return '';
  const day=candidate.planDate,start=QuodCalendar.stampForDay(day,candidate.startTime),end=start+candidate.minutes*60000;
  const overlap=QuodCalendar.collectItems(state,{from:day,to:shift(day,2)}).find(item=>{
    if(!item.busy||item.collection==='tasks'&&item.recordId===candidate.id)return false;
    if(item.allDay)return item.endDate>day&&(item.startDate<=day||end>QuodCalendar.stampForDay(shift(day,1),'00:00'));
    return item.start<end&&item.end>start;
  });
  return overlap?'Overlaps “'+overlap.title+'”. You can still save the meeting.':'';
}
function updateMeetingConflict(form) {
  const notice=$('[data-meeting-conflict]',form);
  if(!notice)return;
  const edit=form.dataset.form==='record';
  const id=edit?split(form.dataset.key)[1]:form.dataset.key;
  const fields=form.elements;
  const warning=meetingConflict({id,role:edit?fields.role.value:'Meeting',
    planDate:(edit?fields.planDate:fields.date).value,startTime:fields.startTime.value,minutes:Number(fields.minutes.value)});
  if(notice.textContent!==warning)notice.textContent=warning;
  notice.hidden=!warning;
}
function updateQuickTaskPreview(target) {
  if(!target) return;
  target.elements.quickDate.disabled=target.elements.quickWhen.value!=='date';
  target.elements.quickStart.disabled=target.elements.quickWhen.value==='later';
  const data=readForm(target), candidate=quickTaskCandidate(target,data);
  const meeting=candidate.role==='Meeting',extra=$('[data-meeting-fields]',target);
  extra.hidden=extra.disabled=!meeting;
  const toggle=$('.quick-options > summary',target);
  const label=meeting?'Time, attendees and notes':'Adjust details';
  if(toggle.textContent!==label)toggle.textContent=label;
  const add=$('button[value="add"]',target);
  const action=meeting?'Add meeting':'Add task';
  if(add.textContent!==action)add.textContent=action;
  target.elements.quickDate.required=data.quickWhen==='date';
  const preview=$('[data-quick-preview]',target);
  const summary=quickTaskSummary(candidate)+(!hasText(data.minutes)&&candidate.estimate?.source==='history'?' · '+candidate.estimate.reason:'')+(candidate.warnings?.length?' · '+candidate.warnings.join(' '):'');
  if(preview.textContent!==summary) preview.textContent=summary;
  const notice=$('[data-quick-budget]',target), warning=meetingConflict(candidate)||quickBudgetMessage(candidate);
  if(notice.textContent!==warning) notice.textContent=warning;
  notice.hidden=!warning;
  const start=$('button[value="start"]',target);
  start.disabled=Boolean(candidate.planDate&&candidate.planDate!==today());
  start.title=start.disabled?'Choose today to start this task now.':'';
  $('[data-quick-date]',target).hidden=data.quickWhen!=='date';
  const duration=$('[name="minutes"]',target);
  duration.placeholder=String(candidate.minutes);
}
function allQuickTaskPreviews() {
  for(const form of workspace.querySelectorAll('[data-form="quick-task"]')) updateQuickTaskPreview(form);
}

function workBudgetExplanation(date) {
  const logs=workLogsByDay(), day=workDay(date,logs), suggestion=suggestWork(day,workHistory(logs));
  if(state.workHours.days[date]?.budget!=null) return 'Your budget for this date.';
  return [suggestion?.basis||'A starting estimate. Adjust it at any time.',day.teachingBasis].filter(Boolean).join(' ');
}
function plannerEvents(date) {
  return QuodCalendar.collectItems(state,{from:date,to:shift(date,1)}).filter(item=>item.source==='import'||item.kind==='Meeting');
}
function todayCalendarPanel() {
  const day=today(),shown=new Set(state.tasks.filter(t=>onBoard(t)&&t.role==='Meeting'&&t.planDate===day).map(t=>t.id));
  const entries=plannerEvents(day).filter(item=>item.collection!=='tasks'||!shown.has(item.recordId));
  if(!entries.length) return '';
  return panel('On your calendar',QuodCalendar.itemsOnDay(entries,today()).slice(0,4).map(item=>listRow(item.title,txt(calendarTime(item)),
    item.source==='quod'?iconButton('Edit '+item.title,'edit','edit',frag(item.collection,item.recordId)):'')).join(''),
    {action:button('Open','page','calendar','ghost')});
}
function plannerBudget(date) {
  const base=researchBudget(date);
  const events=plannerEvents(date);
  // Calendar events constrain actual time slots; recurring teaching has already
  // reduced the research budget. Do not subtract the same class twice.
  const calendar=loadCalendar(state.calendar);
  const busy=QuodCalendar.busyMinutes(events,date,{workStart:calendar.workStart,workEnd:calendar.workEnd});
  const span=(QuodCalendar.stampForDay(date,calendar.workEnd)-QuodCalendar.stampForDay(date,calendar.workStart))/60000;
  return {minutes:Math.min(base,Math.max(0,span-busy)),events,startTime:calendar.workStart,endTime:calendar.workEnd};
}
function makeDaySuggestion(date=today(),allowOverBudget=false) {
  const budget=plannerBudget(date);
  return QuodProductivity.suggestDayPlan({today:date,now:Date.now(),dailyResearchMinutes:state.workHours.days[date]?.research,tasks:state.tasks,logs:state.logs,projects:state.projects,
    budgetMinutes:budget.minutes,allowOverBudget,maintenanceLimit,busyEvents:budget.events,startTime:budget.startTime,endTime:budget.endTime});
}
function suggestDayDialog(date=today(),allowOverBudget=false) {
  const result=makeDaySuggestion(date,allowOverBudget);
  pendingDayPlan={...result,date,allowOverBudget};
  const toggle=button(allowOverBudget?'Only suggest within budget':'Include work beyond budget',
    allowOverBudget?'suggest-day-within':'suggest-day-over',date,'secondary');
  const projected=result.committedMinutes+result.addedMinutes, target=researchBudget(date);
  const budgetNote=allowOverBudget&&projected>target?
    txt('Adding every proposed task would put the day at '+workDuration(Math.ceil(projected))+' of '+workDuration(target)+' budget · '+workDuration(Math.ceil(projected-target))+' over budget. Your budget stays unchanged.','budget-notice'):'';

  const rows=result.suggestions.map((item,index)=>{
    const task=find('tasks',item.taskId);
    if(!task) return '';
    return '<label class="plan-suggestion"><input type="checkbox" name="plan-'+index+'" checked><span><strong>'+e(task.title)+'</strong><span class="meta">'+
      e([item.startTime,workDuration(item.minutes),item.reason].filter(Boolean).join(' · '))+'</span></span></label>';
  }).join('');
  dialog('Suggested plan for '+(date===today()?'today':displayDate(date)),rows?form('apply-day-plan',
    txt('Choose what to add. Existing plans stay where you put them.','muted')+budgetNote+rows+
    txt('Suggested times use your '+loadCalendar(state.calendar).workStart+'–'+loadCalendar(state.calendar).workEnd+' workday and calendar events. You can change each task afterward.','meta')+
    '<div>'+toggle+'</div>','Add selected tasks'):
    txt('No unscheduled work fits the current suggestion settings. You can still add work manually, or change which tasks Quod suggests.','muted')+
    '<div class="form-actions">'+toggle+cancel()+button('Try tomorrow','suggest-day-tomorrow',date,'secondary')+button('All tasks','page-from-dialog','tasks','ghost')+'</div>');
}
function dismissedSuggestion(key) { return arr(state.support.dismissedSuggestions).includes(key); }
function smartSuggestionsPanel() {
  const candidates=state.tasks.filter(openAction);
  const split=candidates.map(task=>({task,suggestion:QuodProductivity.suggestSmallerStep(task,{today:today()})})).find(x=>x.suggestion&&!dismissedSuggestion('split:'+x.task.id));
  const recurring=QuodProductivity.suggestRecurringTasks(state.tasks,{today:today()}).find(x=>!dismissedSuggestion('repeat:'+(x.taskId||x.title)));
  const pieces=[];
  if(split) pieces.push('<div class="suggestion-row"><div><h3>'+e(split.task.title)+'</h3>'+txt(split.suggestion.reason,'meta')+'</div><div class="inline wrap-inline">'+
    button('Try a smaller step','suggest-smaller',split.task.id,'secondary')+button('Dismiss','dismiss-suggestion','split:'+split.task.id,'ghost')+'</div></div>');
  if(recurring) pieces.push('<div class="suggestion-row"><div><h3>'+e(recurring.title)+'</h3>'+txt(recurring.reason,'meta')+'</div><div class="inline wrap-inline">'+
    button('Repeat this task','suggest-repeat',recurring.taskId||recurring.title,'secondary')+button('Dismiss','dismiss-suggestion','repeat:'+(recurring.taskId||recurring.title),'ghost')+'</div></div>');
  return pieces.length?panel('A useful next step',pieces.join(''),{className:'subtle'}):'';
}
function resumeWorkPanel() {
  const log=[...state.logs].reverse().find(item=>item.restartNote&&!item.returnTask&&!dismissedSuggestion('resume:'+item.id));
  if(!log) return '';
  return panel('Pick up where you left off',txt(log.restartNote,'format')+txt(find('projects',log.restartProject)?.title,'meta')+
    '<div class="inline wrap-inline compact">'+button('Resume this work','resume-quick',log.id,'secondary','play')+
    button('Dismiss','dismiss-suggestion','resume:'+log.id,'ghost')+'</div>');
}
function projectSuggestionsPanel() {
  const suggestions=QuodProductivity.suggestProjectLinks(state.tasks,state.projects,{milestones:state.milestones}).filter(item=>!dismissedSuggestion('project:'+item.taskId+':'+item.projectId));
  if(!suggestions.length) return '';
  return '<div class="section-gap">'+panel('Suggested project links',suggestions.slice(0,8).map(item=>listRow(find('tasks',item.taskId)?.title||item.title,
    txt('Add to '+(find('projects',item.projectId)?.title||'project')+' · '+item.reason),
    button('Link task','accept-project-link',frag(item.taskId,item.projectId),'secondary')+
    button('Dismiss','dismiss-suggestion','project:'+item.taskId+':'+item.projectId,'ghost'))).join(''))+'</div>';
}
function suggestedStarter(key) {
  const task=find('tasks',key);
  const suggestion=task&&QuodProductivity.suggestSmallerStep(task,{today:today()});
  if(!suggestion) return;
  quickTaskDialog({title:suggestion.title,minutes:suggestion.minutes||5,project:task.project||'',milestone:task.milestone||'',section:task.section||'',parent:task.id});
}
function suggestedRepeat(key) {
  const item=QuodProductivity.suggestRecurringTasks(state.tasks,{today:today()}).find(value=>(value.taskId||value.title)===key);
  if(!item) return;
  const task=find('tasks',item.taskId), existing=task&&openAction(task)?task:null;
  const planned=existing&&validDay(existing.planDate)?existing.planDate:'';
  const timing=planned?txt('Already planned for '+displayDate(planned)+'. This date will stay the same.','meta'):
    field('Next work date','date',item.nextDate&&item.nextDate>=today()?item.nextDate:fromToday(1),{type:'date',min:today(),required:true});
  dialog('Repeat this task',form('accept-repeat',txt(item.title,'plan-question')+txt(item.reason,'muted')+
    select('Repeat after completion','repeat',['Daily','Weekly','Monthly'],item.repeat||'Weekly')+
    timing+(existing?.date?txt('The due date stays '+displayDate(existing.date)+'.','meta'):''),
    existing?'Enable repeat':'Add repeating task','',key));
}

async function quickstartSubmit(method,target,data) {
  if(method==='quick-task') {
    const candidate=quickTaskCandidate(target,data);
    requireActionText(candidate.title);
    if(candidate.title.length>1000) throw Error('Keep a task under 1,000 characters.');
    if(!Number.isInteger(candidate.minutes)||candidate.minutes<1||candidate.minutes>720) throw Error('Choose a duration between 1 and 720 minutes.');
    if(candidate.startTime&&!validTime(candidate.startTime)) throw Error('Choose a valid planned start time.');
    if(data.intent==='start') {
      if(state.focus.status!=='idle') throw Error('A session is already running. Add this task to start it later.');
      if(state.support.park) return closeParkDialog(),true;
      if(candidate.planDate&&candidate.planDate!==today()) throw Error('Choose today to start this task now.');
      candidate.planDate=today();
    }
    if(candidate.project&&!find('projects',candidate.project)) candidate.project='';
    const {recognized,warnings,raw,...values}=candidate;
    const task={...values,id:id(),created:Date.now(),updated:Date.now(),lastTouched:today()};
    ensureSlot(task,task.planDate);
    state.tasks.push(task);
    const preset=JSON.parse(target.dataset.preset||'{}');
    if(preset.resumeLog){const log=find('logs',preset.resumeLog);if(log) log.returnTask=task.id;}
    if(modal.open) closeDialog();
    if(data.intent==='start') startPlanned(task.id);
    else {
      const prefix=task.role==='Meeting'?'Meeting added to ':'Added to ';
      commitTaskPlan(task,task.planDate?prefix+(task.planDate===today()?'today':displayDate(task.planDate))+'.':
        active==='calendar'?'Saved in Unscheduled.':'Saved for later in All tasks.');
    }
    return true;
  }
  if(method==='apply-day-plan') {
    if(!pendingDayPlan) throw Error('Generate a fresh suggestion.');
    const selected=pendingDayPlan.suggestions.filter((_,index)=>data['plan-'+index]==='on');
    if(!selected.length) throw Error('Choose at least one task.');
    const day=pendingDayPlan.date;
    if(!validDay(day)||day<today()) throw Error('This plan is out of date. Close this window and request a fresh plan.');
    const current=makeDaySuggestion(day,pendingDayPlan.allowOverBudget===true).suggestions;
    const proposals=selected.map(item=>{
      const live=current.find(value=>value.taskId===item.taskId);
      const task=find('tasks',item.taskId);
      if(!task||!live||task.planDate===day||!openAction(task)) throw Error('Your tasks changed. Close this window and request a fresh plan.');
      if(live.planDate!==item.planDate||live.startTime!==item.startTime||live.minutes!==item.minutes) throw Error('This suggestion has changed. Close this window and request a fresh plan before adding tasks.');
      return {task,values:{planDate:day,startTime:item.startTime||'',minutes:item.minutes,quickPlanned:true,updated:Date.now()}};
    });
    for(const {task,values} of proposals){Object.assign(task,values);touchTask(task);clearDecision(task);}
    pendingDayPlan=null;
    closeDialog();commitTaskPlan(proposals[0].task,'Added '+proposals.length+' tasks to '+(day===today()?'today':displayDate(day))+'.');
    return true;
  }
  if(method==='accept-repeat') {
    const key=target.dataset.key;
    const suggestion=QuodProductivity.suggestRecurringTasks(state.tasks,{today:today()}).find(value=>(value.taskId||value.title)===key);
    if(!suggestion||!['Daily','Weekly','Monthly'].includes(data.repeat)) throw Error('This suggestion is no longer available.');
    const reference=find('tasks',suggestion.taskId)||state.tasks.find(task=>task.title===suggestion.title);
    const existing=reference&&openAction(reference)?reference:null;
    const planned=existing&&validDay(existing.planDate)?existing.planDate:data.date;
    const task={...existing,id:existing?.id||id(),title:suggestion.title,role:reference?.role||'Research',planKind:taskKind(reference),status:'Next',
      minutes:reference?.minutes||25,project:reference?.project||'',repeat:data.repeat,date:existing?.date||'',planDate:planned,quickPlanned:true,
      created:existing?.created||Date.now(),updated:Date.now(),lastTouched:today()};
    ensureSlot(task,task.planDate);
    if(existing) {Object.assign(existing,task);clearDecision(existing);touchTask(existing);}
    else state.tasks.push(task);
    state.support.dismissedSuggestions=[...arr(state.support.dismissedSuggestions),'repeat:'+key];
    closeDialog();commit(existing?'Repeat enabled.':'Repeating task added.');
    return true;
  }
  return false;
}
const quickstartActions={
  'try-task':()=>{
    const input=document.querySelector('.quick-entry input[name="idea"]');
    if(!input)return;
    if(!input.value){
      input.value='Draft the first paragraph for 25 minutes';
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.select();
    }
    input.focus();
  },
  'quick-task':()=>quickTaskDialog(),
  'quick-capture':()=>quickTaskDialog(),
  'show-timer':()=>document.getElementById('today-timer')?.scrollIntoView({block:'center',behavior:'smooth'}),
  'suggest-day':()=>suggestDayDialog(),
  'suggest-day-over':date=>suggestDayDialog(validDay(date)?date:today(),true),
  'suggest-day-within':date=>suggestDayDialog(validDay(date)?date:today(),false),
  'suggest-day-tomorrow':date=>suggestDayDialog(shift(validDay(date)?date:today(),1)),
  'suggest-smaller':suggestedStarter,
  'suggest-repeat':suggestedRepeat,
  'dismiss-suggestion':key=>{state.support.dismissedSuggestions=[...arr(state.support.dismissedSuggestions),key].slice(-300);commit();},
  'accept-project-link':value=>{
    const [taskId,projectId]=split(value),task=find('tasks',taskId),project=find('projects',projectId);
    if(!task||!project||taskProject(task)) return;
    task.project=project.id;task.updated=Date.now();commit('Task linked to '+project.title+'.');
  },
  'resume-quick':key=>{
    const log=find('logs',key);
    if(log)quickTaskDialog({title:log.restartNote,project:log.restartProject||'',resumeLog:log.id});
  },
  'page-from-dialog':page=>{closeDialog();go(page);}
};
