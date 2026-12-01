-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- unreject_payment(p_payment uuid)
CREATE OR REPLACE FUNCTION public.unreject_payment(p_payment uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_pay public.account_payments%rowtype;
  v_line public.bank_statement_lines%rowtype;
  v_siblings integer;
begin
  if not public.may_approve_payment() then
    raise exception 'You are not allowed to change a payment.' using errcode = '42501';
  end if;
  select * into v_pay from public.account_payments where id = p_payment;
  if not found then
    raise exception 'That payment no longer exists.' using errcode = 'P0002';
  end if;
  if v_pay.rejected_at is null then return; end if;

  if v_pay.bank_line_id is not null then
    select * into v_line from public.bank_statement_lines where id = v_pay.bank_line_id;
    if v_line.payment_id is not null and v_line.payment_id <> p_payment then
      raise exception 'That receipt has since been placed on another payment, so this one cannot come back.'
        using errcode = '22023';
    end if;
    select count(*) into v_siblings
      from public.account_payments s
     where s.bank_line_id = v_pay.bank_line_id and s.id <> p_payment
       and s.rejected_at is null and s.reversed_at is null;
  end if;

  update public.account_payments
     set rejected_at = null, rejected_by = null, rejection_reason = null
   where id = p_payment;

  if v_pay.bank_line_id is not null then
    update public.bank_statement_lines
       set status = 'allocated',
           payment_id = case when v_siblings = 0 then p_payment else payment_id end,
           account_id = coalesce(account_id, case when v_siblings = 0 then v_pay.account_id end),
           placed_at = coalesce(placed_at, public.raptor_now()),
           placed_by = coalesce(placed_by, auth.uid())
     where id = v_pay.bank_line_id;
  end if;
end $function$;
