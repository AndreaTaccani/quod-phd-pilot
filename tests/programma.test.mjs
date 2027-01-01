import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import '../calendar.js';

const context=vm.createContext({
  dateIn:d=>new Date(d+'T12:00:00Z'),validDay:d=>/^\d{4}-\d{2}-\d{2}$/.test(d),
  shift:(d,n)=>new Date(+new Date(d)+86400000*n).toISOString().slice(0,10),
  dateOrder:(x,y)=>x.date.localeCompare(y.date),safeUrl:s=>/^https?:/.test(s),
  id:()=>crypto.randomUUID()
});
const P=vm.runInContext(readFileSync(new URL('../programma.js',import.meta.url),'utf8')+'\nProgramma;',context);
const day='2026-03-16', item={kind:'lemma',title:'Lemma gamma',priority:'Alta',status:'Da verificare'};
const certified={...item,status:'Dimostrato',source:'§ 3, n. 2',review:'Controllati i casi limite.',confirmed:true};
const project=rows=>({title:'Registro',outcome:'Sintesi',obstacle:'Controllo estremo',priority:'Alta',rows});
const load=rows=>P.parseTemplate(JSON.stringify({format:'quod-programme-1',projects:[project(rows)]}),day);
const log=(row,start=day)=>P.report([{title:'Registro',verification:{rows:[row],priority:'Alta',obstacle:'Verifica'}}],start,'2026-03-29');

test('An imported proof is not an attestation or this week’s work',()=>{
  const [p]=load([certified]);
  assert.equal(p.verification.rows[0].status,'Da verificare');
  const text=P.report([p],day,day);
  assert.match(text,/Nessuna nuova verifica/);
  assert.doesNotMatch(text,/Altre modifiche registrate|Verifiche documentate nella settimana/);
});
test('Conditions, sources and explicit checks are mandatory',()=>{
  for(const entry of [{...item,status:'Condizionale'},{...certified,source:' '},{...certified,confirmed:false},{...certified,review:''}])
    assert.throws(()=>P.record(entry,null,day));
  assert.throws(()=>load([{...item,url:'javascript:alert(1)'}]));
  assert.throws(()=>load([{...item,kind:'due',status:'Prevista'}]));
  assert.throws(()=>load(['A','A'].map(letter=>({...item,kind:'test',letter}))));
});
test('Reopened proofs disappear from certified progress, even in older reports',()=>{
  const row=P.record(certified,null,day);
  assert.match(log(row),/Verifiche documentate nella settimana/);
  assert.doesNotMatch(log(row,'2026-03-23'),/Verifiche documentate nella settimana/);
  for(const next of [day,'2026-03-24']){
    const reopened=P.record({...item,status:'Lacuna aperta'},row,next);
    assert.doesNotMatch(log(reopened),/Verifiche documentate nella settimana/);
    assert.match(log(reopened),/ritirate o superate/);
    assert.match(log(reopened,'2026-03-23'),/Lacune e blocchi/);
  }
});
test('Import is additive, links exact titles, and skips ambiguous or existing programmes',()=>{
  const [p]=load([item]);
  assert.equal(P.mergePlan([], [p])[0].mode,'aggiungi');
  assert.equal(P.mergePlan([{title:'registro'}],[p])[0].mode,'collega');
  assert.equal(P.mergePlan([p],[p])[0].mode,'presente');
  assert.equal(P.mergePlan([p,p],[p])[0].mode,'ambiguo');
  const v=JSON.parse(JSON.stringify(p.verification));
  P.validate(v);
  v.rows[0].status='Dimostrato';
  assert.throws(()=>P.validate(v));
});
test('Calendar links are project-scoped and do not export private meeting notes',()=>{
  const [p]=load([{...item,kind:'meeting',date:day,status:'In agenda',note:'Private note'}]);
  const second=structuredClone(p);second.id='second';
  const events=globalThis.QuodCalendar.collectItems({projects:[p,second]});
  assert.equal(events.length,2);
  assert.notEqual(events[0].id,events[1].id);
  assert.equal(events[0].collection,'programma');
  assert.doesNotMatch(JSON.stringify(events),/Private note/);
});

