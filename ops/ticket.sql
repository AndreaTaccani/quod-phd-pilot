alter table quod_ops.requests add column ticket_hash bytea;
create or replace function quod_ops.send_snapshot() returns bigint
language plpgsql security invoker set search_path='' as $$
declare req bigint; ticket text:=encode(extensions.gen_random_bytes(32),'hex');
begin
 if not pg_try_advisory_xact_lock(62192832) then return null; end if;
 if exists(select from quod_ops.requests where kind='backup' and started>now()-interval '2 minutes' and finished is null)
 then return null; end if;
 select net.http_post(
   url:='https://yofjsosrsnbknljewcwd.supabase.co/functions/v1/quod-recovery',
   headers:=jsonb_build_object('Content-Type','application/json'),
   body:=jsonb_build_object('ticket',ticket),timeout_milliseconds:=30000
 ) into strict req;
 insert into quod_ops.requests(id,kind,ticket_hash) values(req,'backup',extensions.digest(ticket,'sha256'));
 return req;
end $$;
create function public.quod_claim_delivery(ticket text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 data bytea; digest_hex text; req bigint; token text;
begin
 -- This entry point is only executable by the server's service_role. Consume
 -- a short-lived trigger atomically before doing any work.
 if ticket is null or ticket !~ '^[0-9a-f]{64}$' then return null; end if;
 update quod_ops.requests set ticket_hash=null
  where kind='backup' and ticket_hash=extensions.digest(ticket,'sha256')
    and started>now()-interval '120 seconds' and finished is null returning id into req;
 if not found then return null; end if;
 select upload_secret into strict token from quod_ops.config;
 if not exists(select from public.quod_workspaces) then raise exception 'Empty snapshot refused'; end if;
 data:=quod_ops.encrypted_export();
 if data is null or length(data)>17500000 then raise exception 'Snapshot missing or needs partitioning'; end if;
 digest_hex:=encode(extensions.digest(data,'sha256'),'hex');
 update quod_ops.requests set checksum=digest_hex where id=req;
 return jsonb_build_object('token',token,'body',jsonb_build_object('stamp',to_char(now() at time zone 'UTC','YYYY-MM-DD'),
   'sha256',digest_hex,'payload',replace(encode(data,'base64'),chr(10),'')));
end $$;
revoke all on function public.quod_claim_delivery(text) from public,anon,authenticated;
grant execute on function public.quod_claim_delivery(text) to service_role;
revoke all on function quod_ops.send_snapshot() from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
