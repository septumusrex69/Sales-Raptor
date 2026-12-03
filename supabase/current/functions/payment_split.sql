-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payment_split(p_account uuid, p_day date, p_exclude_payment uuid, p_payment numeric, p_interest numeric, p_costs numeric, p_capital numeric, p_vat numeric, p_fee_rate numeric, p_fee_cap_excl numeric, p_interest_pending numeric)
CREATE OR REPLACE FUNCTION public.payment_split(p_account uuid, p_day date, p_exclude_payment uuid, p_payment numeric, p_interest numeric, p_costs numeric, p_capital numeric, p_vat numeric, p_fee_rate numeric, p_fee_cap_excl numeric, p_interest_pending numeric DEFAULT 0)
 RETURNS TABLE(fee_excl numeric, fee_vat numeric, half_a numeric, half_b numeric, to_interest numeric, to_costs numeric, to_capital numeric, rolled numeric, excess numeric, settlement uuid, fee_full_excl numeric, fee_full_vat numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_s public.account_settlements%rowtype;
  r record;
  v_cap numeric := p_fee_cap_excl;
  v_room numeric;
begin
  if coalesce(p_fee_rate, 0) > 0 then
    v_s := public.settlement_for_payment(p_account, p_payment, p_day, p_exclude_payment);
  end if;
  /* AT MOST TWICE: once for the fee as item 9 prices it, and again on the fee that fits under the ceiling if that is
     less. The split is worked on what is actually charged, so the money never pays a fee in duplum does not allow. */
  for i in 1..2 loop
    if v_s.id is not null then
      select * into r from public.settlement_split(p_payment, v_s.amount, v_s.snap_interest, v_s.snap_costs,
        v_s.snap_capital, p_interest, p_costs, p_capital, p_vat, p_fee_rate, v_cap);
    else
      select * into r from public.finance_split(p_payment, p_interest, p_costs, p_capital, p_vat, p_fee_rate, v_cap);
    end if;
    exit when i = 2;
    fee_full_excl := r.fee_excl;
    fee_full_vat := r.fee_vat;
    /* THE ROOM fee_split MEASURES, so the two cannot disagree: the ceiling less interest (in_duplum_cost_room), less
       every standing fee raised on or before this day -- the rows fee_split orders ahead of this payment's fee. */
    v_room := greatest(0, public.in_duplum_cost_room(p_account, p_interest_pending)
      - coalesce((select sum(f.amount_excl_vat + coalesce(f.vat_amount, 0))
                    from public.account_fees_net f
                   where f.account_id = p_account
                     and public.fee_stands(f.cancelled_at, f.legacy_name)
                     and f.billed is not false
                     /* The firm's day, as fee_split orders them (Raptor H22, 3 Dec). */
                     and (f.incurred_at at time zone 'Africa/Johannesburg')::date <= p_day
                     and (p_exclude_payment is null
                          or coalesce(f.payment_id, '00000000-0000-0000-0000-000000000000'::uuid)
                             is distinct from p_exclude_payment)), 0));
    exit when r.fee_excl + r.fee_vat <= v_room;
    /* Rounded DOWN, so the fee plus its VAT never lands a cent above the room. */
    v_cap := floor(v_room / (1 + coalesce(p_vat, 0)) * 100) / 100;
  end loop;
  settlement := v_s.id;
  fee_excl := r.fee_excl; fee_vat := r.fee_vat; half_a := r.half_a; half_b := r.half_b;
  to_interest := r.to_interest; to_costs := r.to_costs; to_capital := r.to_capital;
  rolled := r.rolled; excess := r.excess;
  return next;
end
$function$;
