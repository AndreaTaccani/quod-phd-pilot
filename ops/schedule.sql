-- Only activate after a successful upload and both production probes.
do $$begin
 if (select count(distinct kind) from quod_ops.requests where ok and started>now()-interval '3 hours')<>3
 then raise exception 'Test all three services before scheduling'; end if;
end$$;
select cron.schedule('quod-uptime','*/15 * * * *','select quod_ops.check_site()');
select cron.schedule('quod-recovery','15 2,4,9 * * *','select quod_ops.daily()');
