-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- split_bank_line(p_line uuid, p_parts jsonb)
CREATE OR REPLACE FUNCTION public.split_bank_line(p_line uuid, p_parts jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_line public.bank_statement_lines;
  v_part jsonb;
  v_total numeric := 0;
  v_count integer := 0;
  v_account uuid;
  v_amount numeric;
  v_payment uuid;
begin
  if not public.may_record_payment() then
    raise exception 'You are not allowed to record payments.' using errcode = '42501';
  end if;

  /* HELD WHILE IT IS CHECKED AND WRITTEN (Raptor H22, finance review). Read without a lock, two people pressing at the
     same moment both passed the check below and both wrote: the same receipt split twice. */
  select * into v_line from public.bank_statement_lines where id = p_line for update;
  if v_line.id is null then raise exception 'That statement line no longer exists.'; end if;
  if v_line.direction <> 'credit' then
    raise exception 'Only money received can be split between accounts.';
  end if;
  if v_line.payment_id is not null or v_line.status = 'allocated' then
    raise exception 'That receipt has already been placed.';
  end if;

  /*
   * THE PARTS MUST ADD UP TO THE PAYMENT, EXACTLY, AND THIS IS THE RULE THE WHOLE FUNCTION IS
   * FOR. Short, and money the bank received belongs to nobody and silently leaves the trust
   * account unreconciled; over, and the firm has credited debtors with more than arrived and will
   * remit clients for it. Neither is recoverable once a remittance has gone out, because
   * account_payments has no delete.
   *
   * CHECKED BEFORE ANYTHING IS WRITTEN, so a split that does not balance creates no payments at
   * all rather than three of five.
   */
  if p_parts is null or jsonb_array_length(p_parts) < 2 then
    raise exception 'A split needs at least two accounts. Use Place it for a single account.';
  end if;

  for v_part in select * from jsonb_array_elements(p_parts) loop
    v_amount := (v_part->>'amount')::numeric;
    if v_amount is null or v_amount <= 0 then
      raise exception 'Every part of a split has to be more than nothing.';
    end if;
    v_total := v_total + v_amount;
  end loop;

  if v_total <> v_line.amount then
    raise exception 'The parts come to % and the payment was %. A split has to account for all of it.',
      to_char(v_total, 'FM999999990.00'), to_char(v_line.amount, 'FM999999990.00');
  end if;

  /* AND EVERY ACCOUNT HAS TO EXIST, checked in the same pass and before the first insert. */
  for v_part in select * from jsonb_array_elements(p_parts) loop
    v_account := (v_part->>'account_id')::uuid;
    if not exists (select 1 from public.debtor_accounts where id = v_account) then
      raise exception 'One of those accounts no longer exists.';
    end if;
  end loop;

  for v_part in select * from jsonb_array_elements(p_parts) loop
    v_account := (v_part->>'account_id')::uuid;
    v_amount := (v_part->>'amount')::numeric;

    /*
     * EACH PART IS AN ORDINARY PAYMENT. It arrives unapproved like every other, is split by the
     * engine on approval, and carries the bank line so the five can be found together later.
     * `details` keeps the bank's own words, which is what somebody reads when asking why a debtor
     * was credited R900 out of a R5 000 deposit.
     */
    insert into public.account_payments (
      account_id, received_at, amount, method, reference, details,
      source, paid_to_client, created_by, bank_line_id
    ) values (
      v_account,
      (v_line.txn_date::timestamp at time zone 'Africa/Johannesburg'),
      v_amount, 'EFT',
      coalesce(v_line.reference, left(v_line.description, 60)),
      v_line.description, 'bank', false, auth.uid(), p_line
    ) returning id into v_payment;

    v_count := v_count + 1;
  end loop;

  /*
   * THE LINE IS PLACED, AND ITS OWN payment_id STAYS NULL -- no single payment is the answer to
   * "which payment is this line". The reverse link carries that, and the status is what keeps it
   * off the suspense list.
   */
  update public.bank_statement_lines
     set status = 'allocated', placed_at = public.raptor_now(), placed_by = auth.uid()
   where id = p_line;

  return v_count;
end $function$;
