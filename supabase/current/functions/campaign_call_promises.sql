-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- campaign_call_promises(p_ids uuid[])
CREATE OR REPLACE FUNCTION public.campaign_call_promises(p_ids uuid[])
 RETURNS TABLE(campaign_id uuid, owner_id uuid, promise_id uuid, amount numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select distinct on (d.campaign_id, p.id) d.campaign_id, d.owner_id, p.id, coalesce(p.total_promised, p.amount)
    from public.diary_entries d
    join public.campaigns c on c.id = d.campaign_id
    join public.promises_to_pay p
      on p.account_id = d.account_id and p.created_by = d.owner_id and p.created_at >= d.created_at
     and p.created_at < case d.state
           when 'open' then 'infinity'::timestamptz
           when 'done' then ((((coalesce(d.closed_at, d.done_at)) at time zone 'Africa/Johannesburg')::date + 1)::timestamp
                             at time zone 'Africa/Johannesburg')
           when 'moved' then coalesce(d.closed_at, d.moved_at)
           else coalesce(d.closed_at, c.stopped_at, c.finished_at, ((c.ends_on + 1)::timestamp at time zone 'Africa/Johannesburg'))
         end
   where d.campaign_id = any(p_ids) and d.kind = 'campaign'
   order by d.campaign_id, p.id, d.created_at
$function$;
