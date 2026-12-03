-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- mark_payover_run_paid(p_run uuid, p_reference text, p_paid_at timestamp with time zone)
CREATE OR REPLACE FUNCTION public.mark_payover_run_paid(p_run uuid, p_reference text, p_paid_at timestamp with time zone DEFAULT raptor_now())
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (public.has_capability('finance.view') and public.has_capability('payover.pay')) then
    raise exception 'Marking a payover paid needs Mark a payover or refund paid (payover.pay).' using errcode = '42501';
  end if;
  if coalesce((select payouts_statement_only from public.firm_settings limit 1), false) then
    raise exception 'Payments out are confirmed from the bank statement only. Import the statement and allocate the line under Exceptions.' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reference, '')), '') is null then
    raise exception 'Say which EFT paid it -- the reference is what reconciles this invoice to the bank.';
  end if;
  if (select net_payover from public.payover_runs where id = p_run) < 0 then
    raise exception 'This run is below nil: the client owes us, and it comes off their next payover. There is nothing to pay.'
      using errcode = '22023';
  end if;
  if (select status from public.payover_runs where id = p_run) = 'approved' then
    perform public.assert_payover_run_due(p_run);
  end if;
  update public.payover_runs
     set status = 'paid', paid_at = p_paid_at, eft_reference = btrim(p_reference)
   where id = p_run and status in ('approved', 'sent');
  if not found then raise exception 'Only an approved or sent run can be marked paid.'; end if;
end $function$;
