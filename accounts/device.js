// One atomic snapshot per account. Keep the synchronous editor view in memory,
// but persist only changed top-level fields, never a partial new workspace.
const name='quod.devices.v2';
let connection;
function database(){
  if(!connection)connection=new Promise((resolve,reject)=>{
    const req=indexedDB.open(name,1);
    req.onupgradeneeded=()=>{
      for(const store of ['heads','parts','checkpoints'])req.result.createObjectStore(store);
    };
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result;
      db.onversionchange=()=>{db.close();connection=null};
      resolve(db);
    };
  });
  return connection;
}
function request(req){
  return new Promise((resolve,reject)=>{
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}
function complete(tx){
  return new Promise((resolve,reject)=>{
    tx.oncomplete=resolve;
    tx.onabort=()=>reject(tx.error||Error('The workspace changed in another tab.'));
  });
}
const stores=['heads','parts','checkpoints'];
const range=key=>IDBKeyRange.bound([key],[key,[]]);
const assemble=parts=>'{'+[...parts].map(([key,v])=>JSON.stringify(key)+':'+v).join(',')+'}';
function partition(raw){
  // Preserve the byte representation for the sync digest, even for a
  // legacy, non-canonical or damaged copy that must be recovered manually.
  try{
    const parts=new Map(Object.entries(JSON.parse(raw)).map(([k,v])=>[k,JSON.stringify(v)]));
    if(assemble(parts)===raw)return {parts,rawMode:false};
  }catch{}
  return {parts:new Map([['',raw]]),rawMode:true};
}
async function load(db,key){
  const tx=db.transaction(stores,'readonly');
  const [head,entries,meta]=await Promise.all([
    request(tx.objectStore('heads').get(key)),
    request(tx.objectStore('parts').getAll(range(key))),
    request(tx.objectStore('checkpoints').get(key))
  ]);
  if(!head){
    if(entries.length||meta)throw Error('Incomplete workspace. Restore the device copy.');
    return {raw:null,parts:new Map(),meta:null,token:null};
  }
  const fields=new Map(entries);
  if(fields.size!==head.keys.length||head.keys.some(k=>!fields.has(k)))throw Error('Incomplete workspace.');
  const parts=new Map(head.keys.map(k=>[k,fields.get(k)]));
  const raw=head.rawMode?parts.get(''):assemble(parts);
  if(raw.length!==head.length)throw Error('Incomplete device copy.');
  return {raw,parts,meta:meta??null,token:head.token};
}
export async function readDevice(key){
  const row=await load(await database(),key);
  return row.raw??localStorage.getItem(key);
}
export async function openDevice(key){
  const db=await database();
  let {raw,parts,meta,token}=await load(db,key);
  const old=localStorage.getItem(key);
  let pending=0,tail=Promise.resolve(),failure=null;
  function enqueue(change){
    pending++;
    const work=async()=>{
      if(failure)throw failure;
      const tx=db.transaction(stores,'readwrite',{durability:'strict'});
      const done=complete(tx);
      const heads=tx.objectStore('heads'),chunks=tx.objectStore('parts'),checkpoints=tx.objectStore('checkpoints');
      const check=heads.get(key);
      const nextToken=crypto.randomUUID();
      let nextParts=parts;
      const write=()=>{
        if((check.result?.token??null)!==token){tx.abort();return}
        if(change.drop){heads.delete(key);chunks.delete(range(key));checkpoints.delete(key);return}
        if(change.raw!==undefined){
          const split=change.split||partition(change.raw);
          nextParts=split.parts;
          for(const k of parts.keys())if(!nextParts.has(k))chunks.delete([key,k]);
          for(const [k,v] of nextParts)if(parts.get(k)!==v)chunks.put([k,v],[key,k]);
          heads.put({token:nextToken,keys:[...nextParts.keys()],rawMode:split.rawMode,length:change.raw.length},key);
        }
        if(change.meta!==undefined)checkpoints.put(change.meta,key);
      };
      check.onsuccess=()=>{
        // Request creation itself can throw (for instance after an interrupted
        // transaction). Roll it back and surface only the completion error.
        try{write()}catch{try{tx.abort()}catch{}}
      };
      await done;
      if(change.raw!==undefined){token=nextToken;parts=nextParts}
    };
    // Start the first transaction before returning control to the browser.
    tail=(pending===1?work():tail.then(work)).catch(e=>{failure=e;device.onFailure?.(e)}).finally(()=>{pending--});
  }
  const device={
    // Snapshot mutable values once, before the next editor event.
    saveState(state){
      if(failure)throw failure;
      const fields=new Map();
      for(const [k,v] of Object.entries(state)){
        const encoded=JSON.stringify(v);
        if(encoded!==undefined)fields.set(k,encoded);
      }
      const next=assemble(fields);
      if(next!==raw){raw=next;enqueue({raw,split:{parts:fields,rawMode:false}})}
      return next;
    },
    get pending(){return pending>0},
    get failed(){return !!failure},
    getItem(k){return k===key?raw:k===key+'.sync'?meta:null},
    setItem(k,value){
      if(failure)throw failure;
      if(k===key){if(value!==raw){raw=value;enqueue({raw})}}
      else if(k===key+'.sync'){if(value!==meta){meta=value;enqueue({meta})}}
      else throw Error('Wrong device workspace');
    },
    async flush(){
      while(pending)await tail;
      if(failure)throw failure;
    },
    async replace(value,expected,checkpoint){
      await device.flush();
      if(raw!==expected)throw Error('Another edit is pending.');
      const before=raw;
      raw=value;
      enqueue({raw,meta:checkpoint});
      try{await device.flush()}catch(e){raw=before;throw e}
      if(checkpoint!==undefined)meta=checkpoint;
    },
    async remove(expected){
      await device.flush();
      if(raw!==expected)throw Error('Another edit is pending.');
      enqueue({drop:true});
      await device.flush();
      localStorage.removeItem(key);localStorage.removeItem(key+'.sync');
      raw=null;meta=null;
    }
  };
  if(raw===null&&old!==null){
    const legacyMeta=localStorage.getItem(key+'.sync')??undefined;
    await device.replace(old,null,legacyMeta);
    const copy=await load(db,key);
    if(copy.raw!==old||copy.meta!==(legacyMeta??null))throw Error('Migration verification failed.');
  }
  if(old!==null){
    if(old!==raw||localStorage.getItem(key)!==old)throw Error('Two different device copies exist. Both have been kept.');
    localStorage.removeItem(key);localStorage.removeItem(key+'.sync');
  }
  return device;
}
