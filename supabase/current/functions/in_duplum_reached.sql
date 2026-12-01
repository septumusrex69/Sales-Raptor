-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- in_duplum_reached(p_account uuid)
CREATE OR REPLACE FUNCTION public.in_duplum_reached(p_account uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select case
    when coalesce(d.capital_handed_over, 0) <= 0 then false
    else coalesce((select sum(f.amount_excl_vat + coalesce(f.vat_amount, 0))
                     from public.account_fees f
                    where f.account_id = d.id
                      and public.fee_stands(f.cancelled_at, f.legacy_name)), 0)
       + coalesce((select sum(a.amount_recoverable)
                     from public.account_interest_accruals a
                    where a.account_id = d.id), 0)
       >= coalesce(d.capital_handed_over, 0)
  end
  from public.debtor_accounts d
 where d.id = p_account;
$function$;
