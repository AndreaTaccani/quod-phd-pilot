'use strict';

// Small, optional entry points over the existing workspace records.
let pendingDayPlan=null;

function primarySection(page) {
  if(['projects','tasks','roadmap','pipeline'].includes(page)) return 'projects';
  if(['calendar','advisor'].includes(page)) return 'calendar';
  if(['log','wellbeing'].includes(page)) return 'log';
  if(page==='reading') return 'reading';
  if(['today','focus','room'].includes(page)) return 'today';
  return '';
}
function contextNavigation() {
  const group=primarySection(active);
  const links=group==='projects'?[['projects','Projects'],['tasks','All tasks'],['roadmap','Milestones'],['pipeline','Publications & funding']]:
    group==='calendar'?[['calendar','Calendar'],['advisor','Meeting notes']]:
    group==='log'?[['log','Progress'],['wellbeing','Wellbeing']]:[];
  if(!links.length) return '';
  return '<nav class="context-nav" aria-label="'+e(quodText(group==='projects'?'Project tools':group==='calendar'?'Calendar tools':'Progress tools'))+'">'+
    links.map(([key,label])=>'<button type="button" class="chip-button'+(active===key?' selected':'')+'" data-action="page" data-value="'+key+'"'+(active===key?' aria-current="page"':'')+'>'+e(quodText(label))+'</button>').join('')+'</nav>';
}
function projectsHomeView() {
  return projectsView()+projectSuggestionsPanel();
}

