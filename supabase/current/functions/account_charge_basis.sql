-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- account_charge_basis(p_account_id uuid, p_item text)
CREATE OR REPLACE FUNCTION public.account_charge_basis(p_account_id uuid, p_item text)
 RETURNS TABLE(capital numeric, spent_on_item numeric, towards_ceiling numeric, fee_count integer, vat_rate numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select
    coalesce(a.capital_handed_over, 0)::numeric,
    coalesce((
      select sum(f.amount_excl_vat) from public.account_fees f
      where f.account_id = p_account_id and f.annexure_item = p_item and f.billed
    ), 0)::numeric,
    coalesce((
      select sum(f.amount_excl_vat) from public.account_fees f
      where f.account_id = p_account_id and f.counts_toward_fee_cap and f.billed
    ), 0)::numeric,
    /* What raise_account_fee compares: any fee billed since this was read changes it. */
    (select count(*) from public.account_fees f where f.account_id = p_account_id and f.billed)::integer,
    coalesce((select s.vat_rate from public.firm_settings s limit 1), 0.15)::numeric
  from public.debtor_accounts a
  where a.id = p_account_id;
$function$;
