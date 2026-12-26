import test from 'node:test';
import assert from 'node:assert/strict';
await import('../calendar.js');
const C=globalThis.QuodCalendar;
const wrap=(...records)=>['BEGIN:VCALENDAR','VERSION:2.0',...records.flatMap(lines=>['BEGIN:VEVENT',...lines,'END:VEVENT']),'END:VCALENDAR',''].join('\r\n');
const options={startDay:'2026-12-01',endDay:'2027-01-01',timeZone:'Europe/Berlin'};

test('UTC and TZID events retain their instants and decode escaped/folded text',()=>{
  const parsed=C.parseICS(wrap(['UID:event-1','DTSTART:20261207T090000Z','DTEND:20261207T100000Z','SUMMARY:Read\\, discuss\\; paper\\nPart 1','DESCRIPTION:An extended','  description']),options);
  assert.equal(parsed.warnings.length,0);
  assert.equal(parsed.events[0].start,Date.parse('2026-12-07T09:00:00Z'));
  assert.equal(parsed.events[0].title,'Read, discuss; paper\nPart 1');
  assert.equal(parsed.events[0].description,'An extended description');
  const local=C.parseICS(wrap(['UID:teaching','DTSTART;TZID=Europe/Berlin:20261208T100000','DTEND;TZID=Europe/Berlin:20261208T113000','SUMMARY:Teach']),options);
  assert.equal(local.events[0].start,Date.parse('2026-12-08T09:00:00Z'));
  assert.equal(local.events[0].end-local.events[0].start,90*60000);
});

test('weekly teaching series preserves local time through daylight saving',()=>{
  const parsed=C.parseICS(wrap(['UID:weekly','DTSTART;TZID=Europe/Berlin:20261019T090000','DTEND;TZID=Europe/Berlin:20261019T103000','RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=3','SUMMARY:Teaching']),{startDay:'2026-10-01',endDay:'2026-11-15',timeZone:'Europe/Berlin'});
  assert.deepEqual(parsed.events.map(event=>new Date(event.start).toISOString()),['2026-10-19T07:00:00.000Z','2026-10-26T08:00:00.000Z','2026-11-02T08:00:00.000Z']);
  assert.ok(parsed.events.every(event=>event.end-event.start===90*60000));
});

test('nominal day duration follows a DST transition while clock-hour duration stays exact',()=>{
  const parsed=C.parseICS(wrap(['UID:day','DTSTART;TZID=Europe/Berlin:20261024T120000','DURATION:P1D','SUMMARY:One calendar day'],['UID:hours','DTSTART;TZID=Europe/Berlin:20261024T120000','DURATION:PT24H','SUMMARY:24 hours']),{startDay:'2026-10-01',endDay:'2026-11-15',timeZone:'Europe/Berlin'});
  const nominal=parsed.events.find(item=>item.uid==='day'),exact=parsed.events.find(item=>item.uid==='hours');
  assert.equal(nominal.end-nominal.start,25*3600000);
  assert.equal(exact.end-exact.start,24*3600000);
});

test('COUNT counts from DTSTART, BYDAY intervals and UNTIL are inclusive',()=>{
  const parsed=C.parseICS(wrap(['UID:weekdays','DTSTART:20261130T090000Z','DURATION:PT1H','RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=4','SUMMARY:Seminar']),options);
  assert.deepEqual(parsed.events.map(event=>new Date(event.start).toISOString().slice(0,10)),['2026-12-02','2026-12-14','2026-12-16']);
  const daily=C.parseICS(wrap(['UID:daily','DTSTART:20261201T090000Z','RRULE:FREQ=DAILY;INTERVAL=2;UNTIL=20261205T090000Z','SUMMARY:Review']),options);
  assert.equal(daily.events.length,3);
});

