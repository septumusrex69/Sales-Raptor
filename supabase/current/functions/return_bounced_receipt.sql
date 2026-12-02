-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- return_bounced_receipt(p_line uuid, p_payment uuid)
CREATE OR REPLACE FUNCTION public.return_bounced_receipt(p_line uuid, p_payment uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_line public.bank_statement_lines%rowtype;
  v_pay public.account_payments%rowtype;
  v_receipt_line uuid;
  v_copy uuid;
  v_reason text;
begin
  if not (public.has_capability('finance.view') and public.has_capability('payment.reverse')) then
    raise exception 'Returning a receipt unpaid needs the trust tick and the right to reverse a payment.' using errcode = '42501';
  end if;
  select * into v_line from public.bank_statement_lines where id = p_line for update;
  if not found or v_line.direction <> 'debit' then
    raise exception 'That is not a payment out on the statement.' using errcode = '22023';
  end if;
  if v_line.status in ('allocated', 'reconciled') or v_line.allocation_kind is not null then
    raise exception 'That statement line is already allocated.' using errcode = '22023';
  end if;
  select * into v_pay from public.account_payments where id = p_payment for update;
  if not found then raise exception 'That receipt no longer exists.' using errcode = 'P0002'; end if;
  if v_pay.approved_at is null or v_pay.reversed_at is not null or v_pay.rejected_at is not null then
    raise exception 'Only a receipt that was approved and is still standing can come back unpaid.' using errcode = '22023';
  end if;
  if round(v_pay.amount, 2) <> round(-v_line.amount, 2) then
    raise exception 'The receipt is R % and the debit R %: a returned receipt comes back whole.',
      to_char(v_pay.amount, 'FM999999990.00'), to_char(-v_line.amount, 'FM999999990.00') using errcode = '22023';
  end if;
  if (v_pay.received_at at time zone 'Africa/Johannesburg')::date > v_line.txn_date then
    raise exception 'That receipt arrived after the debit, so it cannot be what came back.' using errcode = '22023';
  end if;

  v_reason := 'Returned unpaid - ' || coalesce(nullif(btrim(v_line.description), ''), 'returned by the bank');
  v_receipt_line := coalesce(v_pay.bank_line_id, (select x.id from public.bank_statement_lines x where x.payment_id = v_pay.id limit 1));

  v_copy := public.reverse_payment(p_payment, v_reason);
  if v_copy is not null then
    perform public.reject_payment(v_copy, v_reason, false);
  end if;
  update public.account_payments set returned_unpaid_on = v_line.txn_date where id = p_payment;

  if v_receipt_line is not null then
    update public.bank_statement_lines
       set status = 'allocated', payment_id = p_payment, account_id = v_pay.account_id,
           allocation_reason = 'Returned unpaid on ' || to_char(v_line.txn_date, 'DD Mon YYYY')
     where id = v_receipt_line;
  end if;
  update public.bank_statement_lines
     set status = 'allocated', allocation_kind = 'other', returned_payment_id = p_payment,
         account_id = v_pay.account_id,
         allocation_reason = 'Receipt of ' || to_char((v_pay.received_at at time zone 'Africa/Johannesburg')::date, 'DD Mon YYYY')
           || ' returned unpaid',
         allocated_at = public.raptor_now(), allocated_by = auth.uid()
   where id = p_line;
end $function$;
