import test from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceSync} from '../accounts/sync.js';
import {changesSince,applyFields} from '../accounts/changes.js';
import {workspaceAPI,cloudLimit} from '../accounts/remote.js';
import {attemptWindow} from '../accounts/auth.js';

function memoryStore(){
  const entries=new Map();
  return {getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,v)};
}

test('1,000 deterministic collection edits round trip including nested removed funding and order',()=>{
  let seed=28866;
  const pick=n=>((seed=(1664525*seed+1013904223)>>>0)%n);
  let raw=JSON.stringify({version:1,tasks:[],events:[],pipeline:[],reading:[],logs:[],projects:[],settings:{name:'Example'}});
  for(let i=0;i<1000;i++){
    const doc=JSON.parse(raw);
    const rows=doc[['tasks','events','pipeline','reading','logs','projects'][pick(6)]];
    switch(pick(6)){
      case 0: rows.reverse();break;
      case 1: if(rows.length)rows.splice(pick(rows.length),1);break;
      case 2: if(rows.length)rows[pick(rows.length)].title='Another result '+i;break;
      default: rows.push({id:'record|'+i,title:'Claim '+i,removedFunding:{tasks:[{id:'p'+i,details:'π'}]},notes:'data '.repeat(5)});
    }
    const next=JSON.stringify(doc),patch=changesSince(raw,next);
    const rebuilt={...JSON.parse(raw),...patch.fields};
    for(const [k,{changed,order}] of Object.entries(patch.records)){
      const map=new Map([...rebuilt[k],...changed].map(x=>[x.id,x]));
      rebuilt[k]=(order??rebuilt[k].map(x=>x.id)).map(id=>map.get(id));
    }
    assert.deepEqual(rebuilt,doc);
    raw=next;
  }
});

test('one visible hour of unchanged revision polling downloads no further documents',async()=>{
  const store=memoryStore();
  let reads=0,heads=0,revision=470;
  const row=()=>({revision,document:JSON.stringify({version:1,tasks:[],upcoming:revision})});
  const remote={head:async()=>{heads++;return revision},read:async()=>{reads++;return row()}};
  const sync=new WorkspaceSync(store,'account',remote,()=>{});
  await sync.sync(true);
  for(let i=0;i<120;i++)assert.equal(await sync.sync(),true);
  assert.deepEqual([reads,heads],[1,121]);
  revision++;
  sync.applyCloud=raw=>{store.setItem('account',raw);return true};
  assert.ok(await sync.sync());
  assert.equal(reads,2);assert.equal(JSON.parse(sync.local).upcoming,471);
});

test('a concurrent scheduled update never overwrites an unacknowledged device edit',async()=>{
  const store=memoryStore();
  let remoteRaw='{"version":1,"tasks":[]}',rev=7;
  const remote={head:async()=>rev,read:async()=>({revision:rev,document:remoteRaw}),write:async()=>{
    remoteRaw='{"version":1,"tasks":[],"events":[{"id":"monitor"}]}';rev++;return null;
  }};
  const sync=new WorkspaceSync(store,'account',remote,()=>{});
  await sync.sync(true);
  store.setItem('account','{"version":1,"tasks":[{"id":"mine"}]}');
  assert.equal(await sync.sync(),false);assert.equal(sync.conflict,'conflict');
  assert.match(sync.local,/mine/);assert.match(remoteRaw,/monitor/);
  assert.equal(sync.base.revision,7);
});

test('delta fields and removals, compact patch fallback and cloud size check',async()=>{
  const raw=JSON.stringify({version:1,tasks:[],legacy:true,logs:[{id:'a',title:'Unchanged',notes:'x'.repeat(5000)}]});
  const doc=JSON.parse(applyFields(raw,{revision:2,fields:{events:[]},removed:['legacy']}).document);
  assert.equal(doc.legacy,undefined);assert.equal(doc.logs[0].notes.length,5000);
  const calls=[];
  const api=workspaceAPI({rpc:async(name,body)=>{
    calls.push(name);
    if(name==='quod_patch_workspace'){assert.ok(JSON.stringify(body).length<200);return {error:{code:'PGRST202'}}}
    return {data:3};
  }},'a',()=>true);
  assert.equal(await api.write(2,JSON.stringify({...JSON.parse(raw),counter:1}),raw),3);
  assert.deepEqual(calls,['quod_patch_workspace','quod_save_workspace']);
  await assert.rejects(api.write(3,'a'.repeat(cloudLimit+1)),{code:'QUOD_SIZE'});
});

test('sign-in backoff expires without retaining account information',()=>{
  const store=memoryStore();
  let t=1000;
  const attempt=attemptWindow(store,()=>t);
  for(let i=0;i<8;i++)attempt();
  assert.throws(attempt,/wait a minute/);
  t+=60001;attempt();
  assert.deepEqual(JSON.parse(store.getItem('quod.auth.attempts')),[t]);
});
