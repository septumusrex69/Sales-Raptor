-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- credit_fee(p_fee uuid, p_amount numeric, p_reason text)
CREATE OR REPLACE FUNCTION public.credit_fee(p_fee uuid, p_amount numeric, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_fee public.account_fees%rowtype;
  v_net numeric;
  v_settled_before numeric;
  v_taken numeric;
  v_unpaid numeric;
  v_excl numeric;
  v_id uuid;
begin
  /* An Administrator's (the firm's rule: refuse_credit_note_by_hand) -- and one with the trust account (S20 review). */
  if public.current_user_role() is distinct from 'Administrator' or not public.has_capability('finance.view') then
    raise exception 'Only an Administrator with the trust account can credit a fee.' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'Say why the fee is being credited.' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Give the amount to credit.' using errcode = '22023';
  end if;
  select * into v_fee from public.account_fees where id = p_fee for update;
  if not found then
    raise exception 'That fee no longer exists.' using errcode = 'P0002';
  end if;
  if v_fee.credits_fee_id is not null then
    raise exception 'That is a credit note itself.' using errcode = '22023';
  end if;
  if not public.fee_stands(v_fee.cancelled_at, v_fee.legacy_name) or v_fee.billed is false then
    raise exception 'That fee was never charged to the debtor, so there is nothing to credit.' using errcode = '22023';
  end if;
  if v_fee.payment_id is not null and v_fee.annexure_item = '9' then
    raise exception 'A receipt fee comes off by reversing its payment, not by a credit note.' using errcode = '22023';
  end if;

  select n.amount_excl_vat + n.vat_amount into v_net from public.account_fees_net n where n.id = p_fee;
  select coalesce(sum(n.amount_excl_vat + n.vat_amount), 0) into v_settled_before
    from public.account_fees_net n
   where n.account_id = v_fee.account_id
     and public.fee_stands(n.cancelled_at, n.legacy_name) and n.billed is not false
     and (n.incurred_at, n.id) < (v_fee.incurred_at, v_fee.id);
  select coalesce(sum(a.to_costs), 0) into v_taken
    from public.payment_allocations a where a.account_id = v_fee.account_id and a.status <> 'reversed';
  v_unpaid := v_net - least(greatest(v_taken - v_settled_before, 0), v_net);

  if round(p_amount, 2) > round(v_unpaid, 2) then
    raise exception 'Only R% of that fee is still owing and can be credited. What the debtor has already paid towards it is corrected by reversing the payment.',
      to_char(greatest(v_unpaid, 0), 'FM999999990.00') using errcode = '22023';
  end if;

  v_excl := case when (v_fee.amount_excl_vat + coalesce(v_fee.vat_amount, 0)) = 0 then p_amount
                 else round(p_amount * v_fee.amount_excl_vat / (v_fee.amount_excl_vat + coalesce(v_fee.vat_amount, 0)), 2) end;

  insert into public.account_fees (
    account_id, annexure_item, tariff_effective_from, description, amount_excl_vat, vat_rate, vat_amount,
    counts_toward_fee_cap, incurred_at, source, action_code, billed, created_by,
    credits_fee_id, credit_reason, credited_by_name)
  values (
    v_fee.account_id, v_fee.annexure_item, v_fee.tariff_effective_from,
    'Credit note: ' || v_fee.description, -v_excl, v_fee.vat_rate, -(round(p_amount, 2) - v_excl),
    v_fee.counts_toward_fee_cap, public.raptor_now(), 'credit_note', 'credit_note', true, auth.uid(),
    p_fee, v_reason, (select name from public.profiles where id = auth.uid()))
  returning id into v_id;
  return v_id;
end $function$;
