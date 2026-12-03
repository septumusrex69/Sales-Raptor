-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- receipt_fee_incl_vat(p_amount numeric, p_on date)
CREATE OR REPLACE FUNCTION public.receipt_fee_incl_vat(p_amount numeric, p_on date)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select case when p_amount <= 0 then 0 else
    round(least(p_amount * t.rate, t.cap_excl_vat)
          * (1 + coalesce((select vat_rate from public.firm_settings limit 1), 0.15)), 2)
  end
  from public.annexure_b_tariffs t
  where t.item = '9'
    and p_on >= t.effective_from
    and (t.effective_to is null or p_on <= t.effective_to)
  order by t.effective_from desc
  limit 1
$function$;
