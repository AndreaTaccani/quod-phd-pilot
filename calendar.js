'use strict';

// Calendar snapshots use RFC 5545 dates and UTC instants. No calendar credentials
// or external requests are needed. Unsupported series are reported before import.
globalThis.QuodCalendar=(()=>{
  const DAY=86400000, days=['SU','MO','TU','WE','TH','FR','SA'];
  const pad=value=>String(value).padStart(2,'0');
  const localZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
  const dayValid=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
  const shiftDay=(day,count)=>new Date(Date.parse(day+'T00:00:00Z')+count*DAY).toISOString().slice(0,10);
  const formatters=new Map();
  function formatter(zone){
    if(!formatters.has(zone)) formatters.set(zone,new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));
    return formatters.get(zone);
  }
  function at(ms,zone=localZone()){
    const p=Object.fromEntries(formatter(zone).formatToParts(new Date(ms)).filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]));
    return {year:p.year,month:p.month,day:p.day,hour:p.hour,minute:p.minute,second:p.second};
  }
  const wallStamp=p=>Date.UTC(p.year,p.month-1,p.day,p.hour||0,p.minute||0,p.second||0);
  const dateText=p=>p.year+'-'+pad(p.month)+'-'+pad(p.day);
  const sameWall=(a,b)=>['year','month','day','hour','minute','second'].every(key=>(a[key]||0)===(b[key]||0));
  function inZone(wall,zone=localZone()){
    // Test offsets on both sides of a transition. RFC 5545 chooses the first
    // occurrence of an ambiguous time and the prior offset for a missing time.
    const nominal=wallStamp(wall), offsets=[-DAY,0,DAY].map(delta=>wallStamp(at(nominal+delta,zone))-(nominal+delta));
    const matches=[...new Set(offsets)].map(offset=>nominal-offset).filter(ms=>sameWall(at(ms,zone),wall)).sort((a,b)=>a-b);
    return matches[0]??nominal-offsets[0];
  }
  function dateAt(ms,zone=localZone()){return dateText(at(ms,zone));}
  function stampForDay(day,time='00:00',zone=localZone()){
    if(!dayValid(day)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error('Choose a valid date and time.');
    const [year,month,date]=day.split('-').map(Number), [hour,minute]=time.split(':').map(Number);
    return inZone({year,month,day:date,hour,minute,second:0},zone);
  }
  const unescape=value=>String(value||'').replace(/\\([nN,;\\])/g,(_match,char)=>/[nN]/.test(char)?'\n':char);
  const escape=value=>String(value??'').replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/[,;]/g,'\\$&');
  function property(line){
    let quote=false, colon=-1;
    for(let i=0;i<line.length;i++){
      if(line[i]==='"') quote=!quote;
      if(line[i]===':'&&!quote){colon=i;break;}
    }
    if(colon<0) return null;
    const chunks=line.slice(0,colon).match(/(?:[^;"\r\n]|"[^"]*")+/g)||[];
    const name=chunks.shift()?.toUpperCase(), params={};
    for(const chunk of chunks){const split=chunk.indexOf('=');if(split>0) params[chunk.slice(0,split).toUpperCase()]=chunk.slice(split+1).replace(/^"|"$/g,'');}
    return {name,params,value:line.slice(colon+1)};
  }
  function parseDate(prop,timeZone){
    if(!prop) throw Error('Missing start date.');
    const value=prop.value.trim(), match=/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value);
    if(!match) throw Error('Unsupported or invalid calendar date.');
    const [year,month,day,hour=0,minute=0,second=0]=match.slice(1,7).map(x=>Number(x||0));
    const date=year+'-'+pad(month)+'-'+pad(day), allDay=!match[4];
    if(!dayValid(date)||hour>23||minute>59||second>59||(prop.params.VALUE==='DATE'&&!allDay)||(prop.params.VALUE&& !['DATE','DATE-TIME'].includes(prop.params.VALUE))) throw Error('Invalid calendar date or time.');
    if(allDay) return {allDay:true,day:date,key:date};
    const zone=match[7]?'UTC':prop.params.TZID||timeZone;
    try {formatter(zone);}catch{throw Error('Unsupported time zone '+zone+'. Export with an IANA time zone or UTC.');}
    const wall={year,month,day,hour,minute,second}, ms=inZone(wall,zone);
    return {allDay:false,day:date,key:String(ms),wall,zone,ms};
  }
  function duration(value){
    const match=/^P(?:(\d+)W|(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?)$/.exec(value||'');
    if(!match||!match.slice(1).some(Boolean)) throw Error('Unsupported event duration.');
    return ((+match[1]||0)*7+(+match[2]||0))*DAY+((+match[3]||0)*3600+(+match[4]||0)*60+(+match[5]||0))*1000;
  }
  function rule(value,start,timeZone){
    const parsed={};
    for(const part of value.split(';')){
      const [key,val,...extra]=part.split('=');
      if(!key||!val||extra.length||Object.hasOwn(parsed,key)) throw Error('Invalid recurrence rule.');
      parsed[key]=val;
    }
    const supported=['FREQ','INTERVAL','BYDAY','COUNT','UNTIL','WKST'];
    if(Object.keys(parsed).some(key=>!supported.includes(key))||!['DAILY','WEEKLY'].includes(parsed.FREQ)) throw Error('This recurrence is not supported. Daily and weekly series can be imported.');
    const interval=parsed.INTERVAL?Number(parsed.INTERVAL):1, count=parsed.COUNT?Number(parsed.COUNT):Infinity;
    if(!Number.isInteger(interval)||interval<1||interval>1000||count!==Infinity&&(!Number.isInteger(count)||count<1)||parsed.COUNT&&parsed.UNTIL) throw Error('Invalid recurrence interval or end.');
    const byday=parsed.BYDAY?parsed.BYDAY.split(','):null;
    if(byday?.some(day=>!days.includes(day))||parsed.WKST&&!days.includes(parsed.WKST)) throw Error('Ordinal weekdays or this week start are not supported.');
    const until=parsed.UNTIL?parseDate({value:parsed.UNTIL,params:start.allDay?{VALUE:'DATE'}:{TZID:start.zone}},timeZone):null;
    if(until&&until.allDay!==start.allDay) throw Error('The recurrence end must use the start date’s type.');
    return {frequency:parsed.FREQ,interval,count,byday,wkst:parsed.WKST||'MO',until};
  }
  function eventFrom(properties,timeZone){
    const map=new Map();
    for(const prop of properties){if(!map.has(prop.name)) map.set(prop.name,[]);map.get(prop.name).push(prop);}
    const one=name=>map.get(name)?.[0], uid=one('UID')?.value;
    if(!uid) throw Error('Missing event UID.');
    if((map.get('RRULE')?.length||0)>1||one('EXRULE')) throw Error('Multiple rules or EXRULE are not supported.');
    const recurrence=one('RECURRENCE-ID');
    if(recurrence?.params.RANGE) throw Error('Changes to this-and-future recurring events are not supported.');
    const cancelled=one('STATUS')?.value.toUpperCase()==='CANCELLED';
    const start=one('DTSTART')?parseDate(one('DTSTART'),timeZone):cancelled&&recurrence?parseDate(recurrence,timeZone):null;
    if(!start&&!cancelled) throw Error('Missing start date.');
    const end=one('DTEND')?parseDate(one('DTEND'),timeZone):null;
    if(end&&end.allDay!==start?.allDay) throw Error('Start and end dates use different types.');
    if(end&&one('DURATION')) throw Error('An event has both an end date and duration.');
    const durationValue=one('DURATION')?.value;
    const length=end?(start.allDay?Date.parse(end.day)-Date.parse(start.day):end.ms-start.ms):durationValue?duration(durationValue):start?.allDay?DAY:0;
    const durationDays=durationValue?Number(/^P(\d+)D/.exec(durationValue)?.[1]||0)+7*Number(/^P(\d+)W/.exec(durationValue)?.[1]||0):0;
    if(length<0||start?.allDay&&length%DAY!==0) throw Error('Invalid event end or all-day duration.');
    const parseList=name=>(map.get(name)||[]).flatMap(prop=>prop.value.split(',').map(value=>parseDate({...prop,value},timeZone)));
    const exclusions=parseList('EXDATE'), additions=parseList('RDATE');
    if([...exclusions,...additions].some(date=>date.allDay!==start?.allDay)) throw Error('Recurrence dates use different types.');
    return {uid:uid.slice(0,1000),title:unescape(one('SUMMARY')?.value||'Untitled event').slice(0,500),description:unescape(one('DESCRIPTION')?.value).slice(0,5000),
      location:unescape(one('LOCATION')?.value).slice(0,500),start,length,durationDays,cancelled,busy:one('TRANSP')?.value.toUpperCase()!=='TRANSPARENT',
      recurrence:recurrence?parseDate(recurrence,timeZone):null,rule:one('RRULE')?rule(one('RRULE').value,start,timeZone):null,exclusions,additions};
  }
  function occurrenceEnd(event,date){
    if(event.durationDays&&!date.allDay){
      const [year,month,day]=shiftDay(date.day,event.durationDays).split('-').map(Number);
      return inZone({...date.wall,year,month,day},date.zone)+event.length-event.durationDays*DAY;
    }
    return date.ms+event.length;
  }
  function occurrences(event,{startDay,endDay,timeZone,maxOccurrences}){
    const {start,rule:rr}=event, result=new Map();
    const within=date=>date.allDay?date.day<endDay&&shiftDay(date.day,Math.max(1,event.length/DAY))>startDay:
      date.ms<stampForDay(endDay,'00:00',timeZone)&&Math.max(date.ms+1,occurrenceEnd(event,date))>stampForDay(startDay,'00:00',timeZone);
    const add=date=>{if(within(date)) result.set(date.key,date);};
    if(!rr) add(start);
    else {
      const first=Date.parse(start.day+'T00:00:00Z'), last=Date.parse(shiftDay(endDay,1)+'T00:00:00Z');
      if((last-first)/DAY>366*150) throw Error('The recurrence starts too far in the past.');
      const firstDow=new Date(first).getUTCDay(), weekStart=days.indexOf(rr.wkst), anchor=first-((firstDow-weekStart+7)%7)*DAY;
      let generated=0;
      for(let ms=first;ms<last;ms+=DAY){
        const index=Math.round((ms-first)/DAY), weekday=days[new Date(ms).getUTCDay()];
        const matches=rr.frequency==='DAILY'?index%rr.interval===0&&(!rr.byday||rr.byday.includes(weekday)):
          Math.floor((ms-anchor)/(7*DAY))%rr.interval===0&&(rr.byday||[days[firstDow]]).includes(weekday);
        // DTSTART belongs to the set; a mismatching BYDAY is rejected below.
        if(!matches) continue;
        const day=new Date(ms).toISOString().slice(0,10), [year,month,date]=day.split('-').map(Number);
        const occurrence=start.allDay?{allDay:true,day,key:day}:(()=>{const wall={...start.wall,year,month,day:date}, instant=inZone(wall,start.zone);return {...start,day,wall,ms:instant,key:String(instant)};})();
        if(rr.until&&(start.allDay?day>rr.until.day:occurrence.ms>rr.until.ms)) break;
        if(++generated>rr.count) break;
        add(occurrence);
        if(result.size>maxOccurrences) throw Error('Too many events in this series. Import a shorter date range.');
      }
      if(rr.byday&&!rr.byday.includes(days[firstDow])) throw Error('The start date does not match the recurring weekdays.');
    }
    event.additions.forEach(add);
    event.exclusions.forEach(date=>result.delete(date.key));
    return result;
  }
  function normalized(event,date,key=date.key){
    const item={id:event.uid+'::'+key,uid:event.uid,instance:key,title:event.title,description:event.description,location:event.location,busy:event.busy,allDay:date.allDay,source:'import'};
    if(date.allDay) Object.assign(item,{startDate:date.day,endDate:shiftDay(date.day,Math.max(1,event.length/DAY))});
    else Object.assign(item,{start:date.ms,end:occurrenceEnd(event,date),timeZone:date.zone});
    return item;
  }
  function parseICS(text,options={}){
    if(typeof text!=='string'||text.length>5_000_000) throw Error('Choose an iCalendar file smaller than 5 MB.');
    const timeZone=options.timeZone||localZone(), startDay=options.startDay||dateAt(Date.now(),timeZone), endDay=options.endDay||shiftDay(startDay,181), maxOccurrences=options.maxOccurrences||2000;
    if(!dayValid(startDay)||!dayValid(endDay)||endDay<=startDay||Date.parse(endDay)-Date.parse(startDay)>367*DAY) throw Error('Choose an import window of at most one year.');
    const lines=text.replace(/^\uFEFF/,'').replace(/\r?\n[ \t]/g,'').split(/\r?\n/), groups=new Map(), warnings=[], stack=[];
    let event=null, calendars=0, seen=0, method='';
    for(const line of lines){
      const prop=property(line);if(!prop) continue;
      if(prop.name==='BEGIN'){
        stack.push(prop.value.toUpperCase());
        if(prop.value.toUpperCase()==='VCALENDAR') calendars++;
        if(prop.value.toUpperCase()==='VEVENT') event=[];
      } else if(prop.name==='END'){
        const type=prop.value.toUpperCase();
        if(stack.pop()!==type) throw Error('This calendar file has mismatched sections.');
        if(type==='VEVENT'&&event){
          seen++;
          const uid=event.find(x=>x.name==='UID')?.value||'missing-'+seen;
          if(!groups.has(uid)) groups.set(uid,[]);
          groups.get(uid).push(event);event=null;
        }
      } else if(event&&stack.at(-1)==='VEVENT') event.push(prop);
      else if(stack.at(-1)==='VCALENDAR'&&prop.name==='METHOD') method=prop.value.toUpperCase();
    }
    if(calendars!==1||stack.length) throw Error('Choose a complete .ics calendar export.');
    const events=[], replacedUIDs=[], removedInstances=[];
    for(const [uid,records] of groups){
      try {
        const parsed=records.map(record=>eventFrom(method==='CANCEL'?[...record.filter(prop=>prop.name!=='STATUS'),{name:'STATUS',params:{},value:'CANCELLED'}]:record,timeZone)), masters=parsed.filter(item=>!item.recurrence), overrides=parsed.filter(item=>item.recurrence);
        if(masters.length>1) throw Error('Duplicate master events with the same UID.');
        const master=masters[0], incoming=new Map(), removed=[];
        if(master&&!master.cancelled){
          const dates=occurrences(master,{startDay,endDay,timeZone,maxOccurrences});
          for(const [key,date] of dates) incoming.set(key,normalized(master,date,key));
        }
        for(const override of overrides){
          const key=override.recurrence.key;
          incoming.delete(key);
          removed.push(uid+'::'+key);
          if(override.cancelled) continue;
          if(master?.cancelled) continue;
          // A moved occurrence retains its original identity for deduplication.
          const dates=occurrences({...override,rule:null,exclusions:[],additions:[]},{startDay,endDay,timeZone,maxOccurrences});
          if(dates.size) incoming.set(key,normalized(override,override.start,key));
        }
        if(events.length+incoming.size>5000) throw Error('The calendar contains more than 5,000 events in this window.');
        events.push(...incoming.values());
        removedInstances.push(...removed);
        if(master) replacedUIDs.push(uid);
      } catch(error){warnings.push({uid,title:unescape(records[0].find(x=>x.name==='SUMMARY')?.value||'Calendar event'),message:error.message});}
    }
    return {events:events.sort((a,b)=>String(a.startDate||a.start).localeCompare(String(b.startDate||b.start))),warnings,replacedUIDs,removedInstances,startDay,endDay,timeZone,sourceCount:seen};
  }
  function validate(raw){
    const events=Array.isArray(raw?.events)?raw.events:[], ids=new Set();
    const clean=events.filter(event=>{
      if(!event||typeof event.id!=='string'||typeof event.uid!=='string'||typeof event.title!=='string'||ids.has(event.id)) return false;
      const valid=event.allDay===true?dayValid(event.startDate)&&dayValid(event.endDate)&&event.endDate>event.startDate:
        Number.isFinite(event.start)&&Number.isFinite(event.end)&&event.end>=event.start;
      if(valid) ids.add(event.id);
      return valid;
    }).slice(0,10000).map(event=>({...event,source:'import',busy:event.busy!==false}));
    const clock=value=>/^([01]\d|2[0-3]):[0-5]\d$/.test(value||'');
    const workStart=clock(raw?.workStart)?raw.workStart:'09:00', workEnd=clock(raw?.workEnd)&&raw.workEnd>workStart?raw.workEnd:'17:00';
    return {events:clean,imports:Array.isArray(raw?.imports)?raw.imports.filter(item=>typeof item?.name==='string'&&dayValid(item.through)).slice(-10):[],workStart:workStart<workEnd?workStart:'09:00',workEnd};
  }
  function mergeImport(calendar,parsed,{name='Calendar export',importedAt=Date.now()}={}){
    const current=validate(calendar), replace=new Set(parsed.replacedUIDs), removed=new Set(parsed.removedInstances);
    const events=new Map(current.events.filter(item=>!replace.has(item.uid)&&!removed.has(item.id)).map(item=>[item.id,item]));
    for(const item of parsed.events) events.set(item.id,{...item});
    return {...current,events:[...events.values()],imports:[...current.imports,{name:name.slice(0,150),importedAt,through:shiftDay(parsed.endDay,-1),count:parsed.events.length}].slice(-10)};
  }
  function intervals(events,day,{timeZone=localZone(),workStart='00:00',workEnd='24:00'}={}){
    const lo=stampForDay(day,workStart,timeZone), hi=workEnd==='24:00'?stampForDay(shiftDay(day,1),'00:00',timeZone):stampForDay(day,workEnd,timeZone), result=[];
    if(hi<=lo) return [];
    for(const event of events){
      if(event.busy===false) continue;
      let start=event.start,end=event.end;
      if(event.allDay){if(event.startDate<=day&&event.endDate>day){start=lo;end=hi;}else continue;}
      if(!Number.isFinite(start)||!Number.isFinite(end)) continue;
      const a=Math.max(start,lo),b=Math.min(end,hi);
      if(b>a) result.push([a,b]);
    }
    result.sort((a,b)=>a[0]-b[0]);
    const merged=[];
    for(const interval of result){const last=merged.at(-1);if(last&&interval[0]<=last[1])last[1]=Math.max(last[1],interval[1]);else merged.push([...interval]);}
    return merged;
  }
  function busyMinutes(events,day,options={}){return Math.round(intervals(events,day,options).reduce((sum,[start,end])=>sum+end-start,0)/60000);}
  function itemsOnDay(items,day,timeZone=localZone()){
    const lo=stampForDay(day,'00:00',timeZone),hi=stampForDay(shiftDay(day,1),'00:00',timeZone);
    return items.filter(item=>item.allDay?item.startDate<=day&&item.endDate>day:item.start<hi&&Math.max(item.end,item.start+1)>lo)
      .sort((a,b)=>Number(b.allDay)-Number(a.allDay)||(a.start||0)-(b.start||0)||a.title.localeCompare(b.title));
  }
  function collectItems(workspace,{from,to,includeImported=true,timeZone=localZone()}={}){
    const items=[],add=(record,collection,kind,date,time='',minutes=0)=>{
      if(!dayValid(date)||!record?.id) return;
      const identity=collection==='tasks'?(['Planned task','Completed task'].includes(kind)?'plan':'due'):collection;
      const item={id:'quod-'+collection+'-'+record.id+'-'+identity,uid:'quod-'+collection+'-'+record.id+'-'+identity+'@quod.local',title:record.title,kind,collection,recordId:record.id,source:'quod',busy:false,description:[record.details,minutes&&minutes+' minutes planned'].filter(Boolean).join('\n')};
      if(/^([01]\d|2[0-3]):[0-5]\d$/.test(time)){item.start=stampForDay(date,time,timeZone);item.end=item.start+Math.max(0,Number(minutes)||0)*60000;item.allDay=false;item.busy=item.end>item.start&&['meetings','tasks'].includes(collection);}
      else {item.startDate=date;item.endDate=shiftDay(date,1);item.allDay=true;}
      items.push(item);
    };
    for(const task of workspace.tasks||[]){
      if(task.archivedAt) continue;
      add(task,'tasks',task.status==='Done'?'Completed task':'Planned task',task.planDate,task.startTime,task.minutes);
      if(task.status!=='Done'&&task.date&&task.date!==task.planDate) add(task,'tasks',task.status==='Waiting'?'Follow-up':'Task deadline',task.date);
    }
    for(const meeting of workspace.meetings||[]) add(meeting,'meetings','Meeting',meeting.date,meeting.startTime,meeting.minutes);
    for(const milestone of workspace.milestones||[]) if(milestone.status!=='Done') add(milestone,'milestones','Milestone',milestone.date);
    for(const entry of workspace.pipeline||[]) if(!['Published','Awarded','Closed'].includes(entry.status)) add(entry,'pipeline','Deadline',entry.date);
    if(includeImported) items.push(...validate(workspace.calendar).events.map(item=>({...item,kind:'Calendar event'})));
    if(!from&&!to) return items;
    const lo=from?stampForDay(from,'00:00',timeZone):-Infinity,hi=to?stampForDay(to,'00:00',timeZone):Infinity;
    return items.filter(item=>item.allDay?(!to||item.startDate<to)&&(!from||item.endDate>from):item.start<hi&&Math.max(item.end,item.start+1)>lo);
  }
  function fold(line){
    let bytes=0,result='';
    for(const char of line){const size=new TextEncoder().encode(char).length;if(bytes+size>75){result+='\r\n ';bytes=1;}result+=char;bytes+=size;}
    return result;
  }
  function toICS(items,{now=Date.now()}={}){
    const stamp=ms=>new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g,''),lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Quod//Research calendar//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH'];
    for(const item of items){
      if(!item||!item.title) continue;
      if(item.allDay?(!dayValid(item.startDate)||!dayValid(item.endDate)||item.endDate<=item.startDate):(!Number.isFinite(item.start)||!Number.isFinite(item.end)||item.end<item.start)) continue;
      lines.push('BEGIN:VEVENT','UID:'+escape(item.uid||item.id+'@quod.local'),'DTSTAMP:'+stamp(now));
      if(item.allDay) lines.push('DTSTART;VALUE=DATE:'+item.startDate.replaceAll('-',''),'DTEND;VALUE=DATE:'+item.endDate.replaceAll('-',''));
      else {lines.push('DTSTART:'+stamp(item.start));if(item.end>item.start)lines.push('DTEND:'+stamp(item.end));}
      lines.push('SUMMARY:'+escape(item.title));
      if(item.description) lines.push('DESCRIPTION:'+escape(item.description));
      if(item.location) lines.push('LOCATION:'+escape(item.location));
      lines.push('TRANSP:'+(item.busy===false?'TRANSPARENT':'OPAQUE'),'END:VEVENT');
    }
    lines.push('END:VCALENDAR','');
    return lines.map(fold).join('\r\n');
  }
  return {parseICS,mergeImport,validate,busyMinutes,intervals,itemsOnDay,collectItems,toICS,dateAt,stampForDay,shiftDay,localZone};
})();

