'use strict';

function taskProject(task) {
  return find('projects',task.project)||find('projects',find('milestones',task.milestone)?.project);
}
function taskProjectSection(task, project=taskProject(task)) {
  if(!project||!task.section) return null;
  return arr(project.sections).find(section=>section.id===task.section)||null;
}
function projectSectionChoices(project) {
  return [['','No section'],...arr(find('projects',project)?.sections).map(section=>[section.id,section.title])];
}
function taskSectionField(task) {
  if(!state.projects.some(project=>arr(project.sections).length)) return '';
  const project=taskProject(task);
  const choices=projectSectionChoices(project?.id);
  return '<div data-task-section'+(choices.length===1?' hidden':'')+'>'+select('Project section','section',choices,task.section)+'</div>';
}
function syncTaskSection(form) {
  const wrapper=$('[data-task-section]',form);
  if(!wrapper) return;
  const section=$('[name=section]',wrapper);
  const project=$('[name=project]',form)?.value||find('milestones',$('[name=milestone]',form).value)?.project;
  const choices=projectSectionChoices(project);
  section.innerHTML=options(choices,section.value);
  wrapper.hidden=choices.length===1;
}
function projectTaskList(tasks,label='Actions') {
  if(!tasks.length) return '';
  return '<details class="details-options compact"><summary>'+e(label)+' ('+tasks.length+')</summary>'+tasks.map(task=>taskRow(task,true)).join('')+'</details>';
}
function projectsView() {
  const items=[...state.projects].sort((a,b)=>(a.status==='Done')-(b.status==='Done')||a.title.localeCompare(b.title));
  const groups=new Map();
  for(const task of state.tasks){
    if(task.archivedAt) continue;
    const project=taskProject(task);
    if(!project) continue;
    const section=taskProjectSection(task,project);
    const key=section||project;
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(task);
  }
  return heading('Research','',button('Add project','new','projects','primary','plus'))+
    '<div class="stack">'+(items.map(project=>{
      const milestones=state.milestones.filter(m=>m.project===project.id).sort(dateOrder);
      const sections=arr(project.sections);
      const nested=sections.map(section=>'<section class="project-section" data-project-section="'+e(section.id)+'"><div class="project-section-head"><h3>'+e(section.title)+'</h3>'+
        '<div class="inline wrap-inline">'+button('Add action','section-action',section.id,'ghost','plus')+edit('projectSections',section)+'</div></div>'+
        projectTaskList(groups.get(section)||[])+'</section>').join('');
      const restart=[...state.logs].reverse().find(log=>log.restartProject===project.id && log.restartNote);
      const resume=restart?'<section class="project-restart"><h3>Resume this project</h3>'+txt(restart.restartNote,'format')+
        txt([displayDate(restart.date),restart.title].filter(Boolean).join(' · '),'meta')+
        '<div class="inline wrap-inline">'+external('Open source',restart.restartUrl)+button('Plan next block','resume-project',restart.id,'secondary','calendar')+'</div></section>':'';
      const goal=projectWeekGoal(project,startOfWeek());
      const direction=[['Objective',project.outcome],['Question',project.researchQuestion],['This month',project.monthFocus],['This week',goal]]
        .filter(([,v])=>hasText(v)).map(([label,v])=>'<div><dt>'+label+'</dt><dd class="format">'+e(v)+'</dd></div>').join('');
      const organize='<details class="details-options compact"><summary>Sections and milestones'+(sections.length+milestones.length?' · '+(sections.length+milestones.length):'')+'</summary>'+
        '<div class="inline wrap-inline">'+button('Add section','project-section',project.id,'ghost','plus')+button('Add milestone','project-milestone',project.id,'ghost','plus')+'</div>'+
        milestones.map(m=>listRow(m.title,txt([m.status,displayDate(m.date)].filter(Boolean).join(' · '),'meta'),edit('milestones',m))).join('')+nested+'</details>';
      return panel(project.title,(direction?'<dl class="research-direction">'+direction+'</dl>':'')+resume+
        '<div class="inline wrap-inline compact">'+button(goal?'View week':'Plan week','weekly-project',project.id,'secondary','calendar')+
        button('Add action','project-action',project.id,'secondary','plus')+
        (project.verification?button('Programma di ricerca','pr-project',project.id,'ghost','compass'):'')+'</div>'+
        projectOutcomeLine(project)+projectTaskList(groups.get(project)||[],sections.length?'Unsectioned actions':'Actions')+organize,
        {action:'<div class="inline">'+badge(project.status||'Planned')+edit('projects',project)+'</div>',className:'project-card'});
    }).join('')||panel('Start a project',empty('Add a project for a paper, a thesis chapter, or an experiment. You can link existing work from its editor.')))+'</div>';
}