test('EXDATE, extra dates, moved occurrence and cancelled occurrence keep one identity',()=>{
  const parsed=C.parseICS(wrap(
    ['UID:course','DTSTART;TZID=Europe/Berlin:20261207T100000','DTEND;TZID=Europe/Berlin:20261207T110000','RRULE:FREQ=WEEKLY;COUNT=4','EXDATE;TZID=Europe/Berlin:20261214T100000','RDATE;TZID=Europe/Berlin:20261216T100000','SUMMARY:Course'],
    ['UID:course','RECURRENCE-ID;TZID=Europe/Berlin:20261221T100000','DTSTART;TZID=Europe/Berlin:20261222T110000','DTEND;TZID=Europe/Berlin:20261222T120000','SUMMARY:Moved course'],
    ['UID:course','RECURRENCE-ID;TZID=Europe/Berlin:20261228T100000','STATUS:CANCELLED']),options);
  assert.equal(parsed.warnings.length,0);
  assert.deepEqual(parsed.events.map(event=>C.dateAt(event.start,'Europe/Berlin')),['2026-12-07','2026-12-16','2026-12-22']);
  assert.equal(parsed.events[2].id,'course::'+Date.parse('2026-12-21T09:00:00Z'));
});

test('all-day DTEND is exclusive and no-end events do not guess an hour',()=>{
  const parsed=C.parseICS(wrap(['UID:trip','DTSTART;VALUE=DATE:20261207','DTEND;VALUE=DATE:20261210','SUMMARY:Conference'],['UID:point','DTSTART:20261207T100000Z','SUMMARY:Reminder']),options);
  const trip=parsed.events.find(item=>item.uid==='trip'),point=parsed.events.find(item=>item.uid==='point');
  assert.equal(C.itemsOnDay([trip],'2026-12-09').length,1);
  assert.equal(C.itemsOnDay([trip],'2026-12-10').length,0);
  assert.equal(C.busyMinutes([trip],'2026-12-08',{workStart:'09:00',workEnd:'17:00'}),480);
  assert.equal(point.end,point.start);
  assert.equal(C.busyMinutes([point],'2026-12-07'),0);
});

test('unknown timezones, invalid dates and unsupported recurrence are visible warnings, not guessed events',()=>{
  const parsed=C.parseICS(wrap(
    ['UID:invalid','DTSTART:20260230T100000Z','SUMMARY:Invalid'],
    ['UID:zone','DTSTART;TZID=MadeUp/Zone:20261207T100000','SUMMARY:Zone'],
    ['UID:monthly','DTSTART:20261207T100000Z','RRULE:FREQ=MONTHLY;BYDAY=1MO','SUMMARY:Monthly']),options);
  assert.equal(parsed.events.length,0);
  assert.equal(parsed.warnings.length,3);
  assert.ok(parsed.warnings.some(item=>item.message.includes('Daily and weekly')));
  assert.throws(()=>C.parseICS('BEGIN:VCALENDAR\nBEGIN:VEVENT',options),/complete|mismatched/);
  assert.throws(()=>C.parseICS(wrap([]),{...options,startDay:'2026-99-99'}),/valid|window/);
});

test('unsupported recurrence overrides skip the whole series without deleting saved data',()=>{
  const parsed=C.parseICS(wrap(
    ['UID:course','DTSTART:20261207T090000Z','RRULE:FREQ=WEEKLY;COUNT=3','SUMMARY:Course'],
    ['UID:course','RECURRENCE-ID;RANGE=THISANDFUTURE:20261214T090000Z','DTSTART:20261214T100000Z','SUMMARY:Moved']),options);
  assert.equal(parsed.events.length,0);
  assert.equal(parsed.warnings.length,1);
  assert.deepEqual(parsed.removedInstances,[]);
  assert.deepEqual(parsed.replacedUIDs,[]);
  const existing={events:[{id:'course::old',uid:'course',title:'Saved course',start:Date.parse('2026-12-07T09:00:00Z'),end:Date.parse('2026-12-07T10:00:00Z')},{id:'other',uid:'other',title:'Other course',start:Date.parse('2026-12-08T09:00:00Z'),end:Date.parse('2026-12-08T10:00:00Z')}]};
  const result=C.mergeImport(existing,parsed);
  assert.deepEqual(result.events.map(item=>item.id),existing.events.map(item=>item.id));
});

