import {changesSince,applyFields} from './changes.js';
export const cloudLimit=8_000_000;
export function workspaceAPI(client,userId,canSave){
  const own=cols=>client.from('quod_workspaces').select(cols).eq('owner_id',userId).maybeSingle();
  const unwrap=({data,error})=>{if(error)throw error;return data};
  const missing=e=>e?.code==='PGRST202'||e?.code==='42883';
  return {
    async head(){return unwrap(await own('revision'))?.revision??0},
    async read(since=0,local=null){
      if(since&&local){
        const {data,error}=await client.rpc('quod_workspace_changes',{since_revision:since});
        if(error&&!missing(error))throw error;
        if(data)return applyFields(local,data);
      }
      return unwrap(await own('revision,document'));
    },
    async write(revision,document,previous){
      if(!canSave())throw Error('Device copy needs recovery.');
      if(new TextEncoder().encode(document).length>cloudLimit)throw Object.assign(Error('Cloud limit'),{code:'QUOD_SIZE'});
      const common={account_id:userId,expected_revision:revision};
      if(revision&&previous){
        const changes=changesSince(previous,document);
        if(changes&&JSON.stringify(changes).length<document.length){
          const result=await client.rpc('quod_patch_workspace',{...common,changes});
          if(!result.error)return result.data;
          // A full compact document can fit when PostgreSQL's JSON text with spaces does not.
          if(!missing(result.error)&&result.error.code!=='22023')throw result.error;
        }
      }
      return unwrap(await client.rpc('quod_save_workspace',{...common,contents:document}));
    },
    async history(){
      return unwrap(await client.from('quod_workspace_versions').select('revision,saved_at')
        .eq('owner_id',userId).order('revision',{ascending:false}).limit(40));
    },
    async version(revision){
      return unwrap(await client.from('quod_workspace_versions').select('document')
        .eq('owner_id',userId).eq('revision',revision).single()).document;
    }
  };
}
