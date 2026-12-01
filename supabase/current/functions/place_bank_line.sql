-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- place_bank_line(p_line uuid, p_account uuid)
CREATE OR REPLACE FUNCTION public.place_bank_line(p_line uuid, p_account uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_line public.bank_statement_lines;
  v_payment uuid;
begin
  if not public.has_capability('finance.view') then
    raise exception 'The trust account is not yours to place a receipt in.' using errcode = '42501';
  end if;

  select * into v_line from public.bank_statement_lines where id = p_line;
  if v_line.id is null then raise exception 'That statement line no longer exists.'; end if;
  if v_line.direction <> 'credit' then
    raise exception 'Only money received can be placed against an account.';
  end if;
  if v_line.payment_id is not null then
    raise exception 'That receipt has already been placed.';
  end if;
  if not exists (select 1 from public.debtor_accounts where id = p_account) then
    raise exception 'That account no longer exists.';
  end if;

  insert into public.account_payments (
    account_id, received_at, amount, method, reference, details, source, paid_to_client,
    created_by, bank_line_id
  ) values (
    p_account,
    (v_line.txn_date::timestamp at time zone 'Africa/Johannesburg'),
    v_line.amount, 'EFT',
    coalesce(v_line.reference, left(v_line.description, 60)),
    v_line.description, 'bank', false, auth.uid(), p_line
  ) returning id into v_payment;

  update public.bank_statement_lines
     set status = 'allocated', account_id = p_account, payment_id = v_payment,
         placed_at = public.raptor_now(), placed_by = auth.uid()
   where id = p_line;

  return v_payment;
end $function$;
