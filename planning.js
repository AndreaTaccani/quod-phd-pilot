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
  return '<div data-task-section'+(choices.length===1?' hidden':'')+'>'+select(quodText("Project section"),'section',choices,task.section)+'</div>';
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
  return heading(quodText("Projects"),'Organize your PhD into smaller pieces of work.',button(quodText("Add project"),'new','projects','primary','plus'))+
    '<div class="stack">'+(items.map(project=>{
      const milestones=state.milestones.filter(m=>m.project===project.id).sort(dateOrder);
      const sections=arr(project.sections);
      const nested=sections.map(section=>'<section class="project-section" data-project-section="'+e(section.id)+'"><div class="project-section-head"><h3>'+e(section.title)+'</h3>'+
        '<div class="inline wrap-inline">'+button(quodText("Add action"),'section-action',section.id,'ghost','plus')+edit('projectSections',section)+'</div></div>'+
        projectTaskList(groups.get(section)||[])+'</section>').join('');
      const restart=[...state.logs].reverse().find(log=>log.restartProject===project.id && log.restartNote);
      const resume=restart?'<section class="project-restart"><h3>'+e(quodText("Resume this project"))+'</h3>'+txt(restart.restartNote,'format')+
        txt([displayDate(restart.date),restart.title].filter(Boolean).join(' · '),'meta')+
        '<div class="inline wrap-inline">'+external('Open source',restart.restartUrl)+button(quodText("Plan next block"),'resume-project',restart.id,'secondary','calendar')+'</div></section>':'';
      return panel(project.title,resume+txt(project.outcome,'format muted')+'<div class="inline wrap-inline compact">'+badge(project.status||'Planned')+
        button(quodText("Add section"),'project-section',project.id,'secondary','plus')+button(quodText("Add milestone"),'project-milestone',project.id,'secondary','plus')+button(quodText("Add action"),'project-action',project.id,'secondary','plus')+'</div>'+
        (milestones.length?'<div class="compact">'+milestones.map(m=>listRow(m.title,txt([m.status,displayDate(m.date)].filter(Boolean).join(' · '),'meta'),edit('milestones',m))).join('')+'</div>':'')+
        nested+projectTaskList(groups.get(project)||[],sections.length?'Unsectioned actions':'Actions'),
        {action:edit('projects',project),className:QuodPreferences.safeColor(project.color)?'project-color-card work-color-'+QuodPreferences.safeColor(project.color):''});
    }).join('')||panel(quodText("Start a project"),empty(quodText("Add a project for a paper, a thesis chapter, or an experiment. You can link existing work from its editor."))))+'</div>';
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
function researchPlanSummary(tasks,budget,date=today()) {
  const commitment=researchCommitmentFor(date);
  const total=workDuration(Math.ceil(commitment.committedMinutes))+' '+quodText('of')+' '+workDuration(budget)+' '+quodText('budget');
  const over=commitment.committedMinutes>budget?' · '+workDuration(Math.ceil(commitment.committedMinutes-budget))+' '+quodText('over budget'):'';
  return total+over+' · '+workDuration(Math.ceil(commitment.reservedMinutes))+' '+quodText('remaining planned')+', '+workDuration(Math.round(commitment.spentMinutes))+' '+quodText('recorded');
}
function workHoursPanel() {
  const logs=workLogsByDay(), day=workDay(today(),logs), suggestion=suggestWork(day,workHistory(logs));
  const main=day.rest?'Rest day':suggestion?(suggestion.minutes?workDuration(suggestion.minutes)+' suggested for research':'No research time suggested'):'Research time';
  const recorded=[day.teaching?workDuration(day.teaching)+' teaching':'',day.research!==null?workDuration(day.research)+' research recorded':''].filter(Boolean);
  return panel(quodText("Work hours"),txt(main,'work-hours-value')+
    txt(recorded.join(' · '),'meta')+
    txt(suggestion?.basis||(!state.workHours.target?'A starting estimate is ready. Work hours are optional.':''),'meta compact')+
    '<div class="inline wrap-inline compact">'+button(quodText("Edit today’s hours"),'work-day',day.date,'secondary')+
    button(quodText("Work hours settings"),'work-hours','','ghost')+'</div>',{className:'subtle'});
}
function workWeekSummary(date,tasks,logs,history) {
  const day=workDay(date,logs), suggestion=date>=today()?suggestWork(day,history):null;
  const summary=[day.rest?'Rest day':'',day.teaching?workDuration(day.teaching)+' teaching':'',
    suggestion?(suggestion.minutes?workDuration(suggestion.minutes)+' suggested research':'No research time suggested'):'',
    date>=today()?researchPlanSummary(tasks,researchBudget(date,logs,history),date):'',
    day.research!==null?workDuration(day.research)+' research recorded':''].filter(Boolean);
  return '<div class="inline wrap-inline compact work-day-summary">'+txt(summary.join(' · '),'meta')+
    button(quodText("Edit hours"),'work-day',date,'ghost')+'</div>';
}
const hoursField=(label,name,value,options={})=>field(label,name,value,{type:'number',min:0,max:16,step:0.25,...options});
function workHoursDialog() {
  const {target,teaching}=state.workHours;
  dialog(quodText("Work hours settings"),form('work-hours',hoursField('Research hours on a day without teaching','target',target?target/60:'',{placeholder:'e.g. 4'})+
    txt('Quod learns from research time you log or enter as a daily total. It uses your suggested hours as the planning budget for research and reading. Leave the target blank for a starting budget of '+workDuration(defaultResearchBudget)+' before teaching. Days with no records and rest days stay out of the estimate.','meta')+
    '<fieldset class="goal-fields"><legend>'+e(quodText("Recurring teaching hours"))+'</legend><div class="form-pair">'+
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
    (canRecord?field(quodText("Actual research minutes (optional)"),'research',override?.research,{type:'number',min:0,max:workLimit,placeholder:current.research??''})+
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
    if(!validDay(date)) throw Error(quodText("Choose a valid date."));
    const teaching=minutes(data.teaching,60);
    const research=date<=today()?minutes(data.research,1):null;
    const budget=date>=today()?minutes(data.budget,60):state.workHours.days[date]?.budget??null;
    if(teaching===null&&research===null&&budget===null) delete state.workHours.days[date];
    else state.workHours.days[date]={teaching,research,budget};
  }
  closeDialog();
  commit('Work hours saved.');
}
