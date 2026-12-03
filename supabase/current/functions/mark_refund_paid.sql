-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- mark_refund_paid(p_refund uuid, p_reference text, p_paid_at timestamp with time zone)
CREATE OR REPLACE FUNCTION public.mark_refund_paid(p_refund uuid, p_reference text, p_paid_at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
begin
  if not (public.has_capability('finance.view') and public.has_capability('payover.pay')) then
    raise exception 'Paying out of the trust account is not yours to record.' using errcode = '42501';
  end if;
  /* WHEN THE STATEMENT IS THE ONLY WAY (the firm, for go-live): nothing is paid until the bank says so. */
  if coalesce((select payouts_statement_only from public.firm_settings limit 1), false) then
    raise exception 'Payments out are confirmed from the bank statement only. Import the statement and allocate the line under Exceptions.' using errcode = '42501';
  end if;
  if v_ref is null then
    raise exception 'Say which EFT paid it -- the reference is what ties it to the bank statement.' using errcode = '22023';
  end if;
  update public.trust_payments_out
     set paid_at = coalesce(p_paid_at, public.raptor_now()), paid_reference = v_ref
   where id = p_refund and paid_at is null and cancelled_at is null;
  if not found then
    raise exception 'Only a refund that is still due can be marked paid.' using errcode = '22023';
  end if;
end $function$;
