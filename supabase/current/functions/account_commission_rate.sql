-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- account_commission_rate(p_account uuid)
CREATE OR REPLACE FUNCTION public.account_commission_rate(p_account uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(
           d.commission_rate,
           public.commission_band_rate(c.commission_bands, d.capital_handed_over),
           c.commission_rate)
    from public.debtor_accounts d
    left join public.companies c on c.id = d.company_id
   where d.id = p_account
$function$;