function quickTaskForm({compact=false,preset={}}={}) {
  const previewId='quick-preview-'+id();
  const details=pair(select(quodText("When"),'quickWhen',quodChoices([['auto','Use the text, otherwise today'],['today','Today'],['tomorrow','Tomorrow'],['later','Keep for later'],['date','Choose a date']]),'auto'),
    field(quodText("Minutes (optional)"),'minutes','',{type:'number',min:1,max:720,placeholder:'Automatic'}))+
    '<div data-quick-date hidden>'+field(quodText("Work date"),'quickDate',preset.planDate||today(),{type:'date',min:today()})+'</div>'+
    pair(select(quodText("Work type"),'quickKind',quodChoices([['auto','Choose from the text'],['deep','Research'],['reading','Reading'],['Teaching','Teaching'],['Service','Admin'],['Personal','Personal']]),'auto'),
      select(quodText("Project"),'quickProject',[...quodChoices([['auto','Suggest from the task'],['','No project']]),...refs('projects').slice(1)],'auto'))+
    field(quodText("Due date (optional)"),'quickDue','',{type:'date'});
  return '<form class="quick-task-form" data-form="quick-task" data-preset="'+e(JSON.stringify(preset))+'">'+
    field(compact?'Add to your day':'What will you work on?','idea',preset.title||'',{required:true,maxLength:1000,placeholder:'Read one section tomorrow for 30 minutes',describedBy:previewId})+
    '<div class="quick-preview" id="'+e(previewId)+'" data-quick-preview aria-live="polite" aria-atomic="true">Today · 30 min · Research</div>'+
    '<p class="budget-notice" data-quick-budget role="status" hidden></p>'+
    '<details class="details-options quick-options"><summary>'+e(quodText("Adjust details"))+'</summary><div class="form-grid">'+details+'</div></details>'+
    '<p class="error-text" data-error role="alert" hidden></p><div class="quick-actions">'+
    '<button class="btn primary" type="submit" value="add">'+e(quodText("Add task"))+'</button><button class="btn secondary" type="submit" value="start">'+glyph('play')+e(quodText('Start now'))+'</button>'+
    '<button class="btn ghost" type="submit" value="later">'+e(quodText("Save for later"))+'</button></div></form>';
}
function quickTaskPanel(compact=false) {
  return '<section class="panel quick-entry'+(compact?' compact-entry':'')+'">'+(!compact?'<h2>'+e(quodText("Start with one thing."))+'</h2><p class="muted">'+e(quodText("A task is enough. Everything else can wait."))+'</p>':'')+quickTaskForm({compact})+'</section>';
}
function quickTaskDialog(preset={}) {
  if(viewMode!=='normal') return captureDialog();
  dialog(quodText("Add task"),quickTaskForm({preset}));
  updateQuickTaskPreview($('[data-form="quick-task"]',modal));
}
function quickTaskCandidate(target,data) {
  const preset=JSON.parse(target.dataset.preset||'{}');
  const original=data.idea||'', localized=QuodPreferences.normalizeTaskSuffix(original,QuodPreferences.language());
  const context={today:today(),defaultDate:today(),projects:state.projects,tasks:state.tasks,logs:state.logs};
  let parsed=QuodProductivity.parseTask(localized.text,context);
  // If normalization fails to be consumed completely, keep the user's original text.
  if(localized.suffixes.length&&parsed.title!==localized.body)parsed=QuodProductivity.parseTask(original,context);
  else parsed.raw=original;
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
  return quodText('With this task:')+' '+workDuration(Math.ceil(projected))+' '+quodText('of')+' '+workDuration(budget)+' '+quodText('budget')+' · '+
    workDuration(Math.ceil(projected-budget))+' '+quodText('over budget')+'. '+quodText('You can still add or start it.');
}
function quickTaskSummary(candidate) {
  return [candidate.planDate?candidate.planDate===today()?quodText('Today'):displayDate(candidate.planDate):quodText('Saved for later'),
    workDuration(candidate.minutes),quodText(candidate.planKind==='reading'?'Reading':candidate.role),
    find('projects',candidate.project)?.title,candidate.date?quodText('Due')+' '+displayDate(candidate.date):'',
    candidate.repeat&&candidate.repeat!=='None'?quodText(candidate.repeat):''].filter(Boolean).join(' · ');
}
function updateQuickTaskPreview(target) {
  if(!target) return;
  target.elements.quickDate.disabled=target.elements.quickWhen.value!=='date';
  const data=readForm(target), candidate=quickTaskCandidate(target,data);
  const preview=$('[data-quick-preview]',target);
  const summary=quickTaskSummary(candidate)+(!hasText(data.minutes)&&candidate.estimate?.source==='history'?' · '+quodText(candidate.estimate.reason):'')+(candidate.warnings?.length?' · '+candidate.warnings.map(quodText).join(' '):'');
  if(preview.textContent!==summary) preview.textContent=summary;
  const notice=$('[data-quick-budget]',target), warning=quickBudgetMessage(candidate);
  if(notice.textContent!==warning) notice.textContent=warning;
  notice.hidden=!warning;
  const start=$('button[value="start"]',target);
  start.disabled=Boolean(candidate.planDate&&candidate.planDate!==today());
  start.title=start.disabled?quodText('Choose today to start this task now.'):'';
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
  const entries=QuodCalendar.collectItems(state,{from:today(),to:fromToday(1)}).filter(item=>item.source==='import'||item.kind==='Meeting');
  if(!entries.length) return '';
  return panel(quodText("On your calendar"),entries.slice(0,4).map(item=>listRow(item.title,txt(item.allDay?'All day':
    Number.isFinite(item.start)?new Date(item.start).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):item.startTime||''))).join(''),
    {action:button(quodText("Open"),'page','calendar','ghost')});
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
    txt(quodText("Choose what to add. Existing plans stay where you put them."),'muted')+budgetNote+rows+
    txt('Suggested times use your '+loadCalendar(state.calendar).workStart+'–'+loadCalendar(state.calendar).workEnd+' workday and calendar events. You can change each task afterward.','meta')+
    '<div>'+toggle+'</div>','Add selected tasks'):
    txt(quodText("No unscheduled work fits the current suggestion settings. You can still add work manually, or change which tasks Quod suggests."),'muted')+
    '<div class="form-actions">'+toggle+cancel()+button(quodText("Try tomorrow"),'suggest-day-tomorrow',date,'secondary')+button(quodText("All tasks"),'page-from-dialog','tasks','ghost')+'</div>');
}
function dismissedSuggestion(key) { return arr(state.support.dismissedSuggestions).includes(key); }
function smartSuggestionsPanel() {
  const candidates=state.tasks.filter(openAction);
  const split=candidates.map(task=>({task,suggestion:QuodProductivity.suggestSmallerStep(task,{today:today()})})).find(x=>x.suggestion&&!dismissedSuggestion('split:'+x.task.id));
  const recurring=QuodProductivity.suggestRecurringTasks(state.tasks,{today:today()}).find(x=>!dismissedSuggestion('repeat:'+(x.taskId||x.title)));
  const pieces=[];
  if(split) pieces.push('<div class="suggestion-row"><div><h3>'+e(split.task.title)+'</h3>'+txt(split.suggestion.reason,'meta')+'</div><div class="inline wrap-inline">'+
    button(quodText("Try a smaller step"),'suggest-smaller',split.task.id,'secondary')+button(quodText("Dismiss"),'dismiss-suggestion','split:'+split.task.id,'ghost')+'</div></div>');
  if(recurring) pieces.push('<div class="suggestion-row"><div><h3>'+e(recurring.title)+'</h3>'+txt(recurring.reason,'meta')+'</div><div class="inline wrap-inline">'+
    button(quodText("Repeat this task"),'suggest-repeat',recurring.taskId||recurring.title,'secondary')+button(quodText("Dismiss"),'dismiss-suggestion','repeat:'+(recurring.taskId||recurring.title),'ghost')+'</div></div>');
  return pieces.length?panel(quodText("A useful next step"),pieces.join(''),{className:'subtle'}):'';
}
function resumeWorkPanel() {
  const log=[...state.logs].reverse().find(item=>item.restartNote&&!item.returnTask&&!dismissedSuggestion('resume:'+item.id));
  if(!log) return '';
  return panel(quodText("Pick up where you left off"),txt(log.restartNote,'format')+txt(find('projects',log.restartProject)?.title,'meta')+
    '<div class="inline wrap-inline compact">'+button(quodText("Resume this work"),'resume-quick',log.id,'secondary','play')+
    button(quodText("Dismiss"),'dismiss-suggestion','resume:'+log.id,'ghost')+'</div>');
}
function projectSuggestionsPanel() {
  const suggestions=QuodProductivity.suggestProjectLinks(state.tasks,state.projects,{milestones:state.milestones}).filter(item=>!dismissedSuggestion('project:'+item.taskId+':'+item.projectId));
  if(!suggestions.length) return '';
  return '<div class="section-gap">'+panel(quodText("Suggested project links"),suggestions.slice(0,8).map(item=>listRow(find('tasks',item.taskId)?.title||item.title,
    txt('Add to '+(find('projects',item.projectId)?.title||'project')+' · '+item.reason),
    button(quodText("Link task"),'accept-project-link',frag(item.taskId,item.projectId),'secondary')+
    button(quodText("Dismiss"),'dismiss-suggestion','project:'+item.taskId+':'+item.projectId,'ghost'))).join(''))+'</div>';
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
    field(quodText("Next work date"),'date',item.nextDate&&item.nextDate>=today()?item.nextDate:fromToday(1),{type:'date',min:today(),required:true});
  dialog(quodText("Repeat this task"),form('accept-repeat',txt(item.title,'plan-question')+txt(item.reason,'muted')+
    select(quodText("Repeat after completion"),'repeat',['Daily','Weekly','Monthly'],item.repeat||'Weekly')+
    timing+(existing?.date?txt('The due date stays '+displayDate(existing.date)+'.','meta'):''),
    existing?'Enable repeat':'Add repeating task','',key));
}

async function quickstartSubmit(method,target,data) {
  if(method==='quick-task') {
    const candidate=quickTaskCandidate(target,data);
    requireActionText(candidate.title);
    if(candidate.title.length>1000) throw Error('Keep a task under 1,000 characters.');
    if(!Number.isInteger(candidate.minutes)||candidate.minutes<1||candidate.minutes>720) throw Error(quodText("Choose a duration between 1 and 720 minutes."));
    if(data.intent==='start') {
      if(state.focus.status!=='idle') throw Error('A session is already running. Add this task to start it later.');
      if(state.support.park) return closeParkDialog(),true;
      if(candidate.planDate&&candidate.planDate!==today()) throw Error(quodText("Choose today to start this task now."));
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
    else commit(task.planDate?'Added to '+(task.planDate===today()?'today':displayDate(task.planDate))+'.':'Saved for later in All tasks.');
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
    closeDialog();commit('Added '+proposals.length+' tasks to '+(day===today()?'today':displayDate(day))+'.');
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
