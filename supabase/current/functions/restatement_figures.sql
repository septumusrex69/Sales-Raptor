-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- restatement_figures(p_c jsonb)
CREATE OR REPLACE FUNCTION public.restatement_figures(p_c jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
declare
  k text;
  keys text[] := array['to_interest', 'to_costs', 'to_capital', 'to_receipt_fee', 'to_fees', 'commission',
                       'commission_vat', 'to_client', 'due_to_bf', 'excess_credit', 'half_a',
                       'receipt_fee_excl', 'receipt_fee_vat'];
  e jsonb; o jsonb; n jsonb; d jsonb; line jsonb;
  lines jsonb := '[]'::jsonb;
  v_client numeric := 0; v_firm numeric := 0; v_capital numeric := 0;
  v_blocked text := null;
  v_fee_new numeric; v_fee_old numeric;
  v_changed boolean;
  v_engine numeric := 0;
begin
  for e in select value from jsonb_array_elements(p_c -> 'order') loop
    o := p_c -> 'old' -> (e ->> 'id');
    n := p_c -> 'new' -> (e ->> 'id');
    d := '{}'::jsonb;
    v_changed := false;
    foreach k in array keys loop
      d := d || jsonb_build_object(k, round(coalesce((n ->> k)::numeric, 0) - coalesce((o ->> k)::numeric, 0), 2));
      if round(coalesce((n ->> k)::numeric, 0) - coalesce((o ->> k)::numeric, 0), 2) <> 0 then v_changed := true; end if;
    end loop;
    if o is not null then
      v_fee_new := coalesce((p_c -> 'fees_new' -> (e ->> 'id') ->> 'amount_excl_vat')::numeric, 0)
                 + coalesce((p_c -> 'fees_new' -> (e ->> 'id') ->> 'vat_amount')::numeric, 0);
      v_fee_old := coalesce((p_c -> 'rf_old' ->> (e ->> 'id'))::numeric, 0);
      if round(v_fee_new - v_fee_old, 2) <> 0 and v_blocked is null then
        v_blocked := 'The receipt fee on the payment of ' || to_char((e ->> 'day')::date, 'FMDD Mon YYYY')
                  || ' would change. A fee is re-raised by hand, not corrected here.';
      end if;
    end if;
    line := jsonb_build_object(
      'payment_id', e ->> 'id', 'day', e ->> 'day', 'amount', (e ->> 'amount')::numeric, 'ptc', (e ->> 'ptc')::boolean,
      'backdated', (e ->> 'id') = (p_c ->> 'payment_id'), 'was_split', o is not null,
      'run', o ->> 'run', 'changed', v_changed or o is null,
      'old', coalesce(o, '{}'::jsonb) - 'excess_disposed' - 'run', 'new', jsonb_build_object(
        'to_interest', round(coalesce((n ->> 'to_interest')::numeric, 0), 2), 'to_costs', round(coalesce((n ->> 'to_costs')::numeric, 0), 2),
        'to_capital', round(coalesce((n ->> 'to_capital')::numeric, 0), 2), 'commission', round(coalesce((n ->> 'commission')::numeric, 0), 2),
        'commission_vat', round(coalesce((n ->> 'commission_vat')::numeric, 0), 2), 'to_client', round(coalesce((n ->> 'to_client')::numeric, 0), 2),
        'due_to_bf', round(coalesce((n ->> 'due_to_bf')::numeric, 0), 2), 'excess_credit', round(coalesce((n ->> 'excess_credit')::numeric, 0), 2)),
      'delta', d);
    lines := lines || line;
    if o is not null then
      /* S20 review: what the ENGINE posts for the client (to_client / due_to_bf), held against the run's sum below;
         and an overpayment that moves is a credit somebody must decide on -- by hand. */
      v_engine := v_engine + case when (e ->> 'ptc')::boolean then -(d ->> 'due_to_bf')::numeric else (d ->> 'to_client')::numeric end;
      if (d ->> 'excess_credit')::numeric <> 0 and v_blocked is null then
        v_blocked := 'The overpayment on the payment of ' || to_char((e ->> 'day')::date, 'FMDD Mon YYYY') || ' would change. Decide it by hand.';
      end if;
      if (e ->> 'ptc')::boolean then
        v_firm := v_firm + (d ->> 'to_interest')::numeric + (d ->> 'to_costs')::numeric + (d ->> 'commission')::numeric + (d ->> 'commission_vat')::numeric;
        v_client := v_client - ((d ->> 'to_interest')::numeric + (d ->> 'to_costs')::numeric + (d ->> 'commission')::numeric + (d ->> 'commission_vat')::numeric);
      else
        v_client := v_client + (d ->> 'to_capital')::numeric - (d ->> 'commission')::numeric - (d ->> 'commission_vat')::numeric;
        v_firm := v_firm + (d ->> 'to_interest')::numeric + (d ->> 'to_costs')::numeric + (d ->> 'commission')::numeric + (d ->> 'commission_vat')::numeric;
      end if;
    end if;
  end loop;
  if round(v_engine, 2) <> round(v_client, 2) and v_blocked is null then
    v_blocked := 'The engine''s figure for the client (' || round(v_engine, 2) || ') differs from capital less commission ('
      || round(v_client, 2) || '). Decide this one by hand.';
  end if;
  v_capital := round(coalesce((p_c ->> 'cap_new')::numeric, 0) - coalesce((p_c ->> 'cap_old')::numeric, 0), 2);

  if coalesce((p_c ->> 'imported')::boolean, false) then
    v_blocked := 'Swordfish interest is posted after this payment''s day. Imported history is frozen: decide this one by hand.';
  elsif coalesce((p_c ->> 'swordfish_after')::boolean, false) then
    v_blocked := 'A later receipt on this account was paid over in Swordfish. Imported history is frozen: decide this one by hand.';
  elsif coalesce((p_c ->> 'in_duplum')::boolean, false) then
    v_blocked := 'The account is at its in duplum ceiling. Recalculating it comes to finance first.';
  elsif coalesce((p_c ->> 'excess_disposed')::boolean, false) then
    v_blocked := 'An overpayment from a later payment was already refunded, moved or released. Decide this one by hand.';
  end if;

  return jsonb_build_object(
    'lines', lines,
    'interest_correction', round(coalesce((p_c ->> 'acc_new')::numeric, 0) - coalesce((p_c ->> 'acc_old')::numeric, 0), 2),
    'recoverable_correction', round(coalesce((p_c ->> 'rec_new')::numeric, 0) - coalesce((p_c ->> 'rec_old')::numeric, 0), 2),
    'interest_before', round(coalesce((p_c ->> 'acc_old')::numeric, 0), 2),
    'interest_after', round(coalesce((p_c ->> 'acc_new')::numeric, 0), 2),
    'capital_before', round(coalesce((p_c ->> 'cap_old')::numeric, 0), 2),
    'capital_after', round(coalesce((p_c ->> 'cap_new')::numeric, 0), 2),
    'capital_correction', v_capital,
    'client_correction', round(v_client, 2), 'firm_correction', round(v_firm, 2), 'client_engine', round(v_engine, 2),
    'blocked', v_blocked);
end $function$;
