-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- release_payment_from_suspense(p_payment uuid)
CREATE OR REPLACE FUNCTION public.release_payment_from_suspense(p_payment uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.may_approve_payment() then
    raise exception 'You are not allowed to move a payment out of suspense.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.account_payments where id = p_payment) then
    raise exception 'That payment no longer exists.' using errcode = 'P0002';
  end if;
  update public.account_payments
     set suspended_at = null, suspense_reason = null
   where id = p_payment;
end $function$;