function loadCalendar(raw){return QuodCalendar.validate(raw);}
let calendarStart='', pendingCalendarImport=null;
function calendarTime(item){
  if(item.allDay) return quodText(item.source==='import'?'All day':'No time set');
  const options={hour:'2-digit',minute:'2-digit'},start=new Date(item.start).toLocaleTimeString(QuodPreferences.locale(),options);
  return start+(item.end>item.start?'–'+new Date(item.end).toLocaleTimeString(QuodPreferences.locale(),options):'');
}

function calendarColor(item){
  if(item.kind==='Completed task')return 'work-color-completed';
  if(['Task deadline','Deadline','Follow-up','Milestone'].includes(item.kind))return 'work-color-deadline';
  if(item.kind==='Meeting')return 'work-color-meeting';
  if(item.source==='import')return 'work-color-imported';
  const task=item.collection==='tasks'?find('tasks',item.recordId):null;
  return task?workColorClass(task):'work-color-research';
}
function calendarItemRow(item){
  const action=item.source==='quod'?iconButton(quodText('Edit')+' '+item.title,'edit','edit',frag(item.collection,item.recordId)):
    iconButton(quodText('Delete')+' '+item.title,'close','calendar-remove',item.id);
  return '<article class="calendar-event '+calendarColor(item)+'"><p class="calendar-event-time">'+e(calendarTime(item))+'</p>'+
    '<h3>'+e(item.title)+'</h3>'+txt(quodText(item.kind||'Calendar event'),'meta')+(item.location?txt(item.location,'meta'):'')+action+'</article>';
}
function calendarDayHeader(day,p,month=false){
  const week=p.weekNumbers?' <span class="calendar-week-number" title="'+e(quodText('Week number'))+'">W'+QuodPreferences.isoWeek(day).week+'</span>':'';
  return '<header><p class="eyebrow">'+e(displayDate(day,{weekday:month?'short':'long'}))+week+'</p>'+
    '<h2><time datetime="'+day+'">'+e(displayDate(day,month?{day:'numeric'}:{month:'short',day:'numeric'}))+'</time></h2>'+
    iconButton(quodText('Add a task')+' '+displayDate(day),'plus','calendar-add-task',day)+'</header>';
}
function calendarTimedDay(day,events,p,c){
  const slots=QuodPreferences.slots(c.workStart,c.workEnd,p.interval);
  const a=QuodCalendar.stampForDay(day,c.workStart),b=QuodCalendar.stampForDay(day,c.workEnd);
  const untimed=events.filter(item=>item.allDay);
  const timed=events.filter(item=>!item.allDay);
  const outside=timed.filter(item=>item.start<a||item.start>=b);
  const within=timed.filter(item=>item.start>=a&&item.start<b);
  const content=slots.map(slot=>{
    const lo=QuodCalendar.stampForDay(day,slot.start),hi=QuodCalendar.stampForDay(day,slot.end);
    return '<div class="calendar-time-slot" data-slot="'+slot.start+'"><span class="calendar-slot-label">'+e(slot.start)+'</span><div>'+
      within.filter(item=>item.start>=lo&&item.start<hi).map(calendarItemRow).join('')+'</div></div>';
  }).join('');
  return '<section class="calendar-day'+(day===today()?' calendar-today':'')+'" data-calendar-day="'+day+'">'+calendarDayHeader(day,p)+
    (untimed.length?'<div class="calendar-untimed">'+untimed.map(calendarItemRow).join('')+'</div>':'')+
    '<div class="calendar-slots" aria-label="'+e(quodText('Time slots'))+'">'+content+'</div>'+
    (outside.length?'<div class="calendar-outside"><h3>'+e(quodText('Outside working hours'))+'</h3>'+outside.map(calendarItemRow).join('')+'</div>':'')+'</section>';
}
function calendarMonthDay(day,events,p,month){
  return '<section class="calendar-day calendar-month-day'+(day.startsWith(month)?'':' calendar-other-month')+(day===today()?' calendar-today':'')+'" data-calendar-day="'+day+'">'+
    '<div class="calendar-month-heading"><button type="button" class="calendar-date-button" data-action="calendar-open-day" data-value="'+day+'" aria-label="'+e(quodText('Open day')+' '+displayDate(day,{weekday:'long',month:'long',day:'numeric',year:'numeric'}))+'">'+e(String(Number(day.slice(8))))+'</button>'+
    (p.weekNumbers&&QuodPreferences.dayOf(day)===p.weekStart?'<span class="calendar-week-number">W'+QuodPreferences.isoWeek(QuodPreferences.shift(day,(4-p.weekStart+7)%7)).week+'</span>':'')+'</div>'+
    events.slice(0,3).map(item=>'<button type="button" class="calendar-month-event '+calendarColor(item)+'" data-action="'+(item.source==='quod'?'edit':'calendar-open-day')+'" data-value="'+e(item.source==='quod'?frag(item.collection,item.recordId):day)+'"><span class="calendar-event-time">'+e(calendarTime(item))+'</span><span>'+e(item.title)+'</span></button>').join('')+
    (events.length>3?button('+'+(events.length-3)+' '+quodText('more'),'calendar-open-day',day,'ghost'):'')+'</section>';
}
function calendarView(){
  const p=personalization(), anchor=validDay(calendarStart)?calendarStart:today(),range=QuodPreferences.calendarRange(anchor,p),calendar=loadCalendar(state.calendar);
  const items=QuodCalendar.collectItems(state,{from:range.start,to:range.end});
  const mode=range.mode;
  const contents=range.days.map(day=>{
    const events=QuodCalendar.itemsOnDay(items,day),busy=QuodCalendar.busyMinutes(calendar.events,day,{workStart:calendar.workStart,workEnd:calendar.workEnd});
    if(mode==='agenda'&&!events.length)return '';
    if(mode==='month')return calendarMonthDay(day,events,p,range.month);
    if(mode==='day'||mode==='three')return calendarTimedDay(day,events,p,calendar);
    return '<section class="calendar-day'+(day===today()?' calendar-today':'')+'" data-calendar-day="'+day+'">'+calendarDayHeader(day,p)+
      (busy?txt(workDuration(busy)+' '+quodText('busy in your workday'),'calendar-busy'):'')+
      (events.length?events.map(calendarItemRow).join(''):empty(quodText('Nothing scheduled')))+'</section>';
  }).join('');
  const weekdays=mode==='month'?'<div class="calendar-month-weekdays">'+Array.from({length:7},(_,i)=>'<span>'+e(quodText(QuodPreferences.weekdays[(p.weekStart+i)%7]))+'</span>').join('')+'</div>':'';
  const title=mode==='month'?displayDate(anchor,{month:'long',year:'numeric'}):mode==='day'?displayDate(anchor,{weekday:'long',month:'long',day:'numeric',year:'numeric'}):
    displayDate(range.start,{month:'long',day:'numeric'})+' – '+displayDate(shift(range.end,-1),{month:'long',day:'numeric',year:'numeric'});
  const imported=calendar.imports.at(-1);
  return heading(quodText('Calendar'),title,
    '<div class="inline wrap-inline">'+button(quodText('Import calendar'),'calendar-import','','secondary','calendar')+button(quodText('Export Quod calendar'),'calendar-export-all','','ghost','download')+'</div>')+
    '<div class="calendar-toolbar"><div class="inline wrap-inline">'+button(quodText('Previous'),'calendar-shift','-1','secondary')+button(quodText('Today'),'calendar-today','','ghost')+button(quodText('Next'),'calendar-shift','1','secondary')+'</div>'+
    '<div class="filters" aria-label="'+e(quodText('Calendar view'))+'">'+QuodPreferences.views.map(([key,label])=>'<button type="button" class="chip-button'+(mode===key?' selected':'')+'" aria-pressed="'+(mode===key)+'" data-action="calendar-mode" data-value="'+key+'">'+e(quodText(label))+'</button>').join('')+'</div></div>'+
    (imported?'<p class="meta calendar-import-status">'+e(imported.name)+' · imported through '+e(displayDate(imported.through,{month:'short',day:'numeric',year:'numeric'}))+'. Import again to refresh changes.</p>':'')+
    weekdays+'<div class="calendar-'+mode+'" data-calendar-view="'+mode+'" style="--workday-count:'+p.workdays.length+'">'+(contents||empty(quodText('No events in this period.')))+'</div>'+
    '<div class="section-gap">'+panel(quodText('Plan around your calendar'),txt(quodText("Imported events stay in your calendar. Review their effect on your research time before changing a budget."),'muted')+
      '<div class="inline wrap-inline compact">'+button(quodText('Review available time'),'calendar-budget','','secondary')+button(quodText('Advisor meetings'),'page','advisor','ghost')+button(quodText('Calendar preferences'),'page','settings','ghost')+'</div>',{className:'subtle'})+'</div>';
}
function calendarImportDialog(){
  pendingCalendarImport=null;
  dialog(quodText("Import your calendar"),form('calendar-load',txt(quodText("Choose an .ics export from Google Calendar, Outlook, Apple Calendar, or another calendar app. Review the events before adding them. This is a snapshot; import a fresh file to update it."),'muted')+
    '<label class="field">'+e(quodText("Calendar file"))+'<input type="file" name="file" accept=".ics,text/calendar" required></label>'+
    pair(field(quodText("From"),'from',today(),{type:'date',required:true}),field(quodText("Through"),'through',shift(today(),180),{type:'date',required:true}))+
    txt(quodText("Daily and weekly recurrence, time zones, exclusions, and individual occurrence changes are supported. Any unsupported series are listed in the preview."),'meta'),'Preview events'));
}
function calendarBudgetDialog(){
  const calendar=loadCalendar(state.calendar);
  dialog(quodText("Review available time"),form('calendar-budget',pair(field(quodText("Workday starts"),'workStart',calendar.workStart,{type:'time',required:true}),field(quodText("Workday ends"),'workEnd',calendar.workEnd,{type:'time',required:true}))+
    field(quodText("Date"),'date',today(),{type:'date',min:today(),required:true})+txt(quodText("Overlapping busy events count once. Quod will suggest a research budget within the free time in this window. Existing tasks stay scheduled."),'meta'),'Preview budget'));
}
async function calendarSubmit(method,target,data){
  if(method==='calendar-load'){
    if(!data.file?.size) throw Error(quodText("Choose an .ics calendar file."));
    if(data.file.size>5_000_000) throw Error('Choose a calendar export smaller than 5 MB.');
    if(!validDay(data.from)||!validDay(data.through)||data.through<data.from) throw Error(quodText("Choose a valid date range."));
    const session=dialogSession,contents=await data.file.text();
    if(session!==dialogSession||!modal.open) return true;
    const parsed=QuodCalendar.parseICS(contents,{startDay:data.from,endDay:shift(data.through,1)});
    if(!parsed.sourceCount) throw Error('This file has no calendar events.');
    pendingCalendarImport={parsed,name:data.file.name};
    const updated=loadCalendar(state.calendar).events.filter(item=>parsed.replacedUIDs.includes(item.uid)||parsed.removedInstances.includes(item.id)).length;
    dialog(quodText("Review calendar import"),txt(parsed.events.length+' events · '+displayDate(data.from)+' to '+displayDate(data.through),'plan-question')+
      txt('Event times are shown in '+parsed.timeZone+'.'+(updated?' This replaces '+updated+' previously imported occurrences from matching series.':''),'meta')+
      (parsed.warnings.length?'<div class="callout warning"><h3>'+parsed.warnings.length+' series skipped</h3>'+parsed.warnings.map(item=>txt(item.title+': '+item.message,'meta')).join('')+'</div>':'')+
      '<div class="calendar-preview">'+parsed.events.slice(0,12).map(item=>listRow(item.title,txt((item.allDay?displayDate(item.startDate):displayDate(QuodCalendar.dateAt(item.start)))+' · '+calendarTime(item),'meta'))).join('')+'</div>'+
      (parsed.events.length>12?txt('And '+(parsed.events.length-12)+' more events.','meta'):'')+
      txt('Your tasks and research budgets stay as they are. Cancelled or excluded occurrences in supported series are removed from the previous snapshot.','meta')+
      '<div class="form-actions">'+cancel()+(parsed.events.length||updated?button(quodText("Import events"),'calendar-accept','','primary'):'')+'</div>');
    return true;
  }
  if(method==='calendar-budget'){
    if(!validDay(data.date)||data.date<today()||!/^([01]\d|2[0-3]):[0-5]\d$/.test(data.workStart)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(data.workEnd)||data.workEnd<=data.workStart) throw Error('Choose today or a future date and a workday ending after it starts.');
    const calendar=loadCalendar(state.calendar),windowOptions={workStart:data.workStart,workEnd:data.workEnd};
    const windowMinutes=(QuodCalendar.stampForDay(data.date,data.workEnd)-QuodCalendar.stampForDay(data.date,data.workStart))/60000;
    const busy=QuodCalendar.busyMinutes(calendar.events,data.date,windowOptions),current=researchBudget(data.date),proposed=Math.min(current,Math.max(0,Math.floor(windowMinutes-busy)));
    dialog(quodText("Suggested research budget"),form('calendar-budget-apply',txt(displayDate(data.date,{weekday:'long',month:'long',day:'numeric'}),'plan-question')+
      txt(workDuration(busy)+' busy · '+workDuration(Math.max(0,windowMinutes-busy))+' free between '+data.workStart+' and '+data.workEnd+'.','muted')+
      txt('Current research budget: '+workDuration(current)+'. Suggested budget: '+workDuration(proposed)+'.','muted')+
      '<input type="hidden" name="date" value="'+e(data.date)+'"><input type="hidden" name="minutes" value="'+proposed+'"><input type="hidden" name="workStart" value="'+e(data.workStart)+'"><input type="hidden" name="workEnd" value="'+e(data.workEnd)+'">'+
      txt('Applying this saves the workday window and this date’s budget. Tasks already scheduled are kept.','meta'),'Apply budget'));
    return true;
  }
  if(method==='calendar-budget-apply'){
    if(!validDay(data.date)||data.date<today()||!Number.isInteger(Number(data.minutes))||Number(data.minutes)<0||Number(data.minutes)>960||!/^([01]\d|2[0-3]):[0-5]\d$/.test(data.workStart)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(data.workEnd)||data.workEnd<=data.workStart) throw Error('Review this budget again.');
    state.calendar={...loadCalendar(state.calendar),workStart:data.workStart,workEnd:data.workEnd};
    state.workHours.days[data.date]={...state.workHours.days[data.date],budget:Number(data.minutes)};
    closeDialog();commit('Calendar budget saved.');return true;
  }
  return false;
}
const calendarActions={
  'calendar-import':calendarImportDialog,
  'calendar-accept':()=>{
    if(!pendingCalendarImport) return;
    const {parsed,name}=pendingCalendarImport;
    state.calendar=QuodCalendar.mergeImport(state.calendar,parsed,{name});pendingCalendarImport=null;
    closeDialog();commit(parsed.events.length+' calendar events imported.');
  },
  'calendar-remove':key=>{
    const calendar=loadCalendar(state.calendar),item=calendar.events.find(event=>event.id===key);
    if(!item) return;
    state.calendar={...calendar,events:calendar.events.filter(event=>event.id!==key)};
    commit('Event removed from this calendar snapshot.');
  },
  'calendar-shift':value=>{const amount=Number(value);if(![-1,1].includes(amount))return;calendarStart=QuodPreferences.moveCalendar(calendarStart||today(),personalization(),amount);render();},
  'calendar-today':()=>{calendarStart=today();render();},
  'calendar-mode':value=>{if(!QuodPreferences.views.some(([key])=>key===value))return;state.settings.personalization=QuodPreferences.normalize({...personalization(),calendarView:value});commit();},
  'calendar-open-day':day=>{if(!validDay(day))return;calendarStart=day;state.settings.personalization=QuodPreferences.normalize({...personalization(),calendarView:'day'});commit();},
  'calendar-add-task':day=>{if(validDay(day))quickTaskDialog({planDate:day>=today()?day:today(),minutes:30});},
  'calendar-budget':calendarBudgetDialog,
  'calendar-export-all':()=>{
    const items=QuodCalendar.collectItems(state,{from:today(),to:shift(today(),366),includeImported:false});
    if(!items.length) return notify('Add a planned task, meeting, or deadline before exporting.');
    download(exportName('-calendar.ics'),QuodCalendar.toICS(items),'text/calendar;charset=utf-8');
    notify(quodText("Calendar exported. Import it in your calendar app; future edits need a new export."));
  }
};
