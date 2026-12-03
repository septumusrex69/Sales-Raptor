-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- reconcile_bank_debit(p_line uuid, p_run uuid)
CREATE OR REPLACE FUNCTION public.reconcile_bank_debit(p_line uuid, p_run uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_line public.bank_statement_lines;
  v_status text;
  v_net numeric;
begin
  if not (public.has_capability('finance.view') and public.has_capability('payover.pay')) then
    raise exception 'The trust account is not yours to reconcile.' using errcode = '42501';
  end if;
  select * into v_line from public.bank_statement_lines where id = p_line;
  if v_line.id is null then raise exception 'That statement line no longer exists.'; end if;
  if v_line.direction <> 'debit' then
    raise exception 'Only money paid out can settle a payover run.';
  end if;
  if v_line.payover_run_id is not null then
    raise exception 'That payment out is already against a run.';
  end if;
  select status, net_payover into v_status, v_net from public.payover_runs where id = p_run;
  if v_status is null then raise exception 'No such payover run.'; end if;
  /* A RUN MARKED PAID BY HAND IS STILL MATCHED WHEN ITS DEBIT ARRIVES (the firm, 8 Oct: a payment
     can be completed from the run or from Payments to make, and the statement confirms it) --
     once. Its paid_at and reference are kept; only the line is tied to it. */
  if v_status not in ('approved', 'sent', 'paid') then
    raise exception 'Only an approved, sent or paid run can be settled, and that one is %.', v_status;
  end if;
  if v_status = 'paid' and exists (select 1 from public.bank_statement_lines x where x.payover_run_id = p_run) then
    raise exception 'That run is already on the statement.';
  end if;
  if abs(v_line.amount) <> v_net then
    raise exception 'That payment out is % and the run is %. Pick the run that matches, or ask why they differ.',
      to_char(abs(v_line.amount), 'FM999999990.00'), to_char(v_net, 'FM999999990.00');
  end if;
  update public.bank_statement_lines
     set payover_run_id = p_run, status = 'reconciled',
         placed_at = public.raptor_now(), placed_by = auth.uid()
   where id = p_line;
  update public.payover_runs
     set status = 'paid', paid_at = coalesce(paid_at, (v_line.txn_date::timestamp at time zone 'Africa/Johannesburg')),
         eft_reference = coalesce(eft_reference, left(v_line.description, 80))
   where id = p_run and status in ('approved', 'sent');
end $function$;
