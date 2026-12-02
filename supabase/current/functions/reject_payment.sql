-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- reject_payment(p_payment uuid, p_reason text, p_not_a_receipt boolean)
CREATE OR REPLACE FUNCTION public.reject_payment(p_payment uuid, p_reason text, p_not_a_receipt boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_pay public.account_payments%rowtype;
  v_line uuid;
  v_siblings integer;
begin
  if not public.may_approve_payment() then
    raise exception 'You are not allowed to reject a payment.' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'Say why it is being rejected.' using errcode = '22023';
  end if;
  select * into v_pay from public.account_payments where id = p_payment;
  if not found then
    raise exception 'That payment no longer exists.' using errcode = 'P0002';
  end if;
  if v_pay.approved_at is not null then
    raise exception 'That payment has been approved and split. Reverse it instead.' using errcode = '22023';
  end if;
  if v_pay.reversed_at is not null then
    raise exception 'That payment was reversed.' using errcode = '22023';
  end if;
  if v_pay.rejected_at is not null then return; end if;

  v_line := coalesce(
    v_pay.bank_line_id,
    (select l.id from public.bank_statement_lines l where l.payment_id = p_payment));

  update public.account_payments
     set rejected_at = public.raptor_now(), rejected_by = auth.uid(), rejection_reason = v_reason,
         bank_line_id = v_line,
         suspended_at = null, suspense_reason = null
   where id = p_payment;

  if v_line is not null then
    select count(*) into v_siblings
      from public.account_payments s
     where s.bank_line_id = v_line and s.id <> p_payment
       and s.rejected_at is null and s.reversed_at is null;
    if v_siblings = 0 then
      update public.bank_statement_lines
         set status = case when p_not_a_receipt then 'excluded' else 'unallocated' end,
             payment_id = null,
             account_id = case when p_not_a_receipt then account_id else null end,
             placed_at = null, placed_by = null
       where id = v_line;
    end if;
  end if;
end $function$;
