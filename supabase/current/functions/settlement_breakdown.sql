-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- settlement_breakdown(p_settlement uuid)
CREATE OR REPLACE FUNCTION public.settlement_breakdown(p_settlement uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare v_s public.account_settlements%rowtype;
        p record; r record;
        v_rate numeric; v_vat numeric; v_fee_rate numeric; v_fee_cap numeric; v_comm numeric; v_comm_vat numeric;
begin
  if not (public.has_capability('settlement.approve') or public.has_capability('finance.view')) then
    raise exception 'Working out a settlement for the client is the liaison''s.' using errcode = '42501';
  end if;
  select * into v_s from public.account_settlements where id = p_settlement;
  if not found then raise exception 'That offer no longer exists.' using errcode = 'P0002'; end if;
  select commission_rate into v_rate from public.account_money_position where account_id = v_s.account_id;
  if v_s.snap_capital is null then
    select * into p from public.preview_allocation(v_s.account_id, v_s.amount);
    return jsonb_build_object(
      'amount', v_s.amount, 'offered', coalesce(v_s.offered_amount, v_s.amount), 'frozen', false,
      'capital', p.capital_before, 'interest', p.interest_before, 'fees', p.costs_before,
      'receipt_fee', p.receipt_fee_excl + p.receipt_fee_vat,
      'to_fees', p.to_costs, 'to_interest', p.to_interest, 'to_capital', p.to_capital,
      'commission', p.commission, 'commission_vat', p.commission_vat, 'commission_rate', v_rate,
      'to_client', p.to_client, 'bf_takes', p.bf_takes, 'excess', p.excess_credit,
      'capital_after', p.capital_after, 'interest_after', p.interest_after, 'fees_after', p.costs_after,
      'as_at', public.raptor_today());
  end if;
  select vat_rate into v_vat from public.firm_settings limit 1;
  select rate, cap_excl_vat into v_fee_rate, v_fee_cap from public.annexure_b_tariffs
   where item = '9' and public.raptor_today() >= effective_from
     and (effective_to is null or public.raptor_today() <= effective_to)
   order by effective_from desc limit 1;
  select * into r from public.settlement_split(v_s.amount, v_s.amount, v_s.snap_interest, v_s.snap_costs,
    v_s.snap_capital, v_s.snap_interest, v_s.snap_costs, v_s.snap_capital, v_vat, coalesce(v_fee_rate, 0),
    coalesce(v_fee_cap, 0));
  v_comm := coalesce(public.finance_commission(r.to_capital, public.account_commission_rate(v_s.account_id), null, 0), 0);
  v_comm_vat := round(v_comm * v_vat, 2);
  return jsonb_build_object(
    'amount', v_s.amount, 'offered', coalesce(v_s.offered_amount, v_s.amount), 'frozen', true,
    'discount_pct', v_s.discount_pct,
    'capital', v_s.snap_capital, 'interest', v_s.snap_interest, 'fees', v_s.snap_costs,
    'receipt_fee', r.fee_excl + r.fee_vat,
    'to_fees', r.to_costs, 'to_interest', r.to_interest, 'to_capital', r.to_capital,
    'commission', v_comm, 'commission_vat', v_comm_vat, 'commission_rate', v_rate,
    'to_client', r.to_capital - v_comm - v_comm_vat, 'bf_takes', r.to_interest + r.to_costs + v_comm,
    'excess', r.excess,
    'capital_after', v_s.snap_capital - r.to_capital, 'interest_after', v_s.snap_interest - r.to_interest,
    'fees_after', v_s.snap_costs + r.fee_excl + r.fee_vat - r.to_costs,
    'as_at', (v_s.proposed_at at time zone 'Africa/Johannesburg')::date);
end
$function$;
