-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payments_in_month(p_from date, p_to date)
CREATE OR REPLACE FUNCTION public.payments_in_month(p_from date, p_to date)
 RETURNS TABLE(trust_count integer, trust_amount numeric, ptc_count integer, ptc_amount numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    count(*) filter (where not p.paid_to_client)::integer,
    coalesce(sum(p.amount) filter (where not p.paid_to_client), 0),
    count(*) filter (where p.paid_to_client)::integer,
    coalesce(sum(p.amount) filter (where p.paid_to_client), 0)
  from public.account_payments p
  where public.has_capability('finance.view')
    and not p.is_demo
    and p.approved_at is not null
    and p.reversed_at is null
    and p.source not in ('moved', 'correction')
    and (p.approved_at at time zone 'Africa/Johannesburg')::date between p_from and p_to
$function$;
