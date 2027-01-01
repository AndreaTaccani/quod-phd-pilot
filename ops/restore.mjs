// Run only against decrypted JSON in an offline, restricted recovery directory.
// Never accepts credentials or connects to a server. Promote only after review.
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
export async function rehearse(snapshot,target){
  assert.equal(snapshot.format,'quod-recovery-1');
  for(const name of ['accounts','workspaces','versions','monitor_history','monitor_functions'])assert.ok(Array.isArray(snapshot[name]),name);
  assert.ok(snapshot.workspaces.length>0);
  const db=new PGlite(target);
  try{
    await db.exec(`create schema auth;create role anon;create role authenticated;create role service_role;
      create table auth.users(id uuid primary key,email text);grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table auth.mfa_factors(user_id uuid,status text,factor_type text);
      create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;`);
    for(const name of ['202611230001_workspace','202612260001_workspace_history'])
      await db.exec(fs.readFileSync(new URL('../supabase/migrations/'+name+'.sql',import.meta.url),'utf8'));
    await db.exec(fs.readFileSync(new URL('access.sql',import.meta.url),'utf8'));
    await db.transaction(async tx=>{
      for(const row of snapshot.accounts)await tx.query('insert into auth.users values($1,$2)',[row.id,row.email]);
      for(const [table,rows] of [['quod_workspaces',snapshot.workspaces],['quod_workspace_versions',snapshot.versions]]){
        for(const row of rows){
          const doc=JSON.parse(row.document);
          assert.equal(doc.version,1);assert.ok(Array.isArray(doc.tasks));
          await tx.query('insert into public.'+table+' select * from jsonb_populate_record(null::public.'+table+',$1::jsonb)',[JSON.stringify(row)]);
          const check=(await tx.query('select document from public.'+table+' where owner_id=$1 and revision=$2',[row.owner_id,row.revision])).rows[0];
          assert.equal(check.document,row.document);
        }
      }
      // Preserve audit data & definitions as inert JSON. Never execute embedded SQL.
      await tx.exec('create table quod_ops.recovered_monitor(source jsonb, entries jsonb)');
      await tx.query('insert into quod_ops.recovered_monitor values($1,$2)',[JSON.stringify(snapshot.monitor_functions),JSON.stringify(snapshot.monitor_history)]);
      await tx.exec('set local role authenticated');
      for(const u of snapshot.accounts){
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[u.id]);
        for(const [table,rows] of [['quod_workspaces',snapshot.workspaces],['quod_workspace_versions',snapshot.versions]]){
          const visible=(await tx.query('select owner_id from public.'+table)).rows;
          assert.equal(visible.length,rows.filter(x=>x.owner_id===u.id).length);
          assert.ok(visible.every(x=>x.owner_id===u.id));
        }
      }
    });
    return {accounts:snapshot.accounts.length,workspaces:snapshot.workspaces.length,versions:snapshot.versions.length,monitor:snapshot.monitor_history.length};
  }finally{await db.close()}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  process.umask(0o077);
  const [, ,file,target]=process.argv;
  if(!file||!target||fs.existsSync(target))throw Error('Use a recovery JSON file and a NEW directory');
  try{console.log('Verified offline',await rehearse(JSON.parse(fs.readFileSync(file,'utf8')),target))}
  catch{console.error('Restore failed. Keep production unchanged.');process.exitCode=1}
}
