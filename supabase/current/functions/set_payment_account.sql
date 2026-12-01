-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- set_payment_account(p_payment uuid, p_account uuid)
CREATE OR REPLACE FUNCTION public.set_payment_account(p_payment uuid, p_account uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_pay public.account_payments%rowtype;
begin
  /* S20: MOVING A RECEIPT IS payment.move, the tick labelled "Move a receipt to another debtor" -- it checked
     payment.approve, so the tick on the settings screen decided nothing. */
  if not public.has_capability('payment.move') then
    raise exception 'Moving a receipt to another debtor needs Move a receipt to another debtor (payment.move).' using errcode = '42501';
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
  if not exists (select 1 from public.debtor_accounts where id = p_account) then
    raise exception 'That account no longer exists.' using errcode = 'P0002';
  end if;

  -- AND IT COMES OUT OF SUSPENSE BY DOING SO. Giving a parked receipt the account it belongs to IS
  -- taking it out of suspense; leaving the flag set would keep it on a list of things nobody has
  -- placed, after somebody just placed it.
  update public.account_payments
     set account_id = p_account, suspended_at = null, suspense_reason = null
   where id = p_payment;
end $function$;
