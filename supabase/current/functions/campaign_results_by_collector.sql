-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- campaign_results_by_collector(p_campaign uuid)
CREATE OR REPLACE FUNCTION public.campaign_results_by_collector(p_campaign uuid)
 RETURNS TABLE(owner_id uuid, owner_name text, worked integer, waiting integer, missed integer, ptps integer, ptp_amount numeric, reopened integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with me as (
    select 1 from public.profiles where id = auth.uid() and status = 'Active'
  ), calls as (
    select d.owner_id,
           count(*) filter (where d.state = 'done') worked,
           count(*) filter (where d.state = 'open') waiting,
           count(*) filter (where d.state = 'cancelled') missed,
           count(*) filter (where d.recovered_at is not null) reopened
      from public.diary_entries d
     where d.campaign_id = p_campaign and exists (select 1 from me)
     group by d.owner_id
  ), promised as (
    select x.owner_id, count(*) n, sum(x.amount) amount
      from public.campaign_call_promises(array[p_campaign]) x
     where exists (select 1 from me)
     group by x.owner_id
  ), people as (
    select owner_id from calls union select owner_id from promised
  )
  select people.owner_id, coalesce(p.name, 'Nobody'),
         coalesce(calls.worked, 0)::int, coalesce(calls.waiting, 0)::int, coalesce(calls.missed, 0)::int,
         coalesce(promised.n, 0)::int, coalesce(promised.amount, 0), coalesce(calls.reopened, 0)::int
    from people
    left join calls on calls.owner_id is not distinct from people.owner_id
    left join promised on promised.owner_id is not distinct from people.owner_id
    left join public.profiles p on p.id = people.owner_id
   order by coalesce(p.name, 'Nobody')
$function$;
