-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- suspend_payment(p_payment uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.suspend_payment(p_payment uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_pay public.account_payments%rowtype;
begin
  -- THE SAME PEOPLE WHO WORK THE QUEUE. Parking is a decision about a receipt sitting in that
  -- list, so it belongs to whoever may clear the list.
  if not public.may_approve_payment() then
    raise exception 'You are not allowed to move a payment to suspense.' using errcode = '42501';
  end if;
  -- THE REASON IS NOT DECORATION. It is the whole of what the next person has to go on: a receipt
  -- in suspense with no words is one nobody can place without asking who parked it and why.
  if v_reason is null then
    raise exception 'Say why it is going to suspense.' using errcode = '22023';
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
  -- ALREADY THERE IS A NO-OP, NOT A FAILURE: two people clearing one morning's queue is ordinary,
  -- and the second must not see an error for agreeing with the first.
  if v_pay.suspended_at is not null then return; end if;

  update public.account_payments
     set suspended_at = public.raptor_now(), suspense_reason = v_reason
   where id = p_payment;
end $function$;
