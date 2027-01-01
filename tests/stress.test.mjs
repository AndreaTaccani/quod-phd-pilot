import assert from 'node:assert/strict';
import test from 'node:test';
process.env.TZ='UTC';
await import('../productivity.js');
await import('../calendar.js');
const P=globalThis.QuodProductivity,C=globalThis.QuodCalendar;
const day='2026-12-07', dayEnd='2026-12-08';
const instant=(minute,second=0)=>Date.parse(day+'T00:00:00Z')+minute*60000+second*1000;
const clock=minute=>String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
const stamp=ms=>new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g,'');
const event=(uid,title,start,end)=>({id:uid+'::'+start,uid,instance:String(start),title,start,end,busy:true,allDay:false});
const wrap=events=>['BEGIN:VCALENDAR','VERSION:2.0',...events.flatMap(e=>['BEGIN:VEVENT','UID:'+e.uid,'DTSTART:'+stamp(e.start),'DTEND:'+stamp(e.end),'SUMMARY:'+e.title,'END:VEVENT']),'END:VCALENDAR',''].join('\r\n');
function rng(seed){let s=seed;return n=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s%n;};}
for(let seed=1;seed<=100;seed++) test('isolated stress scenario '+seed,()=>{
  const random=rng(seed), duration=5+5*random(12), title='Read section '+seed;
  const parsed=P.parseTask(title+' tomorrow for '+duration+' minutes',{today:day,defaultDate:day});
  assert.equal(parsed.title,title);assert.equal(parsed.minutes,duration);assert.equal(parsed.planDate,dayEnd);assert.equal(parsed.planKind,'reading');
  const now=instant(540+5*random(12),1+random(59));
  const busyStart=600+random(60),busyEnd=busyStart+5+random(25);
  const imported=[event('a-'+seed,'Seminar',instant(busyStart,1+random(59)),instant(busyEnd,1+random(59))),event('b-'+seed,'Meeting',instant(busyStart+2),instant(busyEnd+7,1+random(59)))];
  const calendar=C.parseICS(wrap(imported),{startDay:day,endDay:dayEnd,timeZone:'UTC'});
  assert.equal(calendar.warnings.length,0);assert.equal(calendar.events.length,2);
  const first=C.mergeImport(null,calendar), twice=C.mergeImport(first,calendar);
  assert.equal(twice.events.length,2);assert.deepEqual(first.events,twice.events);
  const roundTrip=C.parseICS(C.toICS(twice.events,{now}),{startDay:day,endDay:dayEnd,timeZone:'UTC'});
  assert.deepEqual(roundTrip.events.map(e=>[e.uid,e.start,e.end]),calendar.events.map(e=>[e.uid,e.start,e.end]));
  const tasks=[{id:'reserved',title:'Reserved',status:'Next',role:'Research',planKind:'deep',minutes:30,planDate:day,startTime:'12:00'},{id:'future',title:'Future',status:'Next',role:'Research',planKind:'deep',minutes:20,planDate:dayEnd},{id:'waiting',title:'Waiting',status:'Waiting',role:'Research',minutes:20},...Array.from({length:12},(_,i)=>({id:'candidate-'+i,title:'Write step '+i,status:'Next',role:'Research',planKind:'deep',minutes:5+5*random(12),...(i===0?{date:day}:{})}))];
  const logs=[{kind:'Focus',date:day,role:'Research',minutes:15,seconds:900}];
  const budget=90+5*random(25), opts={today:day,now,tasks,logs,budgetMinutes:budget,busyEvents:twice.events,workStart:'09:00',workEnd:'17:00',limit:12};
  const snapshot=JSON.stringify(opts), plan=P.suggestDayPlan(opts);
  assert.equal(JSON.stringify(opts),snapshot);assert.ok(plan.suggestions.length>0);
  assert.ok(plan.committedMinutes+plan.addedMinutes<=budget);assert.equal(plan.spentMinutes,15);
  const occupied=twice.events.map(e=>[e.start,e.end]);occupied.push([instant(720),instant(750)]);
  for(const s of plan.suggestions){assert.match(s.taskId,/^candidate-/);assert.equal(s.planDate,day);const [h,m]=s.startTime.split(':').map(Number), start=instant(h*60+m),end=start+s.minutes*60000;assert.ok(start>=now,`seed ${seed}: ${s.startTime} precedes current instant`);assert.ok(end<=instant(1020));assert.ok(occupied.every(([a,b])=>end<=a||start>=b),`seed ${seed}: ${s.startTime} overlaps an event or another task`);occupied.push([start,end]);}
  assert.equal(tasks[1].planDate,dayEnd);
});