test('cancelled series and METHOD:CANCEL remove matching snapshot events only',()=>{
  const original=C.parseICS(wrap(['UID:course','DTSTART:20261207T090000Z','DURATION:PT1H','RRULE:FREQ=WEEKLY;COUNT=3','SUMMARY:Course'],['UID:other','DTSTART:20261208T090000Z','SUMMARY:Other']),options);
  const initial=C.mergeImport(null,original);
  const cancelled=C.parseICS(wrap(['UID:course','SUMMARY:Cancelled course']).replace('VERSION:2.0','VERSION:2.0\r\nMETHOD:CANCEL'),options);
  assert.equal(cancelled.warnings.length,0);
  const result=C.mergeImport(initial,cancelled);
  assert.deepEqual(result.events.map(item=>item.uid),['other']);
  assert.equal(initial.events.length,4);
});

test('reimport is idempotent and updates exclusions while preserving other calendars',()=>{
  const original=C.parseICS(wrap(['UID:course','DTSTART:20261207T090000Z','DURATION:PT1H','RRULE:FREQ=WEEKLY;COUNT=3','SUMMARY:Course']),options);
  const other=C.parseICS(wrap(['UID:other','DTSTART:20261208T090000Z','SUMMARY:Unrelated']),options);
  const initial=C.mergeImport(C.mergeImport(null,original),other);
  const twice=C.mergeImport(initial,original);
  assert.equal(twice.events.length,4);
  const update=C.parseICS(wrap(['UID:course','DTSTART:20261207T090000Z','DURATION:PT1H','RRULE:FREQ=WEEKLY;COUNT=3','EXDATE:20261214T090000Z','SUMMARY:New name']),options);
  const final=C.mergeImport(twice,update);
  assert.equal(final.events.length,3);
  assert.equal(final.events.filter(item=>item.uid==='course').length,2);
  assert.ok(final.events.some(item=>item.uid==='other'));
  assert.equal(initial.events.length,4);
});

test('busy minutes union overlap, clip to workday, and ignore transparent events',()=>{
  const timestamp=time=>Date.parse('2026-12-07T'+time+':00Z');
  const events=[{start:timestamp('08:00'),end:timestamp('10:00')},{start:timestamp('09:30'),end:timestamp('11:00')},{start:timestamp('16:00'),end:timestamp('18:00')},{start:timestamp('12:00'),end:timestamp('15:00'),busy:false}];
  assert.equal(C.busyMinutes(events,'2026-12-07',{timeZone:'UTC',workStart:'09:00',workEnd:'17:00'}),180);
  assert.equal(C.busyMinutes(events,'2026-12-08',{timeZone:'UTC'}),0);
});

test('floating times use the import zone, invalid date settings are sanitized',()=>{
  const parsed=C.parseICS(wrap(['UID:local','DTSTART:20261207T090000','DTEND:20261207T100000','SUMMARY:Local']),{...options,timeZone:'America/New_York'});
  assert.equal(parsed.events[0].start,Date.parse('2026-12-07T14:00:00Z'));
  const clean=C.validate({events:[{id:'bad',uid:'bad',title:'Bad',allDay:true,startDate:'2026-15-01',endDate:'2026-16-01'}],workStart:'20:00',workEnd:'12:00'});
  assert.equal(clean.events.length,0);
  assert.equal(clean.workStart,'09:00');
  assert.equal(clean.workEnd,'17:00');
});

