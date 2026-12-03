-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- account_movements(p_account uuid, p_exclude_payment uuid)
CREATE OR REPLACE FUNCTION public.account_movements(p_account uuid, p_exclude_payment uuid DEFAULT NULL::uuid)
 RETURNS TABLE(on_day date, delta numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select (f.incurred_at at time zone 'Africa/Johannesburg')::date,
         f.amount_excl_vat + coalesce(f.vat_amount, 0)
    from public.account_fees f
   where f.account_id = p_account
     and public.fee_stands(f.cancelled_at, f.legacy_name)
     and (p_exclude_payment is null
          or coalesce(f.payment_id, '00000000-0000-0000-0000-000000000000'::uuid) <> p_exclude_payment)
  union all
  select (p.received_at at time zone 'Africa/Johannesburg')::date,
         - p.amount + case
             when exists (
               select 1 from public.account_fees f
                where f.payment_id = p.id and f.annexure_item = '9'
             ) then 0
             /* WHAT SWORDFISH ACTUALLY CHARGED WINS over what the gazette says it should have
                been: those debtors were billed R502 where the tariff said R509, and recomputing
                history from the gazette produces a balance nobody was ever shown. */
             when p.receipt_fee_legacy is not null then round(
               p.receipt_fee_legacy
               * (1 + coalesce((select vat_rate from public.firm_settings limit 1), 0.15)), 2)
             else public.receipt_fee_incl_vat(
               p.amount, (p.received_at at time zone 'Africa/Johannesburg')::date)
           end
    from public.account_payments p
   where p.account_id = p_account
     and p.reversed_at is null
     and (p_exclude_payment is null or p.id <> p_exclude_payment)
$function$;
