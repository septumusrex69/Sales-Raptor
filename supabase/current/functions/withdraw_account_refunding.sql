-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- withdraw_account_refunding(p_account uuid, p_reason text, p_fees boolean, p_interest boolean, p_commission boolean, p_amount numeric, p_note text, p_refund uuid[], p_payable_to text)
CREATE OR REPLACE FUNCTION public.withdraw_account_refunding(p_account uuid, p_reason text, p_fees boolean, p_interest boolean, p_commission boolean, p_amount numeric, p_note text, p_refund uuid[], p_payable_to text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_charge uuid;
  v_pay public.account_payments%rowtype;
  v_copy uuid;
  v_alloc uuid;
  v_to text := nullif(btrim(coalesce(p_payable_to, '')), '');
  v_why text := 'Withdrawn -- refunded to the debtor: ' || btrim(coalesce(p_reason, ''));
  p uuid;
begin
  -- REFUNDING OUT OF TRUST IS FINANCE'S, whoever may withdraw (S15). reverse_payment below would
  -- refuse a liaison anyway, but only after the account had been half closed -- say it first.
  if coalesce(array_length(p_refund, 1), 0) > 0 and not public.has_capability('finance.view') then
    raise exception 'Refunding a debtor''s payments is for somebody who sees finances. Withdraw it keeping the payments, or ask them.'
      using errcode = '42501';
  end if;
  if coalesce(array_length(p_refund, 1), 0) > 0 and v_to is null then
    raise exception 'Say who the refund is paid to.' using errcode = '22023';
  end if;
  foreach p in array coalesce(p_refund, '{}') loop
    select * into v_pay from public.account_payments where id = p;
    if not found or v_pay.account_id <> p_account then
      raise exception 'That payment is not on this account.' using errcode = '22023';
    end if;
    if v_pay.reversed_at is not null or v_pay.rejected_at is not null or v_pay.approved_at is null then
      raise exception 'Only a processed payment that stands can be refunded.' using errcode = '22023';
    end if;
    if v_pay.paid_to_client then
      raise exception 'A payment made to the client directly never reached the trust account; the client refunds it.'
        using errcode = '22023';
    end if;
  end loop;

  v_charge := public.withdraw_account(p_account, p_reason, p_fees, p_interest, p_commission, p_amount, p_note);

  foreach p in array coalesce(p_refund, '{}') loop
    v_copy := public.reverse_payment(p, v_why);
    if v_copy is null then
      raise exception 'A payment could not be reversed for the refund.' using errcode = '22023';
    end if;
    /* Received before the close, so the closed-account rule would split it again: say it is held. */
    update public.account_payments set hold_as_credit = true where id = v_copy;
    perform public.approve_payment(v_copy);
    select id into v_alloc from public.payment_allocations
     where payment_id = v_copy and status <> 'reversed' and excess_credit > 0;
    if v_alloc is null then
      raise exception 'The refunded payment was not held as the debtor''s credit.' using errcode = '22023';
    end if;
    perform public.dispose_excess_credit(v_alloc, 'refund', v_why, v_to, null);
  end loop;

  return v_charge;
end $function$;
