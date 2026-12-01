-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- settlement_split(p_payment numeric, p_amount numeric, p_snap_interest numeric, p_snap_costs numeric, p_snap_capital numeric, p_interest numeric, p_costs numeric, p_capital numeric, p_vat numeric, p_fee_rate numeric, p_fee_cap_excl numeric)
CREATE OR REPLACE FUNCTION public.settlement_split(p_payment numeric, p_amount numeric, p_snap_interest numeric, p_snap_costs numeric, p_snap_capital numeric, p_interest numeric, p_costs numeric, p_capital numeric, p_vat numeric, p_fee_rate numeric, p_fee_cap_excl numeric)
 RETURNS TABLE(fee_excl numeric, fee_vat numeric, half_a numeric, half_b numeric, to_interest numeric, to_costs numeric, to_capital numeric, rolled numeric, excess numeric)
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare v_pool numeric; v_share numeric; v_amt numeric;
begin
  v_amt := least(greatest(coalesce(p_payment, 0), 0), p_amount);
  /* Rounded once on the inclusive figure, as finance_split does (finance review, 30 Nov). */
  fee_excl := round(least(p_amount * p_fee_rate, p_fee_cap_excl), 2);
  fee_vat := round(least(p_amount * p_fee_rate, p_fee_cap_excl) * (1 + coalesce(p_vat, 0)), 2) - fee_excl;
  v_pool := p_snap_interest + p_snap_costs + fee_excl + fee_vat + p_snap_capital;
  v_share := case when v_pool > 0 then p_amount / v_pool else 0 end;
  to_interest := least(round(p_snap_interest * v_share, 2), greatest(coalesce(p_interest, 0), 0));
  to_costs := least(round((p_snap_costs + fee_excl + fee_vat) * v_share, 2),
                    greatest(coalesce(p_costs, 0), 0) + fee_excl + fee_vat);
  to_capital := least(greatest(v_amt - to_interest - to_costs, 0), greatest(coalesce(p_capital, 0), 0));
  rolled := 0;
  half_a := to_interest + to_costs;
  half_b := to_capital;
  excess := greatest(coalesce(p_payment, 0), 0) - to_interest - to_costs - to_capital;
  return next;
end
$function$;
