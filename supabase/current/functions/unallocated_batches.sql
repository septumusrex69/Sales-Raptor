-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- unallocated_batches(p_days integer)
CREATE OR REPLACE FUNCTION public.unallocated_batches(p_days integer DEFAULT 14)
 RETURNS TABLE(handover_id uuid, reference text, company_id uuid, company_name text, received_at timestamp with time zone, unallocated integer, total integer)
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
  select h.id,
         h.reference,
         h.company_id,
         c.name,
         h.received_at,
         count(*) filter (where a.assigned_to is null)::integer,
         count(*)::integer
    from public.handovers h
    join public.debtor_accounts a on a.handover_id = h.id
    left join public.companies c on c.id = h.company_id
   where h.received_at >= public.raptor_now() - make_interval(days => greatest(p_days, 0))
   group by h.id, h.reference, h.company_id, c.name, h.received_at
  having count(*) filter (where a.assigned_to is null) > 0
   order by h.received_at desc
$function$;