test('Per-proof practice and evidence are independent and survive backup and edits', async()=>{
  const [p]=load([{...item,note:'☐ Alpha\n☐ Beta\n☐ Gamma\n\nRichiamo'}]);
  const rows=p.verification.rows, key=p.id+'|'+rows[0].id+'|';
  Object.assign(context,{find:()=>p,split:key=>key.split('|'),today:()=>day,commit(){},closeDialog(){},document:{querySelectorAll:()=>[]}});
  const toggle=(index,checked)=>P.change({name:'prDone',dataset:{key:key+index},checked});
  const save=(index,data)=>P.submitForm('pr-step',{dataset:{key:key+index}},data);
  toggle(1,true);
  assert.deepEqual(Array.from(rows[0].steps,s=>s.done),[false,true,false]);
  assert.match(log(rows[0]),/Nessuna nuova verifica/);
  await assert.rejects(save(0,{status:'Dimostrato',source:'A',review:'Controllo'}));
  await assert.rejects(save(0,{status:'Condizionale'}));
  await save(0,{status:'Condizionale',condition:'Ipotesi H'});
  await save(2,{status:'Dimostrato',source:'Testo',review:'Passaggio finale',confirmed:'on'});
  const checked=JSON.parse(JSON.stringify(p.verification));
  P.validate(checked);
  assert.match(log(rows[0]),/Ipotesi H/);
  assert.match(log(rows[0]),/Gamma — Testo/);
  assert.equal(rows[0].steps[2].done,false);
  toggle(1,false);
  assert.equal(rows[0].steps[2].status,'Dimostrato');
  assert.equal(rows[0].steps[1].done,false);
  assert.equal(rows[0].history.at(-2).snapshot.steps[1].done,true);
  await P.submitForm('pr-entry',{dataset:{key:key+'lemma'}},{...item,note:'☐ Gamma\n☐ Nuova\n☐ Alpha'});
  assert.deepEqual(Array.from(rows[0].steps,s=>s.status),['Dimostrato','Da verificare','Condizionale']);
  await save(0,{status:'Lacuna aperta',memo:'Errore'});
  assert.match(log(rows[0]),/Verifiche ritirate/);
  assert.match(log(rows[0]),/Errore/);
  assert.match(log(rows[0]),/Nessuna nuova verifica/);
});

const section=(text,name)=>text.split('### '+name+'\n')[1]?.split('\n\n')[0]??'';
const group={...item,title:'Grouped lemma',note:'☐ Alpha'};
const evidence={status:'Dimostrato',source:'Group proof',review:'Group checked',confirmed:true};
const neutral=row=>({...row,status:'Da verificare',source:'',review:'',confirmed:false});
const week=(row,now='2026-03-22',start=day)=>P.report(
  [{title:'Registro',verification:{rows:[row],priority:'Alta',obstacle:'Verifica'}}],start,now);

