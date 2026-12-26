-- Additive upgrade. Existing clients and the scheduled monitor continue
-- writing the same revisioned version-1 workspace.
create table public.quod_workspace_versions (
  owner_id uuid not null references auth.users(id) on delete cascade,
  revision bigint not null check (revision>0),
  saved_at timestamptz not null,
  captured_at timestamptz not null default now(),
  document text not null,
  primary key(owner_id,revision)
);
alter table public.quod_workspace_versions enable row level security;
revoke all on public.quod_workspace_versions from public, anon, authenticated;
grant select on public.quod_workspace_versions to authenticated;
create policy read_my_versions on public.quod_workspace_versions for select
  to authenticated using ((select auth.uid())=owner_id);

create schema if not exists quod_history;
revoke all on schema quod_history from public, anon, authenticated;
-- A trigger, never a caller-supplied document or user ID. Include writes by
-- the internal monitor as well as by an authenticated database session.
create function quod_history.capture_previous() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_relid <> 'public.quod_workspaces'::regclass or new.owner_id<>old.owner_id then
    raise exception 'Unexpected workspace';
  end if;
  insert into public.quod_workspace_versions(owner_id,revision,saved_at,document)
    values(old.owner_id,old.revision,old.saved_at,old.document)
    on conflict(owner_id,revision) do nothing;
  -- Keep twenty recent revisions plus a checkpoint for each of the past fourteen days.
  delete from public.quod_workspace_versions v where v.owner_id=old.owner_id
   and v.revision not in (
     select revision from public.quod_workspace_versions where owner_id=old.owner_id order by revision desc limit 20
   ) and v.revision not in (
     select min(revision) from public.quod_workspace_versions where owner_id=old.owner_id
        and captured_at>=now()-interval '14 days' group by (captured_at at time zone 'UTC')::date
   );
  return new;
end;
$$;
revoke all on function quod_history.capture_previous() from public, anon, authenticated;
create trigger quod_workspace_history before update of document on public.quod_workspaces
  for each row when (old.document is distinct from new.document)
  execute function quod_history.capture_previous();

-- Take a recovery point without opening or rewriting a workspace.
insert into public.quod_workspace_versions(owner_id,revision,saved_at,document)
  select owner_id,revision,saved_at,document from public.quod_workspaces
  on conflict(owner_id,revision) do nothing;

-- Return only the changed collections since a known version. NULL instructs
-- the client to fetch a complete snapshot when the checkpoint has expired.
create function public.quod_workspace_changes(since_revision bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
  with pair as (
    select w.revision,w.document::jsonb current_doc,v.document::jsonb previous_doc
    from public.quod_workspaces w join public.quod_workspace_versions v on v.owner_id=w.owner_id
    where w.owner_id=(select auth.uid()) and v.revision=since_revision and w.revision>since_revision
  )
  select jsonb_build_object('revision',revision,
    'fields',coalesce((select jsonb_object_agg(k,val) from jsonb_each(current_doc) f(k,val)
      where val is distinct from previous_doc->k),'{}'::jsonb),
    'removed',coalesce((select jsonb_agg(k) from jsonb_object_keys(previous_doc) f(k)
      where not (current_doc ? k)),'[]'::jsonb))
  from pair
$$;
revoke all on function public.quod_workspace_changes(bigint) from public, anon, authenticated;
grant execute on function public.quod_workspace_changes(bigint) to authenticated;

-- Apply small edits to the exact baseline. The original save RPC remains the
-- only user write path and repeats the revision check after building the patch.
create function public.quod_patch_workspace(account_id uuid,expected_revision bigint,changes jsonb)
returns bigint language plpgsql security invoker set search_path='' as $$
declare
  doc jsonb; k text; b jsonb; items jsonb; seq jsonb; merged jsonb; n bigint;
begin
  if auth.uid() is null or auth.uid() is distinct from account_id then
    raise exception 'Sign in to this account' using errcode='42501';
  end if;
  if jsonb_typeof(changes->'fields') is distinct from 'object' or
     jsonb_typeof(changes->'records') is distinct from 'object' or octet_length(changes::text)>8000000 then
    raise exception 'Invalid workspace patch' using errcode='22023';
  end if;
  select document::jsonb into doc from public.quod_workspaces
    where owner_id=account_id and revision=expected_revision;
  if not found then return null; end if;
  doc:=doc || (changes->'fields');
  for k,b in select key,value from jsonb_each(changes->'records') loop
    if k not in ('projects','tasks','milestones','logs','events','pipeline','reading','notes','drafts','meetings')
       or jsonb_typeof(doc->k) is distinct from 'array' or jsonb_typeof(b->'changed') is distinct from 'array'
       or (changes->'fields') ? k then raise exception 'Invalid collection'; end if;
    select coalesce(jsonb_object_agg(row_data->>'id',row_data),'{}'::jsonb),
      coalesce(jsonb_agg(row_data->>'id' order by pos),'[]'::jsonb)
      into items,seq from jsonb_array_elements(doc->k) with ordinality r(row_data,pos);
    if exists(select from jsonb_array_elements(b->'changed') x where jsonb_typeof(x->'id') is distinct from 'string')
      then raise exception 'Missing record id'; end if;
    items:=items || coalesce((select jsonb_object_agg(x->>'id',x) from jsonb_array_elements(b->'changed') x),'{}'::jsonb);
    seq:=coalesce(b->'order',seq);
    select coalesce(jsonb_agg(items->item_id order by pos),'[]'::jsonb),count(distinct item_id)
      into merged,n from jsonb_array_elements_text(seq) with ordinality r(item_id,pos) where items ? item_id;
    if n<>jsonb_array_length(seq) then raise exception 'Inconsistent record order'; end if;
    doc:=jsonb_set(doc,array[k],merged);
  end loop;
  return public.quod_save_workspace(account_id,expected_revision,doc::text);
end;
$$;
revoke all on function public.quod_patch_workspace(uuid,bigint,jsonb) from public, anon, authenticated;
grant execute on function public.quod_patch_workspace(uuid,bigint,jsonb) to authenticated;

-- An enrolled account must have completed the second step to read its
-- workspace, use history, or save via either the legacy or patch RPC.
create function quod_history.session_allowed() returns boolean language sql
stable security definer set search_path='' as $$
  select (select auth.uid()) is not null and (
    coalesce((select auth.jwt()->>'aal')='aal2',false) or not exists(
      select 1 from auth.mfa_factors where user_id=(select auth.uid())
        and status='verified' and factor_type='totp'
    )
  )
$$;
revoke all on function quod_history.session_allowed() from public, anon, authenticated;
grant usage on schema quod_history to authenticated;
grant execute on function quod_history.session_allowed() to authenticated;
create policy protect_enrolled_workspaces on public.quod_workspaces
  as restrictive for select to authenticated using ((select quod_history.session_allowed()));
create policy protect_enrolled_versions on public.quod_workspace_versions
  as restrictive for select to authenticated using ((select quod_history.session_allowed()));

create function quod_history.require_verified_session() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  -- The monitor runs in the database with no end-user JWT.
  if auth.uid() is not null and not quod_history.session_allowed() then
    raise exception 'Sign in with your authenticator' using errcode='42501';
  end if;
  return new;
end;
$$;
revoke all on function quod_history.require_verified_session() from public, anon, authenticated;
create trigger quod_check_session before insert or update on public.quod_workspaces
  for each row execute function quod_history.require_verified_session();
