-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- campaign_results()
CREATE OR REPLACE FUNCTION public.campaign_results()
 RETURNS TABLE(campaign_id uuid, name text, channel text, call_kind text, call_mode text, status text, created_by_name text, created_at timestamp with time zone, starts_on date, ends_on date, selected integer, skipped integer, sent integer, failed integer, worked integer, waiting integer, missed integer, unplaced integer, ptps integer, ptp_amount numeric, reopened integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with me as (
    select 1 from public.profiles where id = auth.uid() and status = 'Active'
  ), cs as (
    select c.* from public.campaigns c where exists (select 1 from me)
     order by c.created_at desc limit 300
  ), msgs as (
    select m.campaign_id,
           count(*) filter (where m.state = 'skipped') skipped,
           count(*) filter (where m.state = 'sent') sent,
           count(*) filter (where m.state = 'failed') failed
      from public.campaign_messages m where m.campaign_id in (select id from cs)
     group by m.campaign_id
  ), calls as (
    select d.campaign_id,
           count(*) filter (where d.state = 'done') worked,
           count(*) filter (where d.state = 'open') waiting,
           count(*) filter (where d.state = 'cancelled') missed,
           count(*) filter (where d.recovered_at is not null) reopened
      from public.diary_entries d where d.campaign_id in (select id from cs)
     group by d.campaign_id
  ), promised as (
    select x.campaign_id, count(*) n, sum(x.amount) amount
      from public.campaign_call_promises((select array_agg(id) from cs)) x group by x.campaign_id
  )
  select cs.id, cs.name, cs.channel, cs.call_kind, cs.call_mode, cs.status, cs.created_by_name, cs.created_at,
         coalesce(cs.starts_on, (cs.created_at at time zone 'Africa/Johannesburg')::date), cs.ends_on,
         cs.selected, coalesce(msgs.skipped, 0)::int, coalesce(msgs.sent, 0)::int, coalesce(msgs.failed, 0)::int,
         coalesce(calls.worked, 0)::int, coalesce(calls.waiting, 0)::int, coalesce(calls.missed, 0)::int, cs.unplaced,
         coalesce(promised.n, 0)::int, coalesce(promised.amount, 0), coalesce(calls.reopened, 0)::int
    from cs
    left join msgs on msgs.campaign_id = cs.id
    left join calls on calls.campaign_id = cs.id
    left join promised on promised.campaign_id = cs.id
   order by cs.created_at desc
$function$;
