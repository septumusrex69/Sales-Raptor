-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- accrue_interest_to(p_account uuid, p_as_at date, p_exclude_payment uuid)
CREATE OR REPLACE FUNCTION public.accrue_interest_to(p_account uuid, p_as_at date, p_exclude_payment uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o record;
  v_id uuid;
begin
  select * into o from public.open_interest(p_account, p_as_at, p_exclude_payment);
  if not found then return null; end if;

  /* daily_rate IS LEFT AT NOUGHT, as every imported row leaves it. The book's convention is a flat
     monthly rate pro-rated by the days in each calendar month, so there is no single daily rate
     this period ran at, and writing the MONTHLY figure into a column called daily_rate would be
     the same unit lie that put 24% into a column read as 2400%. */
  insert into public.account_interest_accruals (
    account_id, accrued_on, days, opening_balance, daily_rate,
    amount_accrued, amount_recoverable, capitalised
  ) values (
    p_account, o.from_day, o.days, o.opening_balance, 0,
    o.accrued, o.recoverable, true
  )
  on conflict do nothing
  returning id into v_id;

  return v_id;
end $function$;
