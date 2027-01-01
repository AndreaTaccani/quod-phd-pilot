create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
revoke all on schema cron from public,anon,authenticated;
-- net is managed by Supabase. Queue only public probes and one-use wakeup tickets.
