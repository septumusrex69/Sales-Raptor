-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- sales_list_usage(p_list text)
CREATE OR REPLACE FUNCTION public.sales_list_usage(p_list text)
 RETURNS TABLE(value text, uses bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select v, count(*) from (
    select stage v from public.deals where p_list = 'deal_stage'
    union all select source from public.leads where p_list = 'lead_source'
    union all select source from public.deals where p_list = 'lead_source'
    union all select rejection_reason from public.leads where p_list = 'rejection_reason' and rejection_reason is not null
    union all select rejection_reason from public.deals where p_list = 'rejection_reason' and rejection_reason is not null
  ) x where auth.uid() is not null group by v;
$function$;