test('A grouped parent verification is withdrawn without adding a neutral parent to pending proofs',()=>{
  let row=P.record(group,null,day,true);
  row=P.record({...row,...evidence},row,'2026-03-17');
  const verifiedReport=week(row);
  assert.match(section(verifiedReport,'Verifiche documentate nella settimana'),/Grouped lemma — Group proof/);
  row=P.record(neutral(row),row,'2026-03-19');

  const text=week(row);
  assert.match(section(text,'Verifiche ritirate o superate'),/Grouped lemma · Da verificare/);
  assert.doesNotMatch(text,/### Verifiche documentate nella settimana/);
  assert.equal(section(text,'Da verificare'),'− Lemma · Grouped lemma · Alpha');
  assert.doesNotMatch(section(text,'Altre modifiche registrate'),/^− Grouped lemma · Da verificare$/m);

  const following=week(row,'2026-03-29','2026-03-23');
  assert.equal(section(following,'Verifiche ritirate o superate'),'');
  assert.equal(section(following,'Da verificare'),'− Lemma · Grouped lemma · Alpha');
});

test('Grouped parent visibility and verification history use the report cutoff, not current status',()=>{
  let row=P.record(group,null,day,true);
  row=P.record({...row,...evidence},row,'2026-03-17');
  row=P.record(neutral(row),row,'2026-03-24');

  const initial=week(row,day);
  assert.equal(section(initial,'Da verificare'),'− Lemma · Grouped lemma · Alpha');
  assert.equal(section(initial,'Verifiche ritirate o superate'),'');
  const past=week(row,'2026-03-29'); // week ends on 22 March, before the withdrawal
  assert.match(section(past,'Verifiche ritirate o superate'),/Grouped lemma · controllo superato da una modifica successiva/);
  assert.doesNotMatch(past,/### Verifiche documentate nella settimana/);

  const following=week(row,'2026-03-29','2026-03-23');
  assert.match(section(following,'Verifiche ritirate o superate'),/Grouped lemma · Da verificare/);

  // The inverse transition: a currently verified parent was just a wrapper at an older cutoff.
  row=P.record({...row,...evidence},row,'2026-03-27');
  assert.equal(section(week(row,day),'Da verificare'),'− Lemma · Grouped lemma · Alpha');
});

test('Conditional and open parent statuses remain visible at historical cutoffs',()=>{
  let row=P.record(group,null,day,true);
  row=P.record({...row,status:'Condizionale',condition:'Group hypothesis'},row,'2026-03-17');
  row=P.record({...row,status:'Lacuna aperta',condition:''},row,'2026-03-18');
  row=P.record(neutral(row),row,'2026-03-19');
  assert.equal(section(week(row,'2026-03-17'),'Risultati condizionali'),'− Grouped lemma — Group hypothesis');
  assert.match(section(week(row,'2026-03-18'),'Lacune e blocchi'),/Grouped lemma/);
  assert.equal(section(week(row,'2026-03-19'),'Da verificare'),'− Lemma · Grouped lemma · Alpha');
});

test('Removing a verified exercise preserves its withdrawal and does not invent a neutral parent proof',async()=>{
  const [p]=load([{...group,note:'☐ Alpha\n☐ Beta'}]);
  const rows=p.verification.rows,key=p.id+'|'+rows[0].id+'|';
  let clock=day;
  Object.assign(context,{find:()=>p,split:key=>key.split('|'),today:()=>clock,commit(){},closeDialog(){},document:{querySelectorAll:()=>[]}});
  const save=(index,data)=>P.submitForm('pr-step',{dataset:{key:key+index}},data);
  const edit=note=>P.submitForm('pr-entry',{dataset:{key:key+'lemma'}},{...item,title:group.title,note});
  clock='2026-03-17';
  await save(0,{status:'Dimostrato',source:'Alpha proof',review:'Alpha checked',confirmed:'on'});
  await save(1,{status:'Dimostrato',source:'Beta proof',review:'Beta checked',confirmed:'on'});
  clock='2026-03-19';
  await edit('☐ Beta');
  P.validate(JSON.parse(JSON.stringify(p.verification)));

  const text=week(rows[0]);
  assert.match(section(text,'Verifiche ritirate o superate'),/Grouped lemma · Alpha · archiviato/);
  assert.match(section(text,'Verifiche documentate nella settimana'),/Grouped lemma · Beta — Beta proof/);
  assert.doesNotMatch(section(text,'Verifiche documentate nella settimana'),/Alpha/);
  assert.equal(section(text,'Da verificare'),'');
  assert.match(section(week(rows[0],'2026-03-18'),'Verifiche ritirate o superate'),/Alpha · controllo superato da una modifica successiva/);

  clock='2026-03-20';
  await edit('Standalone statement');
  assert.match(section(week(rows[0]),'Verifiche ritirate o superate'),/Grouped lemma · Beta · archiviato/);
  assert.equal(section(week(rows[0],'2026-03-18'),'Da verificare'),'');
  // With no remaining checklist, the parent is a standalone lemma again.
  assert.equal(section(week(rows[0]),'Da verificare'),'− Lemma · Grouped lemma');
});

test('An untouched neutral group with individual practice changes is not reported as another proof',()=>{
  let row=P.record({...group,steps:[{text:'Alpha',status:'Da verificare',done:false}]},null,day,true);
  row=P.record({...row,steps:[{...row.steps[0],done:true}]},row,'2026-03-17');
  const text=week(row);
  assert.equal(section(text,'Da verificare'),'− Lemma · Grouped lemma · Alpha');
  assert.equal(section(text,'Altre modifiche registrate'),'− Grouped lemma · Alpha · Da verificare');
  assert.equal(section(text,'Verifiche documentate nella settimana'),'');
  assert.equal(section(text,'Verifiche ritirate o superate'),'');
});

test('Withdrawing the parent leaves independently documented child evidence intact',()=>{
  let row=P.record(group,null,day,true);
  row=P.record({...row,...evidence,steps:[{text:'Alpha',done:false,status:'Dimostrato',
    source:'Alpha proof',review:'Alpha checked',confirmed:true}]},row,'2026-03-17');
  row=P.record(neutral(row),row,'2026-03-19');
  const text=week(row);
  assert.match(section(text,'Verifiche ritirate o superate'),/Grouped lemma · Da verificare/);
  assert.equal(section(text,'Verifiche documentate nella settimana').split('\n').length,1);
  assert.match(section(text,'Verifiche documentate nella settimana'),/Grouped lemma · Alpha — Alpha proof/);
  assert.equal(section(text,'Da verificare'),'');
});

test('Manual roadmap order survives a JSON round trip and respects filters',()=>{
  const [p]=load([{kind:'test',title:'Gate',letter:'A',priority:'Alta',status:'Da verificare'},
    ...['C','B','A'].map((title,i)=>({kind:'road',title,priority:['Bassa','Media','Alta'][i],status:i===1?'In corso':'Da iniziare'}))]);
  let saved;
  Object.assign(context,{state:{projects:[p]},go:()=>{},$:()=>null,workspace:{querySelectorAll:()=>[]},
    render:()=>{},commit:()=>{P.validate(p.verification);saved=JSON.stringify(p)}});
  P.actions['pr-tab']('road');
  const id=name=>p.verification.rows.find(r=>r.title===name).id;
  const titles=()=>Array.from(p.verification.rows,r=>r.title);
  const a=id('A'), c=id('C');
  P.actions['pr-up'](a);
  assert.equal(saved,undefined);
  P.actions['pr-down'](a);
  assert.deepEqual(titles(),['Gate','B','A','C']);
  P.actions['pr-up'](a);
  P.change({name:'prStatus',value:'Da iniziare'});
  P.actions['pr-up'](c);
  assert.deepEqual(titles(),['Gate','C','B','A']);
  context.state.projects=[JSON.parse(saved)];
  P.change({name:'prStatus',value:''});
  P.actions['pr-down'](c);
  const rows=context.state.projects[0].verification.rows;
  assert.deepEqual(rows.map(x=>x.title),['Gate','B','C','A']);
  assert.ok(rows.every(x=>x.history.length===1));
});

test('Checklist ordering follows visible cards, preserves all evidence and reloads independently of roadmap',()=>{
  const [p]=load([
    {kind:'road',title:'Milestone',priority:'Alta',status:'Da iniziare'},
    {kind:'lemma',title:'C',priority:'Bassa',status:'Da verificare',note:'☐ Gamma'},
    {kind:'calc',title:'B',priority:'Media',status:'Da verificare',note:'☐ Beta'},
    {kind:'lemma',title:'A',priority:'Alta',status:'Da verificare',note:'☐ Alfa'},
    {kind:'lemma',title:'Archived',priority:'Alta',status:'Da verificare'}
  ]);
  const v=p.verification;
  const item=name=>v.rows.find(x=>x.title===name);
  const a=item('A'), c=item('C'), archived=item('Archived');
  v.rows[v.rows.indexOf(a)]=P.record({...a,steps:[{text:'Alfa',done:true,status:'Condizionale',condition:'H'}]},a,day);
  v.rows[v.rows.indexOf(c)]=P.record({...c,steps:[{text:'Gamma',done:false,status:'Condizionale',condition:'K'}]},c,day);
  v.rows[v.rows.indexOf(archived)]=P.record({...archived,archived:true},archived,day);
  const originals=new Map(v.rows.map(x=>[x.id,JSON.stringify(x)]));
  let saved;
  Object.assign(context,{state:{projects:[p]},go:()=>{},$:()=>null,workspace:{querySelectorAll:()=>[]},
    render:()=>{},commit:()=>{P.validate(context.state.projects[0].verification);saved=JSON.stringify(context.state.projects[0])}});
  P.actions['pr-tab']('check');
  P.actions['pr-up'](a.id);
  assert.equal(saved,undefined);
  P.actions['pr-down'](a.id);
  assert.deepEqual(Array.from(v.rows,x=>x.title),['Milestone','B','A','C','Archived']);
  P.actions['pr-up'](a.id);
  P.change({name:'prStatus',value:'Condizionale'});
  P.actions['pr-up'](c.id);
  assert.deepEqual(Array.from(v.rows,x=>x.title),['Milestone','C','B','A','Archived']);
  assert.equal(v.manualChecklistOrder,true);
  assert.equal(v.manualRoadOrder,undefined);
  for(const x of v.rows)assert.equal(JSON.stringify(x),originals.get(x.id));
  context.state.projects=[JSON.parse(saved)];
  P.change({name:'prStatus',value:''});
  P.actions['pr-down'](c.id);
  assert.deepEqual(context.state.projects[0].verification.rows.map(x=>x.title),['Milestone','B','C','A','Archived']);
  P.actions['pr-archive']();
  const before=saved;
  P.actions['pr-up'](archived.id);
  assert.equal(saved,before);
  P.actions['pr-archive']();
});
