'use strict';
const academic=(()=>{
let tab='Overview',mode='Table',filter={},draft,filtersOpen=false,fundingRemoved=false;
const allGrants=()=>state.pipeline.filter(isGrant);
const grants=()=>allGrants().filter(g=>!g.removedFunding);
const links=g=>arr(g.allocations);
const linked=x=>grants().filter(g=>links(g).some(l=>l.event===x.id));
const owner=x=>state.events.includes(x)?'events':'pipeline';
const key=x=>frag(owner(x),x.id);
const money=n=>new Intl.NumberFormat('en-IE',{style:'currency',currency:'EUR'}).format(n);
const tags=x=>String(x.topics||'').split(',').map(t=>t.trim()).filter(Boolean);
const pretty=d=>d?displayDate(d,{day:'numeric',month:'short',year:'numeric'}):'—';
const url=u=>/^https?:\/\//i.test(u||'')?'<a class="meta" target="_blank" rel="noopener noreferrer" href="'+e(u)+'">Official page ↗</a>':'';
const open=x=>button(x.title,'acEdit',key(x),'task-title');
const note=t=>'<div class="ac-note">'+e(t)+'</div>';
const done=g=>['Rejected','Closed'].includes(g.status);
const costs=['Transport','Accommodation','Fees','Other'];
const present=v=>v!==undefined&&v!==null&&v!=='';
const priced=x=>costs.some(c=>present(x['actual'+c])||present(x['estimate'+c]));
const visibleMoney=v=>present(v)?money(Number(v)):'—';
const inactive=x=>['Cancelled','Declined'].includes(x.status);
function totals(x){
 let estimate=0,actual=0,cost=0,confirmed=0,pending=0,paid=0,advance=0;
 for(const c of costs){
  const a=x['actual'+c],b=Number(x['estimate'+c]||0);
  estimate+=b;actual+=Number(a||0);cost+=a==null||a===''?b:Number(a);
 }
 for(const g of linked(x)){
  const l=links(g).find(l=>l.event===x.id);
  if(g.status==='Awarded'){confirmed+=Number(l.amount||0);paid+=Number(l.paid||0)}
  else if(['Submitted','Awaiting decision','Waiting','Under review'].includes(g.status))pending+=Number(l.amount||0);
 }
 advance=Math.max(0,cost-paid);
 return {estimate,actual,cost,confirmed,pending,paid,advance,gap:Math.max(0,cost-confirmed)};
}
function coverage(x){
 const t=totals(x);
 const active=linked(x).filter(g=>!done(g));
 if(t.confirmed)return !priced(x)?'Awarded':t.cost>t.confirmed?'Partial':'Funded';
 if(active.some(g=>g.status==='Awarded'))return 'Check allocation';
 if(active.some(g=>['Submitted','Waiting','Awaiting decision','Under review'].includes(g.status)))return 'Pending';
 if(active.some(g=>g.status==='Preparing'))return 'Preparing';
 return active.length?'Opportunity':'Unfunded';
}
function dates(){
 const out=legacyDates().filter(d=>!done(d.item)&&!['Awaiting decision'].includes(d.item.status)&&!(d.item.academicForm&&d.item.status==='Submitted'));
 for(const item of [...state.events,...grants()]){
  if(done(item)||inactive(item))continue;
  if(item.review)out.push({date:item.review,title:'Review official page',key:'review',item});for(const d of arr(item.dates))if(!d.finished)out.push({...d,item,key:d.id});
  for(const s of arr(item.steps)){
   const t=find('tasks',s.task);
   if(t&&t.status!=='Done'&&t.date)out.push({item,key:s.id,date:t.date,title:s.title,task:t.id});
  }
 }
 return out.sort(dateOrder);
}
function calendar(){
 return [...dates().filter(d=>d.date),...state.events.filter(x=>x.start&&!inactive(x)).map(item=>({item,key:'start',date:item.start,title:item.kind,end:item.end}))];
}
function todayLine(){
 const due=dates().filter(d=>d.date&&d.date>=today()&&d.date<=shift(today(),Number(d.remind||1)));
 return due.length?'<div class="callout ac-due"><span>'+e(pretty(due[0].date)+' · '+due[0].title+' · '+due[0].item.title+(due.length>1?' +'+(due.length-1):''))+'</span>'+button('Review','acHome')+'</div>':'';
}
function table(headers,rows){
 return rows.length?'<table class="ac-list"><thead><tr>'+headers.map(h=>'<th>'+e(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((v,i)=>'<td data-label="'+e(headers[i])+'">'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>':empty('No matching entries.');
}
function dateRows(ds){
 return ds.map(d=>listRow(d.title,open(d.item)+url(d.source),badge(d.date?pretty(d.date):d.certainty||'Unannounced',d.date<today()?'wait':'neutral'),d.certainty&&d.date&&d.certainty!=='Confirmed'?badge(d.certainty,'wait'):'')).join('')||empty('No open dates.');
}
function control(k,label,values){
 return '<select aria-label="'+e(label)+'" data-ac="'+k+'">'+options([['',label],...[...new Set([...values,filter[k]].filter(Boolean))].sort()],filter[k])+'</select>';
}
function searchText(value){
 return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
}
function matchesSearch(records){
 const words=searchText(filter.search).trim().split(/\s+/);
 const haystack=searchText(records.flatMap(r=>[r.title,r.institution,r.location,r.country,r.topics]).join(' '));
 return words.every(w=>haystack.includes(w));
}
function toolbar(choices,removed){
 const label=tab==='Funding'?'Search funding or event':'Search events';
 const count=Object.keys(filter).filter(k=>k!=='search'&&filter[k]).length;
 const search='<input id="acSearch" autocomplete="off" type="search" aria-label="'+label+'" placeholder="'+label+'" value="'+e(filter.search||'')+'">';
 const toggle=removed?'':'<button type="button" class="btn secondary" data-action="acFilters" aria-expanded="'+filtersOpen+'" aria-controls="acOptions">Filters'+(count?' · '+count:'')+'</button>';
 const clear=count||filter.search?button('Clear','acClear','','ghost'):'';
 return '<div class="ac-tools">'+search+toggle+clear+'</div>'+(removed?'':'<div id="acOptions" class="ac-controls"'+(filtersOpen?'':' hidden')+'>'+choices+'</div>');
}
function fundingView(start,list,related,next,removed){
 const toggle=removed?'Applications':'Removed';
 const nav=button(toggle,'acFundingMode',toggle,'secondary',removed?'':'archive');
 const names=g=>related(g).map(x=>x.title+(x.status==='Declined'?' (removed)':'')).join(', ');
 if(removed){
  const nested=state.events.some(x=>x.removedLinks?.pipeline?.length);
  const hint=nested?'<div class="ac-linked">'+note('For funding removed with a conference, restore the conference first. Offers you removed separately will stay removed.')+button('View removed events','acRemovedEvents','','ghost')+'</div>':'';
  const rows=list.sort(recentOrder).map(g=>{
   const n=arr(g.removedFunding.tasks).length;
   return listRow(g.title,note([g.removedFunding.status,names(g),n?n+' linked task'+(n===1?'':'s'):''].filter(Boolean).join(' · ')),button('Restore','acRestoreGrant',g.id));
  }).join('');
  return start+panel('Removed · '+list.length,(rows||empty(filter.search?'No matching funding.':'No individually removed funding.'))+hint,{action:nav,className:'ac-funding'});
 }
 const rows=list.map(g=>({g,date:next(g)?.date})).sort((a,b)=>dateOrder(a,b)||a.g.title.localeCompare(b.g.title));
 const body=rows.map(({g,date})=>{
  const amounts=[present(g.requested)?'Requested '+visibleMoney(g.requested):'',present(g.awarded)?'Awarded '+visibleMoney(g.awarded):''].filter(Boolean);
  return '<div class="ac-offer"><div>'+open(g)+(names(g)?note(names(g)):'')+url(g.url)+status(g)+
    (prepEntries(g).length?button('Prep steps','grant-checklist',g.id,'ghost'):'')+'</div>'+
    '<div class="ac-progress">'+badge(g.status)+(date?note('Next · '+pretty(date)):'')+amounts.map(note).join('')+'</div>'+
    button('Remove','acDismissGrant',g.id,'ghost ac-dismiss')+'</div>';
 }).join('');
 const message=Object.values(filter).some(Boolean)?'No matching funding. Clear the filters or try another search.':'No applications here. Check Removed or add funding.';
 return start+panel('Applications · '+list.length,body||empty(message),{action:nav,className:'ac-funding'});
}
function view(){
 const removed=tab==='Events'&&mode==='Removed';
 const fund=tab==='Funding',pub=tab==='Publications';
 const gs=fund&&fundingRemoved?allGrants().filter(g=>g.removedFunding):grants();
 const events=fund?state.events:state.events.filter(x=>removed?x.status==='Declined':x.status!=='Declined');
 const all=[...events,...gs,...state.pipeline.filter(x=>!isGrant(x))];
 const ds=dates(),related=x=>isGrant(x)?events.filter(y=>links(x).some(l=>l.event===y.id)):[];
 const years=x=>[x.start,x.end,x.date,x.review,...arr(x.dates).map(d=>d.date),...ds.filter(d=>d.item===x).map(d=>d.date)].filter(Boolean).map(d=>d.slice(0,4));
 const match=(k,v)=>!filter[k]||v.includes(filter[k]);
 const fits=x=>(!filter.search||matchesSearch([x,...related(x)]))&&match('year',[x,...related(x)].flatMap(years))&&match('topic',[x,...related(x)].flatMap(tags))&&match('country',[x,...related(x)].map(y=>y.country))&&match('rank',[x,...related(x)].map(y=>y.priority))&&match('status',[x.status])&&match('coverage',[coverage(x)]);
 const list=(fund?gs:events).filter(fits);
 const active=ds.filter(d=>fits(d.item));
 const title=heading('Academic pipeline','',pub?button('Add publication','new','pipeline','primary','plus'):button(fund?'Add funding':'Add event','acEdit',frag(fund?'pipeline':'events',''),'primary','plus'));
 const nav=filters(['Overview','Events','Funding','Publications'],tab,'acTab');
 if(pub)return title+nav+publicationBoard();
 const choices=control('year','All years',all.flatMap(years))+control('topic','All topics',all.flatMap(tags))+control('country','All countries',events.map(x=>x.country))+control('rank','All priorities',events.map(x=>x.priority))+(tab==='Overview'?'':control('status','All stages',(fund?gs:events).map(x=>x.status)))+(tab==='Events'?control('coverage','All funding',events.map(coverage)):'');
 const controls=tab==='Overview'?'<div class="ac-controls">'+choices+(Object.values(filter).some(Boolean)?button('Clear','acClear','','ghost'):'')+'</div>':toolbar(choices,removed||fund&&fundingRemoved);
 const updates=tab!=='Overview'?[]:all.filter(x=>fits(x)&&(x.officialInfo||x.officialDateChecked)).sort((a,b)=>lastUpdate(b).localeCompare(lastUpdate(a)));
 function lastUpdate(x){return [x.officialChecked||'',x.officialDateChecked||''].sort().pop()}
 const changes=tab==='Overview'&&updates.length?section('Official updates · '+updates.length,updates.map(x=>listRow(x.title,note([pretty(lastUpdate(x)),x.officialInfo,x.officialDateChecked&&'Deadline '+pretty(x.date)].filter(Boolean).join(' · ')),button('View','acEdit',key(x)))).join('')):'';
 const start=title+nav+controls+changes;
 const byDate=(x,y)=>(x.start||'9999').localeCompare(y.start||'9999');
 const meetings=list.slice().sort(byDate);
 const next=x=>ds.find(d=>d.date&&d.date>=today()&&(d.item===x||(!fund&&related(d.item).includes(x))));
 const watch=[...events,...gs.filter(g=>g.watch)].filter(x=>fits(x)&&!done(x)&&!['Attended','Cancelled'].includes(x.status)&&(x.status==='Monitoring'||x.watch||!x.start));
 if(tab==='Overview'){
 const budgetEvents=list.filter(x=>!inactive(x)&&(!filter.year||!x.start||x.start.startsWith(filter.year)));
 const missing=budgetEvents.filter(x=>!priced(x)).length;
 const unpriced=missing===budgetEvents.length;
 const followups=meetings.filter(x=>!inactive(x)&&!x.reviewedTrip&&(x.status==='Attended'||(x.end&&x.end<today()&&['Registered','Accepted'].includes(x.status))));
 const after=followups.length?panel('After the event',followups.map(x=>listRow(x.title,note('Record contacts, references and next steps.'),button('Review','acEdit',key(x)))).join('')):'';
 const sum=budgetEvents.filter(x=>x.status!=='Cancelled').reduce((a,x)=>{for(const [k,v] of Object.entries(totals(x)))a[k]=(a[k]||0)+v;return a},{});
 const stats='<div class="stats">'+[['cost','Expected cost'],['confirmed','Confirmed'],['gap','Uncovered']].map(([k,t])=>'<div class="stat"><span>'+t+'</span><strong>'+(unpriced&&k!=='confirmed'?'—':money(sum[k]||0))+'</strong></div>').join('')+'</div>';
 const waiting=gs.filter(g=>fits(g)&&['Submitted','Waiting','Awaiting decision','Under review'].includes(g.status));
 return start+stats+'<div class="grid"><div class="stack">'+panel('Deadlines',dateRows(active.filter(d=>d.date)),{action:button('Export .ics','calendar-export')})+
 panel('Travel budget',note((missing?missing+' trips without a cost estimate. ':'')+'Actuals replace estimates by category. Only awards reduce the gap.')+table(['Event','Cost','Confirmed','Gap'],budgetEvents.filter(x=>x.status!=='Cancelled').map(x=>[open(x),...['cost','confirmed','gap'].map(k=>!priced(x)&&k!=='confirmed'?'—':money(totals(x)[k]))]))+note(['estimate','actual','pending','paid','advance'].map((k,i)=>['Estimated','Actual','Pending','Received','Cash to cover'][i]+' '+(unpriced&&!['paid','pending'].includes(k)?'—':money(sum[k]||0))).join(' · ')))+'</div><div class="stack">'+
 after+panel('Waiting for decisions',waiting.map(x=>listRow(x.title,note(x.waiting||x.status)+status(x),button('View','acEdit',key(x)))).join('')||empty('No pending decisions.'),{action:button('Add funding','acEdit',frag('pipeline',''))})+
 panel('Monitoring',watch.map(x=>listRow(x.title,url(x.url)+note(x.review?'Review '+pretty(x.review):x.status)+status(x),button('View','acEdit',key(x)))).join('')+(active.some(d=>!d.date)||!watch.length?dateRows(active.filter(d=>!d.date)):''))+
 panel('Upcoming events',meetings.filter(x=>x.start>=today()&&x.status!=='Cancelled').slice(0,5).map(x=>listRow(x.title,note(pretty(x.start)+' · '+(x.location||'')),button('View','acEdit',key(x)))).join('')||empty('Add an event to plan a trip.'))+'</div></div>';
 }
 if(fund)return fundingView(start,list,related,next,fundingRemoved);
 const modes=filters(['Table','Calendar','Deadlines','Priority','Removed'],mode,'acMode');
 if(removed)return start+modes+panel('Removed · '+list.length,meetings.map(x=>{
  const bundle=x.removedLinks||exclusive(x);
  const pending=!x.removedLinks&&(bundle.pipeline.some(g=>!g.removedFunding)||bundle.tasks.length);
  return listRow(x.title,note([pretty(x.start),x.location,linkedCount(bundle)+(pending?' still active':'')].filter(Boolean).join(' · ')),(pending?button('Remove linked items','acDismiss',x.id,'ghost'):'')+button('Restore','acRestore',x.id));
 }).join('')||empty('No removed events match this view.'));
 if(mode==='Deadlines')return start+modes+panel('Event and funding deadlines',dateRows(active.filter(d=>events.includes(d.item)||related(d.item).some(x=>list.includes(x))).concat(ds.filter(d=>isGrant(d.item)&&!active.includes(d)&&related(d.item).some(x=>list.includes(x)))).sort(dateOrder)));
 if(mode==='Calendar'){
 const groups=new Map();
 for(const x of meetings){const m=x.start?.slice(0,7)||'Unscheduled';if(!groups.has(m))groups.set(m,[]);groups.get(m).push(x)}
 return start+modes+'<div class="stack">'+([...groups].map(([m,xs])=>panel(m==='Unscheduled'?m:new Date(m+'-01T12:00').toLocaleString('en',{month:'long',year:'numeric'}),xs.map(x=>listRow(x.title,note([pretty(x.start),x.end&&pretty(x.end),x.location].filter(Boolean).join(' · ')),button('View','acEdit',key(x)))).join(''))).join('')||empty('No scheduled events.'))+'</div>';
 }
 if(mode==='Priority')meetings.sort((a,b)=>(a.priority||'Z').localeCompare(b.priority||'Z'));
 return start+modes+panel('Events · '+list.length,table(['Event','Dates','Priority','Participation','Funding','Next action'],meetings.map(x=>{
 const d=next(x);
 return [open(x)+note([x.location,x.country].filter(Boolean).join(', '))+url(x.url),pretty(x.start)+(x.end?note(pretty(x.end)):''),badge(x.priority||'—',x.priority==='A'?'':'neutral'),e(x.status)+'<div>'+button('Not interested','acDismiss',x.id,'ghost ac-dismiss')+'</div>',e(coverage(x)),d?e(d.title)+note(pretty(d.date)):e(x.nextAction||'—')];
 })));
}
const templates={
 'Conference':['60|Check eligibility and travel support','45|Request travel approval','30|Register','21|Book travel and accommodation','7|Prepare questions and reading','0|Save receipts'],
 'Travel grant':['45|Verify eligibility','35|Contact host','30|Request recommendation','21|Prepare research statement','14|Prepare travel budget','7|Review application','2|Submit application'],
 'Poster or talk':['30|Submit abstract','14|Prepare slides or poster','7|Rehearse presentation'],
 'Follow-up':['1|Record ideas and references','3|Send follow-up emails','5|Claim reimbursement']
};
const section=(label,html,expand=false)=>'<details class="ac-box"'+(expand?' open':'')+'><summary>'+e(label)+'</summary><div class="form-grid">'+html+'</div></details>';
const day=(l,n,v)=>field(l,n,v,{type:'date'});
const amount=(l,n,v)=>field(l,n,v,{type:'number',step:'0.01',min:0});
const website=(l,n,v)=>field(l,n,v,{type:'url',maxLength:2000,placeholder:'https://…'});
const line=(kind,data,html)=>'<div class="ac-item" data-row="'+kind+'" data-id="'+e(data.id||id())+'">'+html+button('Remove','acRemove','','ghost')+'</div>';
function dateLine(d={}){
 return line('date',d,field('Deadline or milestone','label',d.title,{required:true,placeholder:'Registration, abstract, decision…'})+pair(day('Date','when',d.date),select('Status','certainty',['Confirmed','Estimated','Unannounced','Rolling'],d.certainty||(!d.date?'Unannounced':'Confirmed')))+pair(field('Reminder · days before','remind',d.remind??1,{type:'number',min:0,max:365}),day('Last verified','verified',d.verified))+website('Source','source',d.source)+tick('finished','Completed',d.finished));
}
function stepLine(s={}){
 const t=find('tasks',s.task);
 return line('step',s,field('Action','action',s.title,{required:true})+pair(field('Days','offset',s.offset||0,{type:'number',min:0,max:3650}),select('Relative to','anchor',anchors(),s.anchor))+(t?note('Edit the linked task in All tasks to change its project.'):select('Project for new task','stepProject',refs('projects'),s.stepProject||''))+tick('checked','Done',t?t.status==='Done':s.checked)+tick('plan',t?'Linked to Horizon':'Add to Horizon',!!t));
}
function anchors(){
 return [['','Before main date'],...(draft.collection==='events'?[['@end','After event ends']]:[]),...Array.from(modal.querySelectorAll('[data-row=date]'),r=>[r.dataset.id,'Before '+($('[name=label]',r).value||'New date')])];
}
function allocation(l={}){
 const choices=state.events.filter(ev=>ev.id===l.event||ev.status!=='Declined').map(ev=>[ev.id,ev.title]);
 if(l.event&&!find('events',l.event))choices.push([l.event,'Previously linked event']);
 return line('allocation',l,select('Event','event',choices,l.event)+pair(amount('Allocated €','amount',l.amount),amount('Received €','paid',l.paid))+select('Reimbursement','reimbursement',['Not filed','Filed','Approved','Paid','Direct payment'],l.reimbursement));
}
function edit(collection,k='',preset={}){
 const g=collection==='pipeline',x=k?find(collection,k):preset;
 if(!x)return;
 if(g&&x.removedFunding)return confirm('Restore funding?',x.title+' is in Removed. Restore it to edit it.','acRestoreGrant',x.id,'Restore');
 if(!g&&k&&x.status==='Declined')return confirm('Restore event?',x.title+' is in Removed. Restore it and its linked items to edit it.','acRestore',x.id,'Restore');
 draft={collection,x,k};
 const core=field('Title','title',x.title,{required:true})+pair(select('Type','kind',g?['Grant','Fellowship']:['Conference','Research school','Workshop','Research visit','Seminar','Other'],x.kind),select(g?'Stage':'Participation','status',g?grantStages:['Monitoring','Interested','Applying','Applied','Accepted','Registered','Waitlisted','Declined','Attended','Cancelled'],x.status))+
 (g?day('Application deadline','date',x.date):pair(day('Starts','start',x.start),day('Ends','end',x.end))+pair(field('City or venue','location',x.location),field('Country','country',x.country))+pair(select('Priority','priority',[['A','A · Essential'],['B','B · Recommended'],['C','C · Optional'],['D','D · Watchlist']],x.priority||'B'),field('Next action','nextAction',x.nextAction)))+
 website('Official page','url',x.url)+url(x.url)+field('Topics · comma separated','topics',x.topics,{placeholder:'Arithmetic geometry, Hodge theory'});
 const details=g?section('Funding and linked events',pair(amount('Requested €','requested',x.requested),amount('Awarded €','awarded',x.awarded))+note('Allocate the requested amount while pending. Once awarded, allocate only confirmed amounts.')+'<div class="form-grid" id="acLinks">'+links(x).map(allocation).join('')+'</div>'+(state.events.some(r=>r.status!=='Declined')?button('Link event','acLink'):note('Save an event first to allocate funding.')),true)+
 section('Requirements and contacts',field('Funding body','institution',x.institution)+area('Eligibility and eligible expenses','eligibility',x.eligibility)+area('Documents, host and letters','requirements',x.requirements)+field('Waiting on','waiting',x.waiting)+area('Notes','details',x.details)+(x.prep?area('Existing preparation · days | action','prep',x.prep):'')):
 section('Research and participation',field('Institution','institution',x.institution)+area('Research relevance and objective','relevance',x.relevance)+field('Speakers and people to meet','people',x.people)+pair(select('Poster','poster',['None','Considering','Submitted','Accepted','Presented','Rejected'],x.poster),select('Talk','talk',['None','Considering','Submitted','Accepted','Presented','Rejected'],x.talk))+area('Application requirements','requirements',x.requirements)+area('Notes','details',x.details)+['projects','reading'].map(c=>section(c==='projects'?'Projects':'Reading',state[c].map(r=>tick(c+'-'+r.id,r.title,arr(x[c]).includes(r.id))).join('')||note('No entries yet.'))).join('')+
 select('Related conference submission','submission',[['','None'],...state.pipeline.filter(r=>r.kind==='Conference').map(r=>[r.id,r.title])],x.submission))+
 section('Travel and funding',costs.map(c=>pair(amount(c+' estimate €','estimate'+c,x['estimate'+c]),amount('Actual €','actual'+c,x['actual'+c]))).join('')+note('Saved budget · Confirmed '+money(totals(x).confirmed)+' · Uncovered '+(priced(x)?money(totals(x).gap):'—'))+linked(x).map(y=>note(y.title+' · '+y.status)).join(''))+
 section('After the event',note('Use the Follow-up checklist to schedule actions in Horizon.')+area('Ideas, references and contacts','ideas',x.ideas)+area('People to contact','contacts',x.contacts)+area('Questions and follow-up','followup',x.followup)+tick('reviewedTrip','Follow-up reviewed',x.reviewedTrip),x.status==='Attended'||!!(x.end&&x.end<today()));
 const deadlines=section('Dates · '+arr(x.dates).length,'<div class="form-grid" id="acDates">'+arr(x.dates).map(dateLine).join('')+'</div>'+button('Add date','acDate'),!!arr(x.dates).length);
 const reusable=[...state.events.filter(r=>r.status!=='Declined'),...grants()].filter(r=>r!==x&&arr(r.steps).length).map(r=>[key(r),'Copy · '+r.title]);
 const checklist=section('Checklist · '+arr(x.steps).length,note('Main date uses the event start or application deadline. Removing a linked step keeps the task in Horizon.')+pair(select('Template','template',[...Object.keys(templates),...reusable],g?'Travel grant':'Conference'),button('Apply template','acTemplate'))+'<div id="acSteps" class="form-grid"></div>'+button('Add step','acStep')+tick('planAll','Add all unfinished steps to Horizon'),!!arr(x.steps).length);
 const verified=(x.officialInfo||x.officialDateChecked)?'<div class="callout">'+
  (x.officialInfo?'<strong>Funding update · '+e(pretty(x.officialChecked))+'</strong>'+note(x.officialInfo)+url(x.officialSource||x.url):'')+
  (x.officialDateChecked?'<div>Deadline verified · '+e(pretty(x.officialDateChecked))+' '+url(x.officialDateSource)+'</div>':'')+'</div>':'';
 const monitoring=section('Manual page checks',day('Next review','review',x.review)+tick('watch','Also check in this browser when opening the pipeline',x.watch)+note('Browser checks require a public HTTPS page that allows access. This setting is independent of scheduled checks. Review suggestions before changing dates.')+button('Check page','acCheck')+area('Or paste the announcement','paste','')+button('Extract dates','acExtract')+'<div class="ac-note" id="acResult"></div>'+note(x.snapshot?'Last check '+x.checkedAt+'\n'+x.snapshot:''));
 dialog((k?'Edit ':'Add ')+(g?'funding':'event'),form('academic',verified+core+deadlines+checklist+details+monitoring,'Save'));
 $('#acSteps',modal).innerHTML=arr(x.steps).map(stepLine).join('');
}
function rows(kind){
 return Array.from(modal.querySelectorAll('[data-row='+kind+']'),r=>({id:r.dataset.id,...Object.fromEntries(Array.from(r.querySelectorAll('input,select'),i=>[i.name,i.type==='checkbox'?i.checked:i.value.trim()]))}));
}
function save(f){
 const {collection,x,k}=draft,g=collection==='pipeline',data=readForm(f);
 const item={...x,id:k||id(),updated:Date.now()};
 for(const el of f.querySelectorAll('input,textarea,select')){
  if(el.closest('[data-row]')||['paste','template','planAll'].includes(el.name)||/^(reading|projects)-/.test(el.name))continue;
  item[el.name]=el.type==='checkbox'?el.checked:data[el.name];
 }
 if(!g&&item.status==='Declined'&&x.status!=='Declined')item.previousParticipation=x.status||'Interested';
 if(!g&&item.status!=='Declined')delete item.previousParticipation;
 if(!item.title)throw Error('Enter a title.');
 if(item.end&&!item.start)throw Error('Choose a start date first.');
 if(item.start&&item.end&&item.end<item.start)throw Error('End date precedes start.');
 if(item.url&&!url(item.url))throw Error('Use an HTTP or HTTPS link.');
 if(draft.snapshot&&draft.url===item.url){item.snapshot=draft.snapshot;item.checkedAt=today()}
 else if(item.url!==x.url){delete item.snapshot;delete item.checkedAt}
 item.dates=rows('date').map(r=>{
  if(!r.label||(!r.when&&['Confirmed','Estimated'].includes(r.certainty)))throw Error('Check the deadline name and date.');
  return {...r,title:r.label,date:r.when,certainty:r.when&&r.certainty==='Unannounced'?'Confirmed':r.certainty};
 });
 if(g){
  item.academicForm=true;item.allocations=rows('allocation');
  const ls=links(item),limit=Number(item.status==='Awarded'?item.awarded:item.requested);
  if(new Set(ls.map(l=>l.event)).size!==ls.length)throw Error('Use one allocation per event.');
  if(ls.some(l=>+l.paid>+l.amount)||Math.round(ls.reduce((a,l)=>a+Number(l.amount),0)*100)>Math.round(limit*100))throw Error('Check received amounts and the total allocated against the grant.');
 }else for(const c of ['projects','reading'])item[c]=state[c].filter(r=>data[c+'-'+r.id]).map(r=>r.id);
 if(!g&&k&&item.status==='Declined')checkBusy(exclusive(x));
 item.steps=rows('step');
 if(item.steps.some(s=>!s.action))throw Error('Enter an action for each step.');
 for(const s of item.steps){
  const old=arr(x.steps).find(a=>a.id===s.id),t=find('tasks',old?.task);
  s.title=s.action;
  if(!s.plan&&!(data.planAll&&!s.checked))continue;
  const anchor=s.anchor==='@end'?item.end||item.start:s.anchor?item.dates.find(d=>d.id===s.anchor)?.date:item.start||item.date;
  const date=anchor?shift(anchor,(s.anchor==='@end'?1:-1)*Number(s.offset)):'';
  const task=t||{id:id(),role:'Service',status:'Next',minutes:20,planDate:'',lastTouched:today(),details:item.title,academicId:item.id};
  if(!t||task.title===old.title)task.title=s.title;
  if(!t&&s.stepProject)task.project=s.stepProject;
  if(task.status!=='Done'&&!s.checked&&(!t||(task.date||'')===old.autoDate)){
   task.date=date;s.autoDate=date;
   if(!t||(old.autoPlan!==undefined&&task.planDate===old.autoPlan)){task.planDate=date;s.autoPlan=date}
  }else if(t){s.autoDate=old.autoDate;s.autoPlan=old.autoPlan}
  if(!t)state.tasks.push(task);
  if(s.checked!==(task.status==='Done'))setTaskStatus(task,s.checked?'Done':'Next',task.status,false);
  s.task=task.id;
 }
 if(k)Object.assign(x,item);else{
  state[collection].push(item);
  resetFilters();
  if(g)fundingRemoved=false;
  else if(mode==='Removed')mode='Table';
 }
 if(!g&&item.status==='Declined')stash(k?x:item);
 closeDialog();commit('Saved.');
}
function extract(html){
 const text=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]*>/g,' ').replace(/&nbsp;|\s+/g,' ');
 return [...new Set(text.match(/.{0,45}(?:\b\d{4}-\d\d-\d\d|\b\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}|\b\d{1,2}\s+[a-z]{3,10}\s+\d{4}|\b[a-z]{3,10}\s+\d{1,2},?\s+\d{4}).{0,30}/gi)||[])].slice(0,15).join('\n');
}
async function scan(u){
 const target=new URL(u);
 if(target.protocol!=='https:'||target.username||target.password||target.search||target.hash||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(target.hostname)||/\.(local|internal|localhost)$/i.test(target.hostname))throw Error();
 const r=await fetch(target,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(9000)});
 if(!r.ok||Number(r.headers.get('content-length'))>2000000)throw Error();
 const reader=r.body?.getReader();
 if(!reader)return extract((await r.text()).slice(0,2000000));
 let total=0,body='';
 const decoder=new TextDecoder();
 while(true){
  const part=await reader.read();
  if(part.done)break;
  total+=part.value.byteLength;
  if(total>2000000){await reader.cancel();throw Error('Page too large')}
  body+=decoder.decode(part.value,{stream:true});
 }
 return extract(body+decoder.decode());
}
const scans=new Map(),checked=new Map(),queue=[],pending=new Set();
let running=0;
function refresh(){
 const now=Date.now();
 for(const [url,stamp] of checked)if(now-stamp>=3600000){checked.delete(url);scans.delete(url)}
}
const watched=x=>!inactive(x)&&!done(x)&&x.watch&&x.url&&x.officialChecked!==today();
function monitor(){
 for(const x of [...state.events,...grants()]){
  if(!watched(x)||scans.has(x.url)||pending.has(x.url))continue;
  pending.add(x.url);queue.push(x.url);
 }
 pump();
}
function pump(){
 while(queue.length&&running<3&&active==='pipeline'){
  const url=queue.shift();
  if(![...state.events,...grants()].some(x=>x.url===url&&watched(x))){pending.delete(url);continue}
  running++;
  scan(url).then(s=>s||'No dates found',()=> 'Check manually').then(value=>{
    if(!scans.has(url)){scans.set(url,value);checked.set(url,Date.now())}
    pending.delete(url);running--;
    if(active==='pipeline'){
      for(const node of document.querySelectorAll('[data-ac-status]')){
        if(node.dataset.acStatus===url)node.textContent=scanLabel(url,node.dataset.snapshot);
      }
    }
    pump();
  });
 }
}
function scanLabel(url,snapshot){
 const r=scans.get(url);
 if(!r)return pending.has(url)?'Checking…':'';
 return ['Check manually','No dates found'].includes(r)?r:r===snapshot?'Dates unchanged':snapshot?'Changes to review':'Review detected dates';
}
function status(x){
 if(!x.watch||!x.url||(!scans.has(x.url)&&!pending.has(x.url)))return '';
 return '<div class="ac-note" data-ac-status="'+e(x.url)+'" data-snapshot="'+e(x.snapshot||'')+'">'+e(scanLabel(x.url,x.snapshot))+'</div>';
}
function result(s){
 const out=$('#acResult',modal);
 out.textContent=s||'No dates detected. Review the official page manually.';
 if(s){draft.snapshot=s;draft.url=$('[name=url]',modal).value.trim()}
}
// Keep the full records with their owner, including earlier independent removals.
function exclusive(x,funding=false){
 const pipeline=funding?[]:allGrants().filter(g=>links(g).length&&links(g).every(l=>l.event===x.id));
 const owners=new Set([x,...pipeline]);
 const ids=new Set(),otherIds=new Set(),steps=new Set(),otherSteps=new Set();
 // Other events may already be removed. Their checklist links still count.
 const nested=state.events.flatMap(ev=>arr(ev.removedLinks?.pipeline));
 for(const r of [...state.events,...state.pipeline,...nested]){
  const own=owners.has(r);
  (own?ids:otherIds).add(r.id);
  for(const s of arr(r.steps))if(s.task)(own?steps:otherSteps).add(s.task);
 }
 const parents=new Set(state.tasks.map(t=>t.parent).filter(Boolean));
 const tasks=state.tasks.filter(t=>{
  if(!steps.has(t.id)&&!ids.has(t.academicId))return false;
  if(otherSteps.has(t.id)||t.academicId&&(!ids.has(t.academicId)||otherIds.has(t.academicId)))return false;
  return !(t.project||t.milestone||t.paper||t.section||t.parent||parents.has(t.id));
 });
 return {pipeline,tasks};
}
function linkedCount(bundle){
 const n=bundle.pipeline.filter(g=>!g.removedFunding).length;
 return n+' funding '+(n===1?'opportunity':'opportunities')+' and '+bundle.tasks.length+' '+(bundle.tasks.length===1?'task':'tasks');
}
function checkBusy(bundle){
 const busy=bundle.tasks.some(t=>(state.focus.status!=='idle'&&state.focus.taskId===t.id)||state.support.park?.task===t.id||state.support.incubation?.task===t.id);
 if(busy)throw Error('Finish the linked focus or break session before removing this item.');
}
function stash(x,funding=false){
 const field=funding?'removedFunding':'removedLinks';
 if(x[field])return;
 const bundle=exclusive(x,funding);
 checkBusy(bundle);
 if(bundle.tasks.some(t=>t.id===state.focus.taskId))state.focus.taskId='';
 for(const key of funding?['tasks']:['pipeline','tasks']){
  const taken=new Set(bundle[key]);
  bundle[key+'Positions']=bundle[key].map(r=>state[key].indexOf(r));
  state[key]=state[key].filter(r=>!taken.has(r));
 }
 x[field]=bundle;
}
function unstash(x,funding=false){
 const field=funding?'removedFunding':'removedLinks';
 const bundle=x[field];
 if(!bundle)return;
 const next={};
 for(const key of funding?['tasks']:['pipeline','tasks']){
  next[key]=state[key].slice();
  for(const [i,r] of bundle[key].entries()){
   if(!r.id||typeof r.title!=='string'||next[key].some(y=>y.id===r.id))throw Error('Cannot restore linked records safely. Check for duplicate or invalid entries.');
   next[key].splice(bundle[key+'Positions'][i],0,r);
  }
 }
 Object.assign(state,next);
 delete x[field];
}
function requestRemoval(x){
 const bundle=exclusive(x);
 checkBusy(bundle);
 const count=linkedCount(bundle);
 confirm('Remove from events?',x.title+' will move to Removed with '+count+'. Shared items stay active. Your registration is unchanged.'+(bundle.pipeline.some(g=>g.removedFunding)?' Funding removed separately stays removed.':''),'acDismissConfirm',x.id,'Remove');
}
function finishRemoval(x,funding){
 commit(funding?'Funding removed.':'Event removed.',false,{action:funding?'acRestoreGrant':'acRestore',value:x.id});
}
const actions={
 acDismissGrant:v=>{
  const g=find('pipeline',v);
  if(!g||!isGrant(g)||g.removedFunding)return;
  const bundle=exclusive(g,true);
  checkBusy(bundle);
  const n=bundle.tasks.length,events=links(g).length;
  const scope=events>1?'This hides it for all '+events+' linked events. ':'';
  const award=g.status==='Awarded'?'The award will stop counting towards your budget. ':'';
  confirm('Remove funding?',g.title+' will move to Funding → Removed'+(n?' with '+n+' linked task'+(n===1?'':'s'):'')+'. '+scope+award+'Your events stay in place. No application is withdrawn.','acDismissGrantConfirm',v,'Remove');
 },
 acDismissGrantConfirm:v=>{
  const g=find('pipeline',v);
  closeDialog();
  if(!g||!isGrant(g)||g.removedFunding)return;
  stash(g,true);
  g.removedFunding.status=g.status;
  g.status='Closed';
  g.updated=Date.now();
  finishRemoval(g,true);
 },
 acRestoreGrant:v=>{
  const g=find('pipeline',v);
  if(!g||!isGrant(g)||!g.removedFunding)return;
  if(modal.open)closeDialog();
  const prior=g.removedFunding.status;
  unstash(g,true);
  g.status=prior||'Identified';
  g.updated=Date.now();
  commit('Funding restored.');
 },

 acEdit:v=>edit(...split(v)),
 acTab:v=>{tab=v;fundingRemoved=false;if(mode==='Removed')mode='Table';resetFilters();render()},
 acFilters:()=>{filtersOpen=!filtersOpen;render()},
 acFundingMode:v=>{fundingRemoved=v==='Removed';resetFilters();render()},
 acRemovedEvents:()=>{tab='Events';mode='Removed';resetFilters();render()},
 acDismiss:v=>{
  const x=find('events',v);
  if(x&&!x.removedLinks)requestRemoval(x);
 },
 acDismissConfirm:v=>{
  const x=find('events',v);
  closeDialog();
  if(!x||x.removedLinks)return;
  stash(x);
  if(x.status!=='Declined')x.previousParticipation=x.status||'Interested';
  x.status='Declined';x.updated=Date.now();
  finishRemoval(x,false);
 },
 acRestore:v=>{
  const x=find('events',v);
  if(!x||x.status!=='Declined')return;
  if(modal.open)closeDialog();
  unstash(x);
  x.status=x.previousParticipation||'Interested';
  delete x.previousParticipation;
  x.updated=Date.now();
  commit('Restored to Events.');
 },
 acHome:()=>{tab='Overview';resetFilters();go('pipeline')},
 acClear:()=>{filter={};render()},
 acMode:v=>{if(mode==='Removed'||v==='Removed')resetFilters();mode=v;render()},
 acOld:v=>{const x=find('pipeline',v);edit('events','',{title:x.title,submission:v,details:x.details})},
 acDate:()=>$('#acDates',modal).insertAdjacentHTML('beforeend',dateLine()),
 acStep:()=>$('#acSteps',modal).insertAdjacentHTML('beforeend',stepLine()),
 acLink:()=>$('#acLinks',modal).insertAdjacentHTML('beforeend',allocation()),
 acRemove:(_,b)=>{b.closest('[data-row]').remove();refreshAnchors()},
 acTemplate:()=>{
  const existing=new Set(rows('step').map(s=>s.action));
  const choice=$('[name=template]',modal).value;
  const steps=templates[choice]?.map(v=>{const [offset,title]=v.split('|');return {offset,title}})||arr(find(...split(choice))?.steps);
  for(const {offset,title,anchor} of steps){
   if(!existing.has(title)){$('#acSteps',modal).insertAdjacentHTML('beforeend',stepLine({offset,title,anchor:(choice==='Follow-up'||anchor==='@end')&&draft.collection==='events'?'@end':''}));existing.add(title)}
  }
 },
 acExtract:()=>result(extract($('[name=paste]',modal).value)),
 acCheck:async()=>{
  const u=$('[name=url]',modal).value.trim(),d=draft,output=$('#acResult',modal);
  output.textContent='Checking…';
  try{const s=await scan(u);if(draft===d&&$('[name=url]',modal)?.value.trim()===u){scans.set(u,s);checked.set(u,Date.now());result(s)}}
  catch{output.textContent='Could not read this page. Paste its announcement below.'}
 }
};
function resetFilters(){filter={};filtersOpen=false}
function refreshAnchors(){
 for(const s of modal.querySelectorAll('[name=anchor]'))s.innerHTML=options(anchors(),s.value);
}
document.addEventListener('input',ev=>{
 const el=ev.target;
 if(el.id!=='acSearch'||ev.isComposing)return;
 const pos=el.selectionStart;
 filter.search=el.value;
 render();
 const input=$('#acSearch');
 if(input&&document.activeElement===input)input.setSelectionRange(pos,pos);
});
document.addEventListener('change',ev=>{
 const el=ev.target;
 if(el.dataset.ac){filter[el.dataset.ac]=el.value;render()}
 if(el.name==='label'&&el.closest('[data-row=date]'))refreshAnchors();
});
function linkOld(x){
 const y=state.events.find(y=>y.submission===x.id);
 return y?button('Open event','acEdit',key(y),'ghost'):button('Plan attendance','acOld',x.id,'ghost');
}
return {actions,edit,linkOld,refresh,view:()=>{monitor();return view()},todayLine,calendar,save};
})();
