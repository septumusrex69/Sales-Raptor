-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- client_work_refusal(p_company uuid)
CREATE OR REPLACE FUNCTION public.client_work_refusal(p_company uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case
    when no_mandate and no_commission then
      c.name || ' has no signed mandate and no commission on record, so no debtors or handovers can be loaded for them. Set both on the client first.'
    when no_mandate then
      c.name || ' has no signed mandate on record, so no debtors or handovers can be loaded for them. Set it on the client first.'
    when no_commission then
      c.name || ' has no commission on record, so no debtors or handovers can be loaded for them. Set it on the client first.'
  end
  from (
    select co.name,
           co.import_batch_id is null and co.mandate_signed_at is null as no_mandate,
           co.commission_rate is null
             and coalesce(jsonb_array_length(case when jsonb_typeof(co.commission_bands) = 'array' then co.commission_bands end), 0) = 0
             as no_commission
      from public.companies co where co.id = p_company
  ) c
$function$;
