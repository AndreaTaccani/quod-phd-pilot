-- Additive release. Move the original privileged write behind a checked API.
-- Preserve the argument names, result type, CAS and trigger contract.
create schema quod_ops;
revoke all on schema quod_ops from public, anon, authenticated, service_role;
alter function public.quod_save_workspace(uuid,bigint,text) set schema quod_history;
revoke all on function quod_history.quod_save_workspace(uuid,bigint,text) from public,anon;
create function public.quod_save_workspace(account_id uuid,expected_revision bigint,contents text)
returns bigint language plpgsql security invoker set search_path='' as $$
begin
  if auth.uid() is distinct from account_id or not quod_history.session_allowed() then
    raise exception 'Sign in to this account' using errcode='42501';
  end if;
  return quod_history.quod_save_workspace(account_id,expected_revision,contents);
end $$;
revoke all on function public.quod_save_workspace(uuid,bigint,text) from public,anon;
grant execute on function public.quod_save_workspace(uuid,bigint,text) to authenticated;

-- One row per consenting account and UTC week. No page, message or user content.
create table quod_ops.weeks (
  actor uuid references auth.users(id) on delete cascade,
  week date not null, sync_error boolean not null, runtime_error boolean not null,
  primary key(actor,week)
);
alter table quod_ops.weeks enable row level security;
revoke all on quod_ops.weeks from public,anon,authenticated,service_role;
create function quod_history.report_signal(signal text) returns void
language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid();
begin
  if a is null or not quod_history.session_allowed() then
    raise exception 'Sign in required' using errcode='42501';
  end if;
  if signal='forget' then
    delete from quod_ops.weeks where actor=a;
  elsif signal in ('open','sync','runtime') then
    insert into quod_ops.weeks as w values
      (a,date_trunc('week',now() at time zone 'UTC')::date,signal='sync',signal='runtime')
    on conflict(actor,week) do update set sync_error=w.sync_error or excluded.sync_error,
       runtime_error=w.runtime_error or excluded.runtime_error
    where (excluded.sync_error and not w.sync_error) or (excluded.runtime_error and not w.runtime_error);
  else raise exception 'Unsupported signal' using errcode='22023';
  end if;
end $$;
revoke all on function quod_history.report_signal(text) from public,anon;
grant execute on function quod_history.report_signal(text) to authenticated;
create function public.quod_signal(signal text) returns void language sql
security invoker set search_path='' as $$select quod_history.report_signal(signal)$$;
revoke all on function public.quod_signal(text) from public,anon;
grant execute on function public.quod_signal(text) to authenticated;
create view quod_ops.retention with (security_invoker=true) as
select w.week,count(*) active_accounts,
 count(n.actor) returned_next_week,
 count(*) filter(where w.sync_error) sync_errors,
 count(*) filter(where w.runtime_error) runtime_errors
from quod_ops.weeks w left join quod_ops.weeks n on n.actor=w.actor and n.week=w.week+7
group by w.week order by w.week desc;
revoke all on quod_ops.retention from public,anon,authenticated,service_role;
