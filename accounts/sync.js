async function digest(raw) {
  if(raw===null) return null;
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(bytes),value=>value.toString(16).padStart(2,'0')).join('');
}

export class WorkspaceSync {
  constructor(store,key,remote,status) {
    this.store=store;
    this.key=key;
    this.remote=remote;
    this.status=status;
    this.metaKey=key+'.sync';
    this.base=JSON.parse(store.getItem(this.metaKey)||'{"revision":0,"hash":null}');
    this.conflict=false;
    this.busy=null;
    this.closed=false;
  }
  get local(){return this.store.getItem(this.key);}
  async hasLocalEdits(){return this.local!==null && await digest(this.local)!==this.base.hash;}
  async acknowledge(row){
    const checkpoint={revision:row.revision,hash:await digest(row.document)};
    this.store.setItem(this.metaKey,JSON.stringify(checkpoint));
    await this.store.flush?.();
    this.base=checkpoint;
    this.baseDocument=row.document;
  }
  async adopt(row,expected=this.local){
    if(!row) throw Error('The cloud copy is unavailable. Your device copy has been kept.');
    const incoming=JSON.parse(row.document);
    if(incoming.version!==1||!Array.isArray(incoming.tasks))throw Error('The cloud copy needs review.');
    if(this.store.replace){
      const checkpoint={revision:row.revision,hash:await digest(row.document)};
      await this.store.replace(row.document,expected,JSON.stringify(checkpoint));
      this.base=checkpoint;
      this.baseDocument=row.document;
    }else{
      this.store.setItem(this.key,row.document);
      await this.acknowledge(row);
    }
    this.conflict=false;
  }
  sync(opening=false){
    if(this.closed) return Promise.resolve(false);
    if(!this.busy) this.busy=this.run(opening).finally(()=>{this.busy=null;});
    return this.busy;
  }
  async run(opening,retries=0){
    this.status('Checking cloud…');
    try{
      if(retries>4)throw Error('Retry after edits settle.');
      await this.store.flush?.();
      const local=this.local;
      const hash=local===this.baseDocument?this.base.hash:await digest(local);
      const clean=hash===this.base.hash;
      if(clean&&local!==null)this.baseDocument=local;
      const head=this.remote.head?await this.remote.head():null;
      const same=head!==null&&head===this.base.revision;
      const row=same&&local!==null?{revision:head}:
        await this.remote.read(clean&&local?this.base.revision:0,local);
      if(this.closed)return false;
      if(local!==this.local)return this.run(opening,retries+1);
      if(row?.document===local){
        await this.acknowledge(row);
      }else if((row?.revision||0)!==this.base.revision || (row && local===null)){
        if(row && opening && (local===null || hash===this.base.hash)){
          await this.adopt(row,local);
        }else if(row && hash===this.base.hash && this.applyCloud?.(row.document,local)){
          await this.acknowledge(row);
        }else{
          this.conflict=hash===this.base.hash?'updated':'conflict';
          this.status(this.conflict==='updated'?'A newer cloud version is ready. Open Account to load it.':'Another device changed this workspace. Open Account to review.');
          return false;
        }
      }else if(local!==null && hash!==this.base.hash){
        // The app validates a surviving device copy before it can be uploaded.
        if(opening){this.status('Checking your device copy…');return false;}
        await this.store.flush?.();
        if(local!==this.local)return this.run(false,retries+1);
        const revision=await this.remote.write(this.base.revision,local,this.baseDocument);
        if(this.closed) return false;
        if(revision===null) return this.run(false,retries+1);
        await this.acknowledge({revision,document:local});
      }
      if(this.closed) return false;
      if(this.local!==local && !opening && this.local!==this.baseDocument) return this.run(false,retries+1);
      this.conflict=false;
      this.status(this.local===null?'Ready for your first cloud save':'Saved to your account');
      return true;
    }catch(error){
      if(this.store.failed){this.status('Device save failed. Download a backup before closing.');if(opening)throw error;return false}
      if(error?.code==='QUOD_SIZE'){this.status('Saved on this device only. Export a backup and reduce the workspace below 8 MB to sync.');return false}
      this.status(navigator.onLine?'Cloud save unavailable. Your device copy is kept.':'Offline · work stays on this device until it syncs.');
      if(opening && this.local===null) throw error;
      return false;
    }
  }
}
