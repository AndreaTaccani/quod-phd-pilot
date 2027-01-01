/* Local planning helpers. No network calls, storage writes, or changes to input objects.
 * Loaded as a classic browser script; tests import it for globalThis.QuodProductivity.
 */
(function (root) {
  'use strict';

  const MAX_MINUTES = 720;
  const DAY = 86400000;
  const weekNames = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  const list = value => Array.isArray(value) ? value : [];
  const text = value => typeof value === 'string' ? value.trim() : '';
  const key = value => text(value).normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}]+/gu,' ').replace(/\s+/g,' ').trim();
  const positive = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0;
  const round = (value,step=5) => Math.round(value/step)*step;
  const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
  const localDay = (value=new Date()) => {
    const date = value instanceof Date ? value : new Date(value);
    return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
  };
  function validDate(value) {
    if(typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value+'T12:00:00Z');
    return Number.isFinite(+date) && date.toISOString().slice(0,10) === value;
  }
  function shiftDate(value,days) {
    if(!validDate(value)) return '';
    return new Date(Date.parse(value+'T12:00:00Z')+days*DAY).toISOString().slice(0,10);
  }
  const weekday = value => new Date(value+'T12:00:00Z').getUTCDay();
  const distance = (a,b) => Math.round((Date.parse(a+'T12:00:00Z')-Date.parse(b+'T12:00:00Z'))/DAY);
  const minuteOfDay = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ? Number(value.slice(0,2))*60+Number(value.slice(3)) : null;
  const clock = value => String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
  const median = values => {
    const sorted = [...values].sort((a,b)=>a-b), mid = Math.floor(sorted.length/2);
    return sorted.length ? (sorted.length%2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2) : null;
  };

  function inferType(title) {
    const normalized = key(title);
    // Only an appointment itself gets this type. "Schedule a meeting" is still admin.
    if(/^(?:meet with|meeting with|(?:advisor|supervisor|team|group|lab|project|research) meeting)\b/.test(normalized)||normalized==='meeting'){
      return {role:'Meeting',planKind:'small',category:'meeting',tag:'Meeting',defaultMinutes:30};
    }
    if(/^(?:teach|grade|mark|prepare (?:the |a |an )?(?:class|lecture|tutorial|exercise|seminar)|plan (?:a |the )?(?:class|lecture|tutorial))\b/.test(normalized)) {
      return {role:'Teaching',planKind:'small',category:'teaching',tag:'Teaching',defaultMinutes:30};
    }
    if(/^(?:read|reread|skim|annotate|study|review (?:the |a |an )?(?:paper|article|book)|summari[sz]e (?:the |a |an )?(?:paper|article|book))\b/.test(normalized)) {
      return {role:'Research',planKind:'reading',category:'reading',tag:'Reading',defaultMinutes:30};
    }
    if(/^(?:reply|email|send (?:the |a |an )?email|book (?:the |a |an )?(?:room|trip|flight)|submit (?:the |a |an )?(?:form|expense)|schedule (?:the |a |an )?meeting)\b/.test(normalized)) {
      return {role:'Service',planKind:'small',category:'service',tag:'Admin',defaultMinutes:15};
    }
    if(/^(?:buy|pay (?:the |a |an )?bill|exercise|walk|pick up groceries)\b/.test(normalized)) {
      return {role:'Personal',planKind:'small',category:'personal',tag:'Personal',defaultMinutes:15};
    }
    if(/^(?:write|draft|outline|edit|revise|proofread)\b/.test(normalized)) {
      return {role:'Research',planKind:'deep',category:'writing',tag:'Writing',defaultMinutes:30};
    }
    if(/^(?:prove|check|derive|calculate|compute|analyse|analyze|debug|test|solve|compare)\b/.test(normalized)) {
      return {role:'Research',planKind:'deep',category:'analysis',tag:'Analysis',defaultMinutes:30};
    }
    return {role:'Research',planKind:'deep',category:'research',tag:'Research',defaultMinutes:30};
  }
  function typeFor(task) {
    const inferred = inferType(task?.title);
    if(task?.role && task.role !== 'Research') return {...inferred,role:task.role,planKind:'small',category:task.role.toLowerCase(),defaultMinutes:['Teaching','Meeting'].includes(task.role)?30:15};
    if(task?.planKind === 'reading') return {...inferred,role:'Research',planKind:'reading',category:'reading',defaultMinutes:30};
    // Explicit type wins: a task named "Read ..." can still be a writing block.
    if(task?.planKind === 'deep' && (inferred.planKind === 'reading'||inferred.role==='Meeting')) return {...inferred,role:'Research',planKind:'deep',category:'research'};
    return {...inferred,role:task?.role||inferred.role,planKind:task?.planKind||inferred.planKind};
  }

  function resolveDate(token,today,calendarDay) {
    const value = token.toLowerCase().replace(/^on\s+/,'').replace(/\.$/,'');
    if(value === 'today') return today;
    if(value === 'tomorrow') return shiftDate(today,1);
    if(value === 'next week') return shiftDate(today,7);
    if(/^\d{4}-\d{2}-\d{2}$/.test(value)) return validDate(value) ? value : '';
    const match = value.match(/^(?:(next|this)\s+)?([a-z]+)$/);
    if(!match) return '';
    const index = weekNames.findIndex(name=>name===match[2] || name.slice(0,3)===match[2]);
    if(index < 0) return '';
    // Bare weekdays refer to the selected Monday–Sunday week. Keep explicit
    // relative dates and deadlines relative to the actual local day.
    if(!match[1] && validDate(calendarDay)) {
      const inWeek=shiftDate(calendarDay,(index+6)%7-(weekday(calendarDay)+6)%7);
      if(inWeek>=today)return inWeek;
    }
    let delta = (index-weekday(today)+7)%7;
    // "Next Monday" means the next occurrence after today, not an arbitrary ISO week.
    if(match[1] === 'next' && delta === 0) delta = 7;
    return shiftDate(today,delta);
  }
  const dayToken = '(?:today|tomorrow|next week|(?:(?:next|this)\\s+)?(?:sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?)|\\d{4}-\\d{2}-\\d{2})';
  const dueSuffix = new RegExp('(?:^|[\\s,]+)(?:due|by)\\s+('+dayToken+')$','i');
  const daySuffix = new RegExp('(?:^|[\\s,]+)(?:on\\s+)?('+dayToken+')$','i');
  const durationSuffix = /(?:^|[\s,]+)(?:for\s+)?((?:\d+(?:\.\d+)?\s*(?:hours?|hrs?|h))(?:\s*\d+(?:\.\d+)?\s*(?:minutes?|mins?|m))?|\d+(?:\.\d+)?\s*(?:minutes?|mins?|m))$/i;
  function parseDuration(value) {
    const hour = value.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)/i);
    const minute = value.match(/(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)/i);
    const total = (hour ? Number(hour[1])*60 : 0)+(minute ? Number(minute[1]) : 0);
    return Number.isInteger(total) && total >= 1 && total <= MAX_MINUTES ? total : 0;
  }
  function timeSuffix(value) {
    const match = value.match(/(?:^|[\s,]+)at\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
    if(!match) return null;
    let hour = Number(match[1]);
    const minute = Number(match[2]||0), meridiem = (match[3]||'').toLowerCase();
    if(minute > 59 || (meridiem ? hour < 1 || hour > 12 : hour > 23)) return {...match,valid:false};
    if(meridiem) hour = hour%12+(meridiem==='pm'?12:0);
    return {...match,valid:true,value:clock(hour*60+minute)};
  }
  function projectMatches(value,projects) {
    const normalized = ' '+key(value)+' ';
    return list(projects).filter(project=>project && text(project.id) && project.status !== 'Done').filter(project=>{
      const name = key(project.title);
      return name.length >= 4 && normalized.includes(' '+name+' ');
    });
  }

  /**
   * Parse one line into editable task defaults. Dates are local YYYY-MM-DD values.
   * context.defaultDate chooses the destination when there is no typed work date.
   * Metadata is removed only when valid. Ambiguous projects stay unassigned.
   * recognized entries: {field,label,value,source:'typed'|'suggested'}.
   */
  function parseTask(raw,context={}) {
    const original = text(raw), today = validDate(context.today) ? context.today : localDay();
    let title = original.replace(/\s+/g,' '), planDate = validDate(context.defaultDate) ? context.defaultDate : '', date = '', minutes = 0, startTime = '', project = '', repeat = 'None';
    const recognized = [], warnings = [];
    const knownProjects = list(context.projects).filter(project=>project && text(project.id));
    const record = (field,label,value,source='typed') => recognized.push({field,label,value,source});
    for(let i=0;i<8;i++) {
      let match;
      if((match=title.match(durationSuffix))) {
        const parsed = parseDuration(match[1]);
        if(!parsed) {warnings.push('Use a duration between 1 and 720 whole minutes.');break;}
        if(minutes) {warnings.push('More than one duration was written; check the task text.');break;}
        minutes = parsed; record('minutes',minutes+' min',minutes);
      } else if((match=title.match(dueSuffix))) {
        const parsed = resolveDate(match[1],today);
        if(!parsed) {warnings.push('The due date is not a valid date.');break;}
        if(date) {warnings.push('More than one due date was written; check the task text.');break;}
        date = parsed; record('date','Due '+date,date);
      } else if((match=timeSuffix(title))) {
        if(!match.valid) {warnings.push('Use a valid time, such as 09:30 or 2 pm.');break;}
        if(startTime) {warnings.push('More than one start time was written; check the task text.');break;}
        startTime = match.value; record('startTime',startTime,startTime);
      } else if((match=title.match(daySuffix))) {
        const parsed = resolveDate(match[1],today,context.calendarDay);
        if(!parsed || parsed < today) {warnings.push(parsed?'Choose today or a future work date.':'The work date is not a valid date.');break;}
        if(recognized.some(item=>item.field==='planDate')) {warnings.push('More than one work date was written; check the task text.');break;}
        planDate = parsed; record('planDate',planDate,planDate);
      } else if((match=title.match(/(?:^|[\s,]+)(daily|weekly|monthly|every day|every week|every month)$/i))) {
        if(repeat !== 'None') {warnings.push('More than one repeat rule was written; check the task text.');break;}
        repeat = /day|daily/i.test(match[1]) ? 'Daily' : /week/i.test(match[1]) ? 'Weekly' : 'Monthly';
        record('repeat',repeat,repeat);
      } else {
        // Explicit project suffixes must name an existing project exactly.
        const suffix = title.match(/(?:^|[\s,]+)(?:in project\s+|for project\s+|@|#)(?:"([^"]+)"|'([^']+)'|([^@#]+))$/i);
        if(!suffix || project) break;
        const name = text(suffix[1]||suffix[2]||suffix[3]);
        const matches = knownProjects.filter(item=>key(item.title)===key(name));
        if(matches.length !== 1) {
          if(matches.length > 1) warnings.push('Several projects have this name. Choose one in the task details.');
          break;
        }
        match = suffix; project = matches[0].id; record('project',matches[0].title,project);
      }
      title = title.slice(0,match.index).trim().replace(/,$/,'').trim();
    }
    // A one-word task such as "Tomorrow" is still a usable title.
    if(!title) {
      title = original; planDate = validDate(context.defaultDate)?context.defaultDate:''; date=''; minutes=0; startTime=''; project=''; repeat='None'; recognized.length=0;
    }
    if(startTime && !planDate) planDate = today;
    const inferred = inferType(title);
    record('role',inferred.role,inferred.role,'suggested');
    record('planKind',inferred.planKind==='reading'?'Reading':inferred.planKind==='small'?'Small task':'Research',inferred.planKind,'suggested');
    if(!project) {
      const matches = projectMatches(title,knownProjects);
      if(matches.length === 1) {project=matches[0].id;record('project',matches[0].title,project,'suggested');}
      else if(matches.length > 1) warnings.push('This mentions more than one project. Choose a project in the task details.');
    }
    const estimate = minutes ? {minutes,source:'typed',sampleCount:0,reason:'Duration from your task text.'} : estimateDuration({...inferred,title},{tasks:context.tasks,logs:context.logs});
    if(!minutes) {minutes=estimate.minutes;record('minutes',minutes+' min',minutes,'suggested');}
    return {raw:original,title,role:inferred.role,planKind:inferred.planKind,category:inferred.category,tag:inferred.tag,minutes,planDate,date,startTime,project,repeat,recognized,warnings,estimate};
  }

  function actualEffort(task,logs) {
    if(positive(task.actualMinutes)) return Number(task.actualMinutes);
    return list(logs).filter(log=>log.task===task.id && ['Focus','Effort','Writing','Learning','Negative result'].includes(log.kind))
      .reduce((sum,log)=>sum+(Number.isFinite(log.seconds)&&log.seconds>=0?log.seconds/60:positive(log.minutes)),0);
  }
  /** Suggest a duration after three comparable completed tasks with measured effort. */
  function estimateDuration(task={},context={}) {
    const type = typeFor(task), baseline = positive(task.minutes) || type.defaultMinutes;
    const completed = list(context.tasks).filter(item=>item && item.id!==task.id && !item.example && item.status==='Done')
      .map(item=>({item,actual:actualEffort(item,context.logs),estimated:positive(item.completedEstimate)||positive(item.minutes)}))
      .filter(sample=>sample.actual>0 && sample.actual<=10080);
    const tag = key(task.tag).replace(/^#+/,'');
    let samples = tag ? completed.filter(sample=>key(sample.item.completedTag||sample.item.tag)===tag) : [];
    let basis = 'the same work tag';
    if(samples.length < 3) {samples=completed.filter(sample=>typeFor(sample.item).category===type.category);basis='this kind of work';}
    samples = samples.sort((a,b)=>text(b.item.doneDate).localeCompare(text(a.item.doneDate)) || (Number(b.item.updated)||0)-(Number(a.item.updated)||0)).slice(0,12);
    if(samples.length < 3) return {minutes:clamp(Math.round(baseline),1,MAX_MINUTES),source:positive(task.minutes)?'explicit':'default',sampleCount:samples.length,reason:positive(task.minutes)?'Your planned duration.':'A starting duration you can change.'};
    const ratios = samples.filter(sample=>sample.estimated>0).map(sample=>sample.actual/sample.estimated);
    const adjusted = positive(task.minutes) && ratios.length>=3 ? baseline*median(ratios) : median(samples.map(sample=>sample.actual));
    const minutes = clamp(round(adjusted),5,MAX_MINUTES);
    return {minutes,source:'history',sampleCount:samples.length,ratio:ratios.length>=3?median(ratios):null,reason:'Based on '+samples.length+' completed tasks with recorded effort for '+basis+'.'};
  }

  function workHistory(options) {
    const today = options.today, byDate = new Map(), taskMap = new Map(list(options.tasks).map(task=>[task.id,task]));
    for(const log of list(options.logs)) {
      if(!validDate(log.date) || log.date>=today || log.date<shiftDate(today,-56) || !['Focus','Effort','Writing'].includes(log.kind)) continue;
      const task = taskMap.get(log.task);
      if(task?.example || log.example) continue;
      const role = log.role||task?.role||'Research';
      if(!['Research','Teaching'].includes(role)) continue;
      const minutes = Number.isFinite(log.seconds) ? log.seconds/60 : positive(log.minutes);
      if(!Number.isFinite(minutes) || minutes<=0) continue;
      const current = byDate.get(log.date)||{date:log.date,research:null,teaching:0};
      if(role==='Research') current.research=(current.research||0)+minutes;
      else current.teaching+=minutes;
      byDate.set(log.date,current);
    }
    const days = Array.isArray(options.days) ? options.days : Object.entries(options.days||{}).map(([date,item])=>({...item,date}));
    for(const item of days) {
      if(!validDate(item.date) || item.date>=today || item.date<shiftDate(today,-56)) continue;
      const current=byDate.get(item.date)||{date:item.date,research:null,teaching:0};
      if(Number.isFinite(item.research) && item.research>=0) current.research=item.research;
      if(Number.isFinite(item.teaching) && item.teaching>=0) current.teaching=item.teaching;
      current.rest=Boolean(item.rest);
      byDate.set(item.date,current);
    }
    return [...byDate.values()].filter(item=>item.research!==null && !item.rest && !list(options.restDays).includes(item.date) && !(options.weekends && [0,6].includes(weekday(item.date))))
      .sort((a,b)=>b.date.localeCompare(a.date)).map(item=>({...item,research:Math.min(960,item.research),teaching:Math.min(960,item.teaching)}));
  }
  /** Uses real recorded days; missing days are never assumed to be zero-work days. */
  function suggestResearchBudget(options={}) {
    const today=validDate(options.today)?options.today:localDay(), teaching=clamp(Number(options.teaching)||0,0,960);
    const result=(minutes,source,sampleCount,reason)=>({minutes:clamp(round(minutes,15),0,960),source,sampleCount,reason,basis:reason});
    if(options.rest || list(options.restDays).includes(today) || (options.weekends&&[0,6].includes(weekday(today)))) return result(0,'rest',0,'Rest day.');
    const history=workHistory({...options,today});
    const similar=history.filter(item=>Boolean(item.teaching)===Boolean(teaching) && Math.abs(item.teaching-teaching)<=60);
    const sameWeekday=similar.filter(item=>weekday(item.date)===weekday(today));
    const comparable=(sameWeekday.length>=3?sameWeekday:similar).slice(0,8);
    if(comparable.length>=3) return result(median(comparable.map(item=>item.research)),'history',comparable.length,'Based on '+comparable.length+' recorded '+(sameWeekday.length>=3?'days on this weekday':'days with similar teaching time')+'.');
    const withoutTeaching=history.filter(item=>!item.teaching).slice(0,8);
    if(withoutTeaching.length>=3) return result(Math.max(0,median(withoutTeaching.map(item=>item.research))-teaching),'history',withoutTeaching.length,'Based on '+withoutTeaching.length+' recorded days, adjusted for teaching.');
    const target=positive(options.target)||240;
    return result(Math.max(0,target-teaching),positive(options.target)?'target':'default',0,positive(options.target)?'Your starting target, adjusted for teaching.':'A starting budget of four hours, adjusted for teaching. You can change it.');
  }

  /**
   * Propose recurring teaching from at least three recorded occurrences of the
   * requested weekday. The caller must prefer explicit per-day/recurring settings,
   * including an explicit zero. This function never turns a proposal into a rule.
   */
  function suggestTeaching(date,options={}) {
    if(!validDate(date)) return null;
    const now=validDate(options.today)?options.today:localDay();
    const before=date<now?date:now, cutoff=shiftDate(before,-84);
    const matching=day=>validDate(day)&&day<before&&day>=cutoff&&weekday(day)===weekday(date);
    const byDate=new Map(), tasks=new Map(list(options.tasks).map(task=>[task.id,task]));
    for(const log of list(options.logs)) {
      if(!matching(log.date)||!['Focus','Effort','Writing'].includes(log.kind)||log.example) continue;
      const task=tasks.get(log.task);
      if(task?.example||(log.role||task?.role)!=='Teaching') continue;
      const amount=Number.isFinite(log.seconds)?log.seconds/60:positive(log.minutes);
      if(!Number.isFinite(amount)||amount<=0) continue;
      byDate.set(log.date,(byDate.get(log.date)||0)+amount);
    }
    const rest=new Set(list(options.restDays));
    const days=Array.isArray(options.days)?options.days:Object.entries(options.days||{}).map(([date,item])=>({...item,date}));
    for(const item of days) {
      if(!matching(item.date)) continue;
      if(item.rest) rest.add(item.date);
      if(Number.isFinite(item.teaching)&&item.teaching>=0) byDate.set(item.date,item.teaching);
    }
    const samples=[...byDate].filter(([day])=>!rest.has(day)).sort((a,b)=>b[0].localeCompare(a[0])).slice(0,8);
    if(samples.length<3) return null;
    const minutes=clamp(round(median(samples.map(([,minutes])=>minutes)),15),0,960);
    const name=weekNames[weekday(date)], label=name[0].toUpperCase()+name.slice(1);
    const reason='Based on teaching recorded on '+samples.length+' previous '+label+'s.';
    return {minutes,source:'history',sampleCount:samples.length,weekday:label,reason,basis:reason};
  }

  function intervalsFor(events,day,start,end) {
    const startOfDay=+new Date(day+'T00:00:00'), endOfDay=+new Date(shiftDate(day,1)+'T00:00:00');
    const result=[];
    for(const event of list(events)) {
      if(!event || event.busy===false || event.cancelled) continue;
      if(event.allDay) {
        if(validDate(event.startDate)&&event.startDate<=day && (validDate(event.endDate)?event.endDate>day:event.startDate===day)) result.push([start,end]);
        continue;
      }
      let left,right;
      if(event.date===day && minuteOfDay(event.startTime)!==null && minuteOfDay(event.endTime)!==null) {
        left=minuteOfDay(event.startTime);right=minuteOfDay(event.endTime);
      } else {
        const begin=typeof event.start==='number'?event.start:Date.parse(event.start);
        const finish=typeof event.end==='number'?event.end:Date.parse(event.end);
        if(!Number.isFinite(begin)||!Number.isFinite(finish)||finish<=begin||finish<=startOfDay||begin>=endOfDay) continue;
        const first=new Date(begin), last=new Date(finish);
        left=begin<=startOfDay?0:first.getHours()*60+first.getMinutes();
        right=finish>=endOfDay?1440:last.getHours()*60+last.getMinutes()+((last.getSeconds()||last.getMilliseconds())?1:0);
      }
      if(right>left && right>start && left<end) result.push([Math.max(left,start),Math.min(right,end)]);
    }
    return result;
  }
  function mergeIntervals(intervals) {
    const merged=[];
    for(const interval of [...intervals].sort((a,b)=>a[0]-b[0])) {
      const previous=merged[merged.length-1];
      if(previous && previous[1]>=interval[0]) previous[1]=Math.max(previous[1],interval[1]);
      else merged.push([...interval]);
    }
    return merged;
  }
  function freeSlots(intervals,start,end) {
    const gaps=[];let cursor=start;
    for(const [a,b] of mergeIntervals(intervals)) {
      if(a>cursor) gaps.push([cursor,Math.min(a,end)]);
      cursor=Math.max(cursor,b);
      if(cursor>=end) break;
    }
    if(cursor<end) gaps.push([cursor,end]);
    return gaps.filter(([a,b])=>b>a);
  }
  function fitSlot(intervals,start,end,minutes,preferred=null) {
    const gaps=freeSlots(intervals,start,end).filter(([a,b])=>b-a>=minutes);
    if(preferred!==null) {
      for(const [a,b] of gaps) {
        const point=Math.max(a,preferred);
        if(point+minutes<=b) return point;
      }
    }
    return gaps[0]?.[0]??null;
  }
  function preferredTime(task,tasks,logs) {
    const map=new Map(list(tasks).map(item=>[item.id,item])), category=typeFor(task).category;
    const values=[];
    for(const log of list(logs)) {
      if(log.kind!=='Focus' || log.example) continue;
      const linked=map.get(log.task);
      if(linked?.example || typeFor(linked||log).category!==category) continue;
      let minute=minuteOfDay(log.startTime);
      if(minute===null && Number.isFinite(log.startedAt)) {const date=new Date(log.startedAt);minute=date.getHours()*60+date.getMinutes();}
      if(minute===null && Number.isFinite(log.created) && log.created>946684800000 && positive(log.minutes)) {
        const date=new Date(log.created-(Number.isFinite(log.seconds)?log.seconds*1000:log.minutes*60000));
        minute=date.getHours()*60+date.getMinutes();
      }
      if(minute!==null) values.push(minute);
    }
    return values.length>=3?{minute:round(median(values.slice(-12)),15),sampleCount:Math.min(12,values.length)}:null;
  }

  function researchCommitmentDetails(options={}) {
    const today=validDate(options.today)?options.today:localDay(), tasks=list(options.tasks);
    const byId=new Map(tasks.map(task=>[task.id,task])), effortByTask=new Map(), reservedByTask=new Map();
    let loggedMinutes=0;
    for(const log of list(options.logs)) {
      if(!log || log.date!==today || log.example || !['Focus','Effort','Writing'].includes(log.kind)) continue;
      const task=byId.get(log.task);
      if(task?.example || (log.role||task?.role||'Research')!=='Research') continue;
      // Seconds are the timer's precise measurement, including a recorded zero.
      const minutes=Number.isFinite(log.seconds)?Math.max(0,log.seconds/60):positive(log.minutes);
      if(!minutes) continue;
      loggedMinutes+=minutes;
      if(log.task) effortByTask.set(log.task,(effortByTask.get(log.task)||0)+minutes);
    }
    const hasManualTotal=Number.isFinite(options.dailyResearchMinutes)&&options.dailyResearchMinutes>=0;
    const spentMinutes=hasManualTotal?options.dailyResearchMinutes:loggedMinutes;
    // A replacement total cannot coexist with more attributed progress than that
    // total. Reduce old task attribution proportionally when the correction is
    // lower; an explicit zero therefore restores all unfinished reservations.
    const attributionScale=hasManualTotal&&loggedMinutes>spentMinutes?spentMinutes/loggedMinutes:1;
    let reservedMinutes=0;
    for(const task of tasks) {
      if(!task || task.example || task.archivedAt || task.planDate!==today || (task.role||'Research')!=='Research' || task.status!=='Next') continue;
      const recorded=effortByTask.get(task.id)||0;
      const reserved=Math.max(0,positive(task.minutes)-recorded*attributionScale);
      reservedByTask.set(task.id,reserved);
      reservedMinutes+=reserved;
    }
    return {spentMinutes,reservedMinutes,committedMinutes:spentMinutes+reservedMinutes,reservedByTask};
  }
  /**
   * Combine work already recorded today with the unfinished part of the day's
   * research reservations. A manual daily total replaces the logs, including zero.
   * Completed tasks release all remaining reservations. Their estimates are not
   * recorded effort; only existing logs or the manual daily total count as spent.
   */
  function researchCommitment(options={}) {
    const {spentMinutes,reservedMinutes,committedMinutes}=researchCommitmentDetails(options);
    return {spentMinutes,reservedMinutes,committedMinutes};
  }

  /**
   * Propose a plan without changing tasks. budgetMinutes is the research target
   * after the caller's teaching/calendar adjustment; recorded effort and remaining
   * reservations are then subtracted here. Only an explicit allowOverBudget=true
   * permits suggestions past this target. Calendar slots remain binding.
   * Pass now:Date.now() to avoid suggesting times earlier in the current day.
   */
  function suggestDayPlan(options={}) {
    const today=validDate(options.today)?options.today:localDay(), tasks=list(options.tasks), logs=list(options.logs);
    const budget=clamp(Number.isFinite(options.budgetMinutes)?options.budgetMinutes:240,0,960);
    const maintenanceLimit=Math.max(0,Number.isFinite(options.maintenanceLimit)?Math.floor(options.maintenanceLimit):2);
    let start=minuteOfDay(options.workStart||options.startTime)??540;
    const end=minuteOfDay(options.workEnd||options.endTime)??1020;
    if(Number.isFinite(options.now) && localDay(options.now)===today) {
      const current=new Date(options.now);
      start=Math.max(start,Math.ceil((current.getHours()*60+current.getMinutes()+current.getSeconds()/60+current.getMilliseconds()/60000)/5)*5);
    }
    const existing=tasks.filter(task=>task && !task.archivedAt && task.status==='Next' && task.planDate===today);
    const planned=existing.filter(task=>(task.role||'Research')==='Research').reduce((sum,task)=>sum+positive(task.minutes),0);
    const commitment=researchCommitmentDetails({...options,today,tasks,logs});
    let remaining=Math.max(0,budget-commitment.committedMinutes), smallCount=existing.filter(task=>task.role&&!['Research','Meeting'].includes(task.role)).length;
    const intervals=intervalsFor(options.busyEvents,today,start,end);
    for(const task of existing) {
      const time=minuteOfDay(task.startTime);
      if(time!==null && !(task.role==='Meeting'&&list(options.busyEvents).some(item=>item.collection==='tasks'&&item.recordId===task.id&&item.busy))) intervals.push([time,time+positive(task.minutes)]);
    }
    // Un-timed reservations still consume space, so recommendations do not assume
    // that those tasks can overlap a meeting or each other.
    const unplacedTaskIds=[];
    for(const task of existing.filter(item=>minuteOfDay(item.startTime)===null)) {
      const duration=Math.ceil(commitment.reservedByTask.get(task.id)??positive(task.minutes)), slot=fitSlot(intervals,start,end,duration);
      if(slot!==null && duration) intervals.push([slot,slot+duration]);
      else if(duration) unplacedTaskIds.push(task.id);
    }
    const resumes=new Set(logs.filter(log=>text(log.restartNote)).flatMap(log=>[log.returnTask,log.task]).filter(Boolean));
    const rank = task => {
      let score=0;
      if(task.primaryDay===today) score+=1000;
      if(['urgent','high'].includes(String(task.priority||'').toLowerCase())) score+=200;
      if(task.priority===1) score+=200;
      if(validDate(task.date)) {
        const days=distance(task.date,today);
        if(days<=0) score+=100+Math.min(14,-days);
        else if(days<=3) score+=40-days;
      }
      if(resumes.has(task.id)) score+=60;
      if(task.previousPlanDate || task.decisionReason==='carry') score+=10;
      return score;
    };
    // Work assigned to any date is an existing decision. In particular, when
    // planning next week, do not pull forward tasks assigned to this week.
    const candidates=tasks.filter(task=>task && !task.example && !task.archivedAt && task.status==='Next' && text(task.title) && !validDate(task.planDate))
      .map((task,index)=>({task,index,score:rank(task)})).sort((a,b)=>b.score-a.score || a.index-b.index);
    const suggestions=[], skipped=[];
    const limit=clamp(Number.isFinite(options.limit)?Math.floor(options.limit):5,0,20);
    for(const {task} of candidates) {
      if(suggestions.length>=limit) break;
      // Meeting times require agreement. Never choose a slot on behalf of attendees.
      if(task.role==='Meeting'){skipped.push({taskId:task.id,reason:'Choose a meeting time.'});continue;}
      if(unplacedTaskIds.length) {skipped.push({taskId:task.id,reason:'Existing planned work has no available time slot.'});continue;}
      const type=typeFor(task), research=type.role==='Research';
      const estimate=positive(task.minutes)?{minutes:Number(task.minutes),source:'explicit'}:estimateDuration(task,{tasks,logs});
      const minutes=Math.ceil(estimate.minutes);
      const exceedsBudget=research && minutes>remaining;
      if(exceedsBudget && options.allowOverBudget!==true) {skipped.push({taskId:task.id,reason:'Does not fit the remaining research budget.'});continue;}
      if(!research && smallCount>=maintenanceLimit) {skipped.push({taskId:task.id,reason:'The suggested maintenance limit is already filled.'});continue;}
      const preferred=preferredTime(task,tasks,logs), explicit=minuteOfDay(task.startTime);
      const slot=start<end?fitSlot(intervals,start,end,minutes,explicit??preferred?.minute??null):null;
      if(slot===null) {skipped.push({taskId:task.id,reason:'No uninterrupted slot is available in the workday.'});continue;}
      const reasons=[];
      if(task.primaryDay===today) reasons.push('Your chosen next step');
      if(validDate(task.date)&&task.date<=today) reasons.push(task.date===today?'Due today':'Overdue');
      else if(validDate(task.date)&&distance(task.date,today)<=3) reasons.push('Due soon');
      if(resumes.has(task.id)) reasons.push('Continue from a saved session');
      if(preferred && explicit===null) reasons.push('Time suggested from '+preferred.sampleCount+' similar sessions');
      if(exceedsBudget) reasons.push('Beyond your research budget');
      if(!reasons.length) reasons.push(research?'Fits your remaining research time':'A small task that fits today');
      suggestions.push({taskId:task.id,title:task.title,minutes,planDate:today,startTime:clock(slot),role:type.role,planKind:type.planKind,project:task.project||'',reason:reasons.join(' · ')});
      intervals.push([slot,slot+minutes]);
      if(research) remaining=Math.max(0,remaining-minutes); else smallCount++;
    }
    return {suggestions,skipped,unplacedTaskIds,budgetMinutes:budget,plannedMinutes:planned,
      spentMinutes:commitment.spentMinutes,reservedMinutes:commitment.reservedMinutes,committedMinutes:commitment.committedMinutes,
      remainingMinutes:remaining,addedMinutes:suggestions.filter(item=>item.role==='Research').reduce((sum,item)=>sum+item.minutes,0)};
  }

  function nextRepeatDate(date,repeat) {
    if(repeat==='Daily') return shiftDate(date,1);
    if(repeat==='Weekly') return shiftDate(date,7);
    const d=new Date(date+'T12:00:00Z'), day=d.getUTCDate();
    d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+1);
    const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
    d.setUTCDate(Math.min(day,last));
    return d.toISOString().slice(0,10);
  }
  /** Detect repeated completions, but leave enabling recurrence to the user. */
  function suggestRecurringTasks(tasks,options={}) {
    const today=validDate(options.today)?options.today:localDay(), groups=new Map(), all=list(tasks);
    for(const task of all) {
      if(!task || task.example || task.status!=='Done' || !validDate(task.doneDate) || task.doneDate>today || task.doneDate<shiftDate(today,-180)) continue;
      const name=key(task.title);
      if(!name) continue;
      const group=groups.get(name)||[];group.push(task);groups.set(name,group);
    }
    const suggestions=[];
    for(const [name,group] of groups) {
      const related=all.filter(task=>key(task?.title)===name && !task.archivedAt);
      if(related.some(task=>task.status==='Waiting'||task.repeat&&task.repeat!=='None')) continue;
      const dated=[...new Map(group.sort((a,b)=>a.doneDate.localeCompare(b.doneDate)).map(task=>[task.doneDate,task])).values()].slice(-5);
      if(dated.length<3) continue;
      const gaps=dated.slice(1).map((task,index)=>distance(task.doneDate,dated[index].doneDate));
      const repeat=gaps.every(gap=>gap===1)?'Daily':gaps.every(gap=>gap>=6&&gap<=8)?'Weekly':gaps.every(gap=>gap>=27&&gap<=32)?'Monthly':'';
      if(!repeat) continue;
      const last=dated[dated.length-1], open=related.find(task=>task.status==='Next');
      let nextDate=nextRepeatDate(last.doneDate,repeat);
      while(nextDate<today) nextDate=nextRepeatDate(nextDate,repeat);
      suggestions.push({taskId:(open||last).id,title:last.title,repeat,nextDate,sampleCount:dated.length,reason:'Completed '+dated.length+' times at roughly '+repeat.toLowerCase()+' intervals.'});
    }
    return suggestions;
  }
  /** Only unambiguous mentions of an existing project are proposed. */
  function suggestProjectLinks(tasks,projects,options={}) {
    const milestones=new Map(list(options.milestones).map(item=>[item.id,item]));
    return list(tasks).filter(task=>task && task.status==='Next' && !task.archivedAt && !task.project && !milestones.get(task.milestone)?.project).flatMap(task=>{
      const matches=projectMatches([task.title,task.details].filter(Boolean).join(' '),projects);
      return matches.length===1?[{taskId:task.id,projectId:matches[0].id,title:task.title,projectTitle:matches[0].title,confidence:'high',reason:'The task mentions '+matches[0].title+'.'}]:[];
    });
  }
  function suggestSmallerStep(task,options={}) {
    const today=validDate(options.today)?options.today:localDay();
    if(!task || task.archivedAt || task.status!=='Next' || !text(task.title)) return null;
    const stale=validDate(task.lastTouched)&&distance(today,task.lastTouched)>=21;
    const carries=Number(task.carryCount)||0;
    if(carries<2 && !stale && task.decisionReason!=='compost') return null;
    const type=typeFor(task);
    const title=text(task.response)||(
      type.category==='reading'?'Read one paragraph and note a question: '+task.title:
      type.category==='writing'?'Write three rough bullet points: '+task.title:
      type.category==='analysis'?'Write the first unresolved step: '+task.title:
      'Open the materials and write the next step: '+task.title);
    return {taskId:task.id,title:title.slice(0,180),minutes:5,role:type.role,planKind:type.planKind,project:task.project||'',sampleCount:carries,reason:carries>=2?'This task has carried over '+carries+' times.':'This task has been untouched for at least three weeks.'};
  }

  root.QuodProductivity=Object.freeze({parseTask,inferType,estimateDuration,suggestResearchBudget,suggestTeaching,researchCommitment,suggestDayPlan,suggestRecurringTasks,suggestProjectLinks,suggestSmallerStep});
})(globalThis);
