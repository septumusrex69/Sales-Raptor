-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- reverse_payment_switching_side(p_payment uuid, p_reason text, p_paid_to_client boolean)
CREATE OR REPLACE FUNCTION public.reverse_payment_switching_side(p_payment uuid, p_reason text, p_paid_to_client boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_pay public.account_payments%rowtype;
  v_copy uuid;
begin
  if not public.has_capability('payment.reverse') then
    raise exception 'You are not allowed to reverse a payment.' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'Say why the payment is being reversed.' using errcode = '22023';
  end if;
  select * into v_pay from public.account_payments where id = p_payment;
  if not found then
    raise exception 'That payment no longer exists.' using errcode = 'P0002';
  end if;
  if v_pay.paid_to_client = p_paid_to_client then
    raise exception 'It is already captured as %.',
      case when p_paid_to_client then 'paid to the client' else 'paid into trust' end using errcode = '22023';
  end if;
  if p_paid_to_client and (v_pay.bank_line_id is not null
       or exists (select 1 from public.bank_statement_lines l where l.payment_id = p_payment)) then
    raise exception 'This receipt is on the trust bank statement, so the money came to us. It cannot be made a payment to the client.'
      using errcode = '22023';
  end if;

  v_copy := public.reverse_payment(p_payment, btrim(p_reason)
    || case when p_paid_to_client then ' (captured again as paid to the client)' else ' (captured again as paid into trust)' end);
  if v_copy is null then
    raise exception 'That payment was never approved, so there is nothing to reverse. Change it in the approval queue.'
      using errcode = '22023';
  end if;
  update public.account_payments set paid_to_client = p_paid_to_client where id = v_copy;
  return v_copy;
end $function$;
