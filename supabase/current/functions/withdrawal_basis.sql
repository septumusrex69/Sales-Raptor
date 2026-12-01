-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- withdrawal_basis(p_account uuid)
CREATE OR REPLACE FUNCTION public.withdrawal_basis(p_account uuid)
 RETURNS TABLE(fees numeric, interest numeric, commission numeric, vat_rate numeric, capital numeric, commission_rate numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_bal record;
  v_rate numeric;
  v_vat numeric;
begin
  if not (public.has_capability('finance.view') or public.may_close_account(p_account)) then
    raise exception 'Withdrawal figures are not yours to see.' using errcode = '42501';
  end if;

  select * into v_bal from public.engine_balances(p_account, null);
  select coalesce(a.commission_rate, a.commission_rate_expected, 0) into v_rate
    from public.debtor_accounts a where a.id = p_account;
  select coalesce(f.vat_rate, 0.15) into v_vat from public.firm_settings f limit 1;

  fees := round(coalesce(v_bal.costs, 0), 2);
  interest := round(coalesce(v_bal.interest, 0), 2);
  capital := round(coalesce(v_bal.capital, 0), 2);
  commission_rate := v_rate;
  vat_rate := v_vat;
  -- WHAT THE COMMISSION WOULD HAVE BEEN. The firm: "the commission should have come to us because
  -- they made an arrangement due to the result of our work." The arrangement is for the balance
  -- still outstanding, so that is what the commission is reckoned on.
  commission := round(capital * v_rate, 2);
  return next;
end $function$;