test('iCalendar export uses CRLF, UTC, stable UIDs and UTF8-safe 75-octet folds',()=>{
  const data={tasks:[{id:'t1',title:'Read αβ, paper; '+ 'é'.repeat(80),planDate:'2026-12-07',startTime:'10:00',minutes:45,status:'Next',details:'Line 1\nLine 2'}],meetings:[{id:'m1',title:'Meeting',date:'2026-12-08'}],milestones:[{id:'m2',title:'Chapter',date:'2026-12-09',status:'Planned'}],pipeline:[]};
  const items=C.collectItems(data,{from:'2026-12-01',to:'2027-01-01',timeZone:'Europe/Berlin',includeImported:false});
  assert.equal(items.length,3);
  const result=C.toICS(items,{now:Date.parse('2026-12-01T00:00:00Z')});
  assert.match(result,/DTSTART:20261207T090000Z\r\nDTEND:20261207T094500Z/);
  assert.match(result,/DTEND;VALUE=DATE:20261209/);
  assert.equal(result.replaceAll('\r\n','').includes('\n'),false);
  for(const line of result.split('\r\n')) assert.ok(Buffer.byteLength(line,'utf8')<=75);
  const parsed=C.parseICS(result,options);
  assert.equal(parsed.warnings.length,0);
  assert.equal(parsed.events.length,3);
  assert.equal(parsed.events.find(item=>item.uid.includes('t1')).title,data.tasks[0].title);
  const finished=C.collectItems({...data,tasks:[{...data.tasks[0],status:'Done'}]},{timeZone:'Europe/Berlin',includeImported:false});
  assert.equal(finished[0].uid,items[0].uid);
});

test('event collection keeps task date distinct from due date and ignores archived work',()=>{
  const items=C.collectItems({tasks:[{id:'a',title:'Research',planDate:'2026-12-07',date:'2026-12-09',minutes:45,status:'Next'},{id:'b',title:'Old',date:'2026-12-08',archivedAt:'2026-12-01'}],calendar:{events:[{id:'e',uid:'e',title:'External',start:Date.parse('2026-12-08T09:00Z'),end:Date.parse('2026-12-08T10:00Z')}]}},{from:'2026-12-01',to:'2027-01-01'});
  assert.equal(items.length,3);
  assert.deepEqual(items.filter(item=>item.source==='quod').map(item=>item.kind),['Planned task','Task deadline']);
});

test('only meetings with a known time and duration reserve calendar time',()=>{
  const items=C.collectItems({meetings:[{id:'m1',title:'Teaching meeting',date:'2026-12-07',startTime:'10:00',minutes:90},{id:'m2',title:'Undated meeting',date:'2026-12-07'}]},{timeZone:'UTC'});
  assert.equal(items[0].busy,true);
  assert.equal(items[1].busy,false);
  assert.equal(C.busyMinutes(items,'2026-12-07',{timeZone:'UTC',workStart:'09:00',workEnd:'17:00'}),90);
});

test('a meeting task owns a single appointment with a stable calendar identity and a separate optional due date',()=>{
  const record={id:'m',role:'Meeting',status:'Next',title:'Review draft',planDate:'2026-12-07',startTime:'11:00',minutes:45,notes:'Do not export this text'};
  const entries=patch=>C.collectItems({tasks:[{...record,...patch}]},options);
  const items=entries({});
  assert.equal(items.length,1);
  assert.equal(items[0].kind,'Meeting');
  assert.equal(items[0].collection,'tasks');
  assert.equal(C.busyMinutes(items,record.planDate,options),45);
  assert.equal(entries({status:'Done'})[0].uid,items[0].uid);
  assert.equal(entries({startTime:'14:30'})[0].uid,items[0].uid);
  assert.notEqual(entries({date:'2026-12-09'})[1].uid,items[0].uid);
  assert.equal(entries({date:record.planDate}).length,1);
  assert.equal(entries({archivedAt:'2026-12-02'}).length,0);
  assert.equal(entries({planDate:''}).length,0);
  assert.doesNotMatch(C.toICS(items),/Do not export/);
});
