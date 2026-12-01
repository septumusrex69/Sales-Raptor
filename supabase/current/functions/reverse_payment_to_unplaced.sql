-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- reverse_payment_to_unplaced(p_payment uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.reverse_payment_to_unplaced(p_payment uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_line uuid;
  v_copy uuid;
begin
  if not public.has_capability('payment.reverse') or not public.may_approve_payment() then
    raise exception 'You are not allowed to reverse a payment and put it back unplaced.' using errcode = '42501';
  end if;
  select coalesce(p.bank_line_id, (select l.id from public.bank_statement_lines l where l.payment_id = p.id limit 1))
    into v_line from public.account_payments p where p.id = p_payment;
  if v_line is null then
    raise exception 'This payment was recorded by hand, so there is no statement line to put back. Reverse it to the approval queue and reject it there.'
      using errcode = '22023';
  end if;
  v_copy := public.reverse_payment(p_payment, p_reason);
  if v_copy is not null then
    perform public.reject_payment(v_copy, 'Reversed to Needs an account: ' || btrim(p_reason), false);
  end if;
end $function$;
