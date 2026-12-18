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