const workLimit=16*60;
const defaultResearchBudget=4*60;
const workWeekdays=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const workMinutes=value=>Number.isInteger(value)&&value>=0&&value<=workLimit?value:null;
function loadWorkHours(raw) {
  const teaching=Array.from({length:7},(_,index)=>workMinutes(raw?.teaching?.[index])??0);
  const days={};
  for(const [date,day] of Object.entries(raw?.days??{})){
    if(!validDay(date)) continue;
    const teaching=workMinutes(day?.teaching), research=workMinutes(day?.research), budget=workMinutes(day?.budget);
    if(teaching!==null||research!==null||budget!==null) days[date]={teaching,research,budget};
  }
  const teachingConfigured=teaching.map((minutes,index)=>raw?.teachingConfigured?.[index]===true||minutes>0);
  return {target:workMinutes(raw?.target)??0,teaching,teachingConfigured,days};
}
function workDayIndex(date) {return (dateIn(date).getDay()+6)%7;}
function workRestDay(date) {return state.rest.includes(date)||(state.settings.weekends&&workDayIndex(date)>=5);}
function workLogsByDay() {
  const days=new Map();
  const tasks=new Map(state.tasks.map(task=>[task.id,task]));
  for(const log of state.logs){
    if(!['Focus','Effort','Writing'].includes(log.kind)||!validDay(log.date)) continue;
    const task=tasks.get(log.task);
    if(task?.example||state.sample&&log.id==='l3'&&log.created===3) continue;
    const role=log.role||task?.role||'Research';
    if(role!=='Research'&&role!=='Teaching') continue;
    const minutes=Number.isFinite(log.seconds)?log.seconds/60:Number(log.minutes);
    if(!Number.isFinite(minutes)||minutes<=0) continue;
    const day=days.get(log.date)||{Research:0,Teaching:0};
    day[role]+=minutes;
    days.set(log.date,day);
  }
  return days;
}
function workDay(date,logs) {
  const override=state.workHours.days[date], logged=logs.get(date);
  const weekday=workDayIndex(date);
  const configured=state.workHours.teachingConfigured?.[weekday]||state.workHours.teaching[weekday]>0;
  const learned=date>=today()&&override?.teaching==null&&!configured?QuodProductivity.suggestTeaching(date,{days:state.workHours.days,logs:state.logs,tasks:state.tasks,today:today(),restDays:state.rest}):null;
  return {
    date, rest:workRestDay(date),
    research:override?.research??(logged?.Research>0?Math.min(workLimit,Math.round(logged.Research)):null),
    teaching:override?.teaching??Math.min(workLimit,Math.max(state.workHours.teaching[weekday],learned?.minutes||0,Math.round(logged?.Teaching??0))),
    teachingBasis:learned?.reason||''
  };
}
function workHistory(logs) {
  const cutoff=fromToday(-56), end=today();
  return [...new Set([...logs.keys(),...Object.keys(state.workHours.days)])].filter(date=>date>=cutoff&&date<end)
    .sort().reverse().map(date=>workDay(date,logs)).filter(day=>day.research!==null&&!day.rest);
}
function typicalWork(days) {
  const values=days.slice(0,8).map(day=>day.research).sort((a,b)=>a-b);
  if(values.length<3) return null;
  const middle=Math.floor(values.length/2);
  return {minutes:values.length%2?values[middle]:(values[middle-1]+values[middle])/2,count:values.length};
}
function suggestWork(day,history) {
  if(day.rest) return {minutes:0,basis:'This is marked as a rest day.'};
  const similar=history.filter(prev=>Boolean(prev.teaching)===Boolean(day.teaching)&&Math.abs(prev.teaching-day.teaching)<=60);
  const weekday=typicalWork(similar.filter(prev=>workDayIndex(prev.date)===workDayIndex(day.date)));
  const comparable=weekday??typicalWork(similar);
  const teachingLabel=day.teaching?'days with similar teaching hours':'days without teaching';
  if(comparable){
    return {minutes:Math.round(comparable.minutes/15)*15,basis:'Based on '+comparable.count+' recorded '+(weekday?workWeekdays[workDayIndex(day.date)]+'s like this one':teachingLabel)+'.'};
  }
  const usual=day.teaching?typicalWork(history.filter(prev=>!prev.teaching)):null;
  const minutes=Math.round(Math.max(0,(usual?.minutes??(state.workHours.target||defaultResearchBudget))-day.teaching)/15)*15;
  const basis=usual?'Based on '+usual.count+' days without teaching, adjusted for teaching time.':
    day.teaching?'Starting estimate, adjusted for teaching time.':state.workHours.target?'Your starting target. Quod adapts after three comparable recorded days.':'Starting estimate of 4 h. Quod adapts after three comparable recorded days.';
  return {minutes,basis};
}
function workDuration(minutes) {
  const hours=Math.floor(minutes/60), remainder=minutes%60;
  return hours?hours+' h'+(remainder?' '+remainder+' min':''):minutes+' min';
}
function researchBudget(date,logs=workLogsByDay(),history=workHistory(logs)) {
  const override=state.workHours.days[date]?.budget;
  if(override!=null) return override;
  const day=workDay(date,logs);
  return suggestWork(day,history)?.minutes??Math.max(0,(state.workHours.target||defaultResearchBudget)-day.teaching);
}
function plannedResearchMinutes(tasks) {
  return tasks.filter(task=>openAction(task)&&researchBlock(task)).reduce((total,task)=>total+num(task.minutes),0);
}
function researchCommitmentFor(date) {
  return QuodProductivity.researchCommitment({today:date,tasks:state.tasks,logs:state.logs,dailyResearchMinutes:state.workHours.days[date]?.research});
}
function researchPlanSummary(tasks,budget,date=today(),compact=false) {
  const commitment=researchCommitmentFor(date);
  const total=workDuration(Math.ceil(commitment.committedMinutes))+' of '+workDuration(budget)+' budget';
  const over=commitment.committedMinutes>budget?' · '+workDuration(Math.ceil(commitment.committedMinutes-budget))+' over budget':'';
  const remaining=compact?'':workDuration(Math.ceil(commitment.reservedMinutes))+' remaining planned, ';
  return total+over+' · '+remaining+workDuration(Math.round(commitment.spentMinutes))+' recorded';
}
function workHoursPanel() {
  const logs=workLogsByDay(), day=workDay(today(),logs), suggestion=suggestWork(day,workHistory(logs));
  const main=day.rest?'Rest day':suggestion?(suggestion.minutes?workDuration(suggestion.minutes)+' suggested for research':'No research time suggested'):'Research time';
  const recorded=[day.teaching?workDuration(day.teaching)+' teaching':'',day.research!==null?workDuration(day.research)+' research recorded':''].filter(Boolean);
  return panel('Work hours',txt(main,'work-hours-value')+
    txt(recorded.join(' · '),'meta')+
    txt(suggestion?.basis||(!state.workHours.target?'A starting estimate is ready. Work hours are optional.':''),'meta compact')+
    '<div class="inline wrap-inline compact">'+button('Edit today’s hours','work-day',day.date,'secondary')+
    button('Work hours settings','work-hours','','ghost')+'</div>',{className:'subtle'});
}
function workWeekSummary(date,tasks,logs,history) {
  const day=workDay(date,logs), suggestion=date>=today()?suggestWork(day,history):null;
  const summary=[day.rest?'Rest day':'',day.teaching?workDuration(day.teaching)+' teaching':'',
    suggestion?(suggestion.minutes?workDuration(suggestion.minutes)+' suggested research':'No research time suggested'):'',
    date>=today()?researchPlanSummary(tasks,researchBudget(date,logs,history),date):'',
    day.research!==null?workDuration(day.research)+' research recorded':''].filter(Boolean);
  return '<div class="inline wrap-inline compact work-day-summary">'+txt(summary.join(' · '),'meta')+
    button('Edit hours','work-day',date,'ghost')+'</div>';
}
const hoursField=(label,name,value,options={})=>field(label,name,value,{type:'number',min:0,max:16,step:0.25,...options});
function workHoursDialog() {
  const {target,teaching}=state.workHours;
  dialog('Work hours settings',form('work-hours',hoursField('Research hours on a day without teaching','target',target?target/60:'',{placeholder:'e.g. 4'})+
    txt('Quod learns from research time you log or enter as a daily total. It uses your suggested hours as the planning budget for research and reading. Leave the target blank for a starting budget of '+workDuration(defaultResearchBudget)+' before teaching. Days with no records and rest days stay out of the estimate.','meta')+
    '<fieldset class="goal-fields"><legend>Recurring teaching hours</legend><div class="form-pair">'+
    workWeekdays.map((day,index)=>hoursField(day,'teaching'+index,state.workHours.teachingConfigured?.[index]||teaching[index]?teaching[index]/60:'',{placeholder:'0'})).join('')+'</div></fieldset>',
    'Save work hours'));
}
function workDayDialog(date) {
  if(!validDay(date)) return;
  const override=state.workHours.days[date];
  const current=workDay(date,workLogsByDay());
  const canRecord=date<=today();
  dialog('Hours for '+displayDate(date,{weekday:'short',month:'short',day:'numeric'}),form('work-day',
    hoursField('Teaching hours for this date','teaching',override?.teaching!=null?override.teaching/60:'',{placeholder:String(current.teaching/60)})+
    txt('Leave blank to use your recurring hours and teaching logs. Enter 0 if a class is cancelled.','meta')+
    (date>=today()?hoursField('Research and reading budget (hours)','budget',override?.budget!=null?override.budget/60:'',{placeholder:String(researchBudget(date)/60)})+
      txt('Leave blank to use Quod’s budget for this date.','meta'):'')+
    (canRecord?field('Actual research minutes (optional)','research',override?.research,{type:'number',min:0,max:workLimit,placeholder:current.research??''})+
      txt('A daily total replaces time from your logs for this date. Enter 0 to record a day with no research.','meta'):'')+
    (workRestDay(date)?txt('This date is marked as rest and stays out of the estimate.','meta'):''),'Save day','',date));
}
function saveWorkHours(method,target,data) {
  const minutes=(value,scale)=>{
    if(!hasText(value)) return null;
    const parsed=workMinutes(Math.round(Number(value)*scale));
    if(parsed===null) throw Error('Enter a time between 0 and 16 hours.');
    return parsed;
  };
  if(method==='work-hours'){
    const targetMinutes=minutes(data.target,60)??0;
    const teaching=workWeekdays.map((_,index)=>minutes(data['teaching'+index],60)??0);
    const teachingConfigured=workWeekdays.map((_,index)=>hasText(data['teaching'+index]));
    Object.assign(state.workHours,{target:targetMinutes,teaching,teachingConfigured});
  } else {
    const date=target.dataset.key;
    if(!validDay(date)) throw Error('Choose a valid date.');
    const teaching=minutes(data.teaching,60);
    const research=date<=today()?minutes(data.research,1):null;
    const budget=date>=today()?minutes(data.budget,60):state.workHours.days[date]?.budget??null;
    if(teaching===null&&research===null&&budget===null) delete state.workHours.days[date];
    else state.workHours.days[date]={teaching,research,budget};
  }
  closeDialog();
  commit('Work hours saved.');
}

