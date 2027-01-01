-- Only the deployment owner can call these operations. No database or email
-- credentials, sign-in links, session tokens or password hashes enter a backup.
create table quod_ops.config (
 singleton boolean primary key default true check(singleton),
 recipient bytea not null, upload_secret text not null default encode(extensions.gen_random_bytes(32),'hex')
);
create table quod_ops.requests (
 id bigint primary key, kind text not null, started timestamptz not null default now(),
 checksum text, finished timestamptz, code int, ok boolean
);
alter table quod_ops.config enable row level security;
alter table quod_ops.requests enable row level security;
revoke all on all tables in schema quod_ops from public,anon,authenticated,service_role;

create function quod_ops.encrypted_export() returns bytea
language sql stable security invoker set search_path='' as $$
 select extensions.pgp_pub_encrypt(jsonb_build_object(
   'format','quod-recovery-1','at',now(),
   'accounts',coalesce((select jsonb_agg(jsonb_build_object('id',id,'email',email)) from auth.users where deleted_at is null),'[]'),
   'workspaces',coalesce((select jsonb_agg(to_jsonb(w)) from public.quod_workspaces w),'[]'),
   'versions',coalesce((select jsonb_agg(to_jsonb(v)) from public.quod_workspace_versions v),'[]'),
   'monitor_history',coalesce((select jsonb_agg(to_jsonb(h)) from quod_monitor.history h),'[]'),
   'monitor_functions',(select jsonb_agg(pg_get_functiondef(p.oid)) from pg_proc p where p.pronamespace='quod_monitor'::regnamespace)
 )::text,recipient,'cipher-algo=aes256,compress-algo=1,compress-level=6')
 from quod_ops.config where singleton
$$;

create function quod_ops.collect() returns void
language plpgsql security invoker set search_path='' as $$
begin
 update quod_ops.requests r set finished=now(),code=s.status_code,
    ok=coalesce(case when kind='backup' then s.status_code=201 and s.content=checksum
       when kind='app' then s.status_code=200 and position('id="account-gate"' in s.content)>0
       else s.status_code=200 and position('"app":"quod-phd-pilot"' in s.content)>0 end,false)
 from net._http_response s where r.finished is null and r.id=s.id;
 update quod_ops.requests set finished=now(),ok=false where finished is null and started<now()-interval '10 minutes';
end $$;

create function quod_ops.check_site() returns void
language plpgsql security invoker set search_path='' as $$
begin
 perform quod_ops.collect();
 insert into quod_ops.requests(id,kind) values
 (net.http_get(url:='https://quod-phd-pilot.pages.dev/health.json',timeout_milliseconds:=12000),'pages'),
 (net.http_get(url:='https://usequod.com/app',timeout_milliseconds:=12000),'app');
end $$;

create function quod_ops.daily() returns void language plpgsql security invoker set search_path='' as $$
begin
 perform quod_ops.collect();
 delete from quod_ops.weeks where week < (now() at time zone 'UTC')::date-89;
 delete from quod_ops.requests where started < now()-interval '30 days';
 if not exists(select from quod_ops.requests where kind='backup' and ok and started>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC') then
   perform quod_ops.send_snapshot();
 end if;
end $$;
revoke all on all functions in schema quod_ops from public,anon,authenticated,service_role;
create view quod_ops.health with (security_invoker=true) as
select kind,max(started) last_check,max(started) filter(where ok) last_ok,
  (array_agg(code order by started desc))[1] last_status,
  count(*) filter(where not ok and started>now()-interval '1 hour') failures_last_hour
from quod_ops.requests where finished is not null group by kind;
revoke all on quod_ops.health from public,anon,authenticated,service_role;