// A weekly objective stays on its project. Opening another week never rolls
// tasks forward or changes the daily research budgets.
let weeklyProjectId='';
function projectWeekGoal(project,start){
  const goal=project?.weeklyObjectives?.[start];
  return hasText(goal)?goal:'';
}
function selectedWeekProject(start){
  return find('projects',weeklyProjectId)||state.projects.find(p=>p.status!=='Done'&&projectWeekGoal(p,start))||
    state.projects.find(p=>p.status==='In progress')||state.projects.find(p=>p.status!=='Done')||state.projects[0];
}
function weekSummaryLine(){
  const start=startOfWeek();
  const project=[selectedWeekProject(start),...state.projects].find(p=>projectWeekGoal(p,start));
  return project?'<div class="compact">'+txt('This week · '+project.title,'meta')+
    button(projectWeekGoal(project,start),'weekly-project',project.id,'task-title')+'</div>':'';
}
function weekCapacity(start){
  const logs=workLogsByDay(),history=workHistory(logs),cal=loadCalendar(state.calendar);
  const items=QuodCalendar.collectItems(state,{from:start,to:shift(start,7)}).filter(item=>item.source==='import'||item.kind==='Meeting');
  const current=today(),now=Date.now();
  return Array.from({length:7},(_,i)=>{
    const date=shift(start,i),day=workDay(date,logs),past=date<current;
    const events=QuodCalendar.itemsOnDay(items,date);
    const begin=QuodCalendar.stampForDay(date,cal.workStart),end=QuodCalendar.stampForDay(date,cal.workEnd);
    const busy=QuodCalendar.intervals(events,date,cal);
    const free=from=>Math.max(0,Math.floor((end-from-busy.reduce((total,[a,b])=>total+Math.max(0,b-Math.max(from,a)),0))/60000));
    // Teaching already reduces the research target. Limit it by free calendar
    // time instead of deducting imported classes a second time.
    const budget=day.rest?0:Math.min(researchBudget(date,logs,history),free(begin));
    const {spentMinutes,reservedMinutes,committedMinutes}=researchCommitmentFor(date);
    const open=state.tasks.filter(t=>openAction(t)&&!t.example&&t.planDate===date);
    // Timed meetings already occupy a calendar interval, including overlaps.
    const other=open.filter(t=>!researchBlock(t)&&!(t.role==='Meeting'&&validTime(t.startTime))).reduce((sum,t)=>sum+num(t.minutes),0);
    const space=free(Math.max(begin,now))-other-reservedMinutes;
    const available=past||day.rest?0:Math.max(0,Math.floor(Math.min(budget-committedMinutes,space)));
    const over=past||!open.length?0:Math.ceil(Math.max(0,committedMinutes-budget,-space));
    return {...day,past,events,budget,available,over,spent:spentMinutes,planned:reservedMinutes};
  });
}
function weekGoalContext(project){
  const rows=[['Project',project.outcome],['Question',project.researchQuestion],['Month',project.monthFocus]]
    .filter(([,v])=>hasText(v)).map(([label,v])=>txt(label+' · '+v,'format muted')).join('');
  return rows?'<details class="details-options compact"><summary>Project direction</summary>'+rows+'</details>':'';
}
function researchWeekPanel(){
  if(calendarMode!=='week')return '';
  const start=validDay(calendarStart)?calendarStart:startOfWeek(),past=start<startOfWeek();
  const rows=weekCapacity(start),project=selectedWeekProject(start),goal=projectWeekGoal(project,start);
  const sum=key=>workDuration(Math.round(rows.reduce((total,r)=>total+r[key],0)));
  const daily=rows.map(r=>listRow(displayDate(r.date,{weekday:'short',day:'numeric',month:'short'}),
    txt([r.rest?'Rest day':workDuration(r.budget)+' research budget',r.teaching?workDuration(r.teaching)+' teaching':'',
      r.spent?workDuration(Math.round(r.spent))+' recorded':'',r.planned?workDuration(Math.ceil(r.planned))+' planned':'',
      !r.past&&!r.rest?workDuration(r.available)+' available':'',r.over?workDuration(r.over)+' over capacity':''].filter(Boolean).join(' · ')),
    '<div class="inline wrap-inline">'+button('Open day','calendar-open-day',r.date,'secondary')+button('Hours','work-day',r.date,'ghost')+'</div>')).join('');
  const totals=[sum('spent')+' recorded',sum('planned')+' planned',!past?sum('available')+' available':''].filter(Boolean).join(' · ');
  const warning=rows.filter(r=>r.over).map(r=>workWeekdays[workDayIndex(r.date)]).join(', ');
  const selectProject=project?'<label class="week-project"><span class="meta">Project</span><select id="weeklyProject" aria-label="Choose project">'+
    options(state.projects.map(p=>[p.id,p.title]),project.id)+'</select></label>':'';
  const action=past?'':project?button(goal?'Edit objective':'Set objective','weekly-edit',frag(project.id,start),'secondary'):button('Add project','new','projects','secondary','plus');
  const tasks=project?state.tasks.filter(t=>!t.archivedAt&&taskProject(t)?.id===project.id&&
    (validDay(t.planDate)?t.planDate>=start&&t.planDate<shift(start,7):t.objectiveWeek===start)):[];
  const blocked=project?openObstructions(project.id):[];
  const label=start===startOfWeek()?'Research this week':start===shift(startOfWeek(),7)?'Research next week':'Research · '+displayDate(start)+' – '+displayDate(shift(start,6));
  return panel(label,txt(totals,'muted')+
    (warning?txt('Check the plan for '+warning+'. The work exceeds the time left.','budget-notice'):'')+
    '<div class="inline wrap-inline compact">'+selectProject+action+'</div>'+txt(goal,'format compact')+
    (blocked.length&&!past?button('Review obstruction · '+blocked[0].title,'resolve-outcome',blocked[0].id,'ghost'):'')+
    projectTaskList(tasks,'Project tasks')+
    '<details class="details-options compact"><summary>Daily capacity</summary>'+daily+
    txt('Available time uses teaching, existing work, rest days and busy calendar entries. Earlier unused hours do not carry over.')+
    button('Work hours settings','work-hours','','ghost')+'</details>',
    {className:'research-week'});
}
function weekSlots(start,minutes){
  const days=weekCapacity(start),cal=state.calendar;
  const candidate={id:id(),role:'Research',planKind:'deep',status:'Next',title:'Research block',minutes};
  // Ask the same scheduler as Suggest my day to place just this new block.
  const tasks=state.tasks.map(t=>openAction(t)&&!validDay(t.planDate)?{...t,status:'Waiting'}:t).concat(candidate);
  return days.filter(day=>day.available>=minutes).flatMap(day=>{
    const proposal=QuodProductivity.suggestDayPlan({today:day.date,now:Date.now(),tasks,logs:state.logs,limit:1,
      dailyResearchMinutes:state.workHours.days[day.date]?.research,budgetMinutes:day.budget,busyEvents:day.events,
      startTime:cal.workStart,endTime:cal.workEnd});
    return proposal.suggestions.filter(s=>s.taskId===candidate.id);
  });
}
function updateWeekChoices(formElement){
  const [,start]=split(formElement.dataset.key),minutes=Number(formElement.elements.minutes.value);
  const slots=Number.isInteger(minutes)&&minutes>0&&minutes<=720?weekSlots(start,minutes):[];
  const choice=formElement.elements.planDate,previous=choice.value;
  const values=slots.map(s=>[s.planDate,displayDate(s.planDate,{weekday:'short',day:'numeric',month:'short'})+' · '+s.startTime]);
  choice.innerHTML=options([['','Keep unscheduled'],...values],choice.value);
  for(const s of slots)Array.from(choice.options).find(o=>o.value===s.planDate).dataset.time=s.startTime;
  $('[data-week-help]',formElement).textContent=previous&&!choice.value?'The selected date no longer fits. Choose a new time or keep the task unscheduled.':slots.length?'Choose a time that fits the remaining budget.':'No uninterrupted block fits. Try fewer minutes or keep the task unscheduled.';
}
function editWeek(key){
  const [projectId,start]=split(key),project=find('projects',projectId);
  if(!project||!validDay(start)||start<startOfWeek())return;
  const goal=projectWeekGoal(project,start);
  dialog('Weekly objective',form('research-week',txt(project.title+' · '+displayDate(start)+' – '+displayDate(shift(start,6)),'plan-question')+
    weekGoalContext(project)+field('What would count as progress?','objective',goal,{maxLength:300,required:!goal,placeholder:currentStage()?.week||'Resolve one case or identify the obstruction'})+
    (goal?txt('Clear the objective to remove it. Existing tasks stay in place.'):'')+
    field('New research task (optional)','nextAction','',{maxLength:300,placeholder:'One concrete next step'})+
    '<div data-week-schedule hidden>'+pair(field('Minutes','minutes',currentStage()?.minutes||45,{type:'number',min:1,max:720}),select('Schedule','planDate',[]))+
    '<p class="meta" data-week-help aria-live="polite"></p></div>','Save objective','',key));
  toggleWeekSchedule($('form',modal));
}
function toggleWeekSchedule(formElement){
  const schedule=$('[data-week-schedule]',formElement);
  const show=!!formElement.elements.nextAction.value.trim();
  const opening=show&&schedule.hidden;
  schedule.hidden=!show;
  formElement.elements.minutes.disabled=!show;
  formElement.elements.planDate.disabled=!show;
  if(!show)formElement.elements.planDate.value='';
  if(opening)updateWeekChoices(formElement);
}
function saveWeekly(target){
  const [projectId,start]=split(target.dataset.key),project=find('projects',projectId);
  const {objective,nextAction,minutes,planDate}=readForm(target);
  if(!project||!validDay(start)||start<startOfWeek())throw Error('Choose a project and a current or future week.');
  if(!objective&&(nextAction||!projectWeekGoal(project,start)))throw Error('Enter a weekly objective.');
  if(planDate&&!nextAction)throw Error('Add a task or choose Keep unscheduled.');
  let task;
  if(nextAction){
    const duration=Number(minutes);
    if(!Number.isInteger(duration)||duration<1||duration>720)throw Error('Enter a duration between 1 and 720 minutes.');
    const time=planDate?target.elements.planDate.selectedOptions[0]?.dataset.time:'';
    if(planDate&&(!time||!weekSlots(start,duration).some(s=>s.planDate===planDate&&s.startTime===time))){
      updateWeekChoices(target);
      throw Error('Availability changed. Choose a new time, or keep the task unscheduled.');
    }
    task={id:id(),title:nextAction,role:'Research',status:'Next',project:projectId,objectiveWeek:start,planDate,
      startTime:time,minutes:duration,planKind:'deep',quickPlanned:true,lastTouched:today(),created:Date.now(),updated:Date.now()};
    ensureSlot(task,planDate);
  }
  const goals={...project.weeklyObjectives};
  if(objective)goals[start]=objective;
  else delete goals[start];
  project.weeklyObjectives=goals;
  project.updated=Date.now();
  if(task)state.tasks.push(task);
  weeklyProjectId=projectId;
  closeDialog();
  if(task)commitTaskPlan(task,planDate?'Task scheduled for '+displayDate(planDate)+'.':'Task saved in Unscheduled.');
  else commit('Weekly objective saved.');
}
const weeklyActions={
  'weekly-edit':editWeek,
  'weekly-current':()=>{calendarMode='week';calendarStart=startOfWeek();go('calendar')},
  'weekly-project':projectId=>{weeklyProjectId=projectId;calendarMode='week';calendarStart=startOfWeek();go('calendar')}
};
document.addEventListener('change',ev=>{
  if(ev.target.id==='weeklyProject'){weeklyProjectId=ev.target.value;render()}
});
document.addEventListener('input',ev=>{
  const target=ev.target.form;
  if(target?.dataset.form!=='research-week')return;
  if(ev.target.name==='nextAction')toggleWeekSchedule(target);
  if(ev.target.name==='minutes')updateWeekChoices(target);
});
