-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- move_payment_to_cycle(p_payment uuid, p_period_start date)
CREATE OR REPLACE FUNCTION public.move_payment_to_cycle(p_payment uuid, p_period_start date)
 RETURNS date
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_pay public.account_payments%rowtype;
  v_at timestamptz;
  v_run record;
begin
  /* S20: A TESTING CONTROL, NOT A RECEIPT MOVE -- its own check (staging below, plus finance), so payment.move means
     only what its label says. */
  if not public.has_capability('finance.view') then
    raise exception 'Moving a payment between cycles is a staging tool for people with finance access.' using errcode = '42501';
  end if;
  -- STAGING ONLY, ASKED IN THE DATABASE, for the same reason reset_payover_run is: this moves
  -- money between two invoices, and a browser guard is a courtesy rather than a boundary.
  if not public.is_staging_database() then
    raise exception 'Moving a payment between cycles is a testing control and this is not the staging database.'
      using errcode = '42501';
  end if;
  if p_period_start is distinct from public.payover_cycle_start(
       (p_period_start::timestamp at time zone 'Africa/Johannesburg')) then
    raise exception 'A cycle starts on the 11th; % does not.', to_char(p_period_start, 'DD Mon YYYY')
      using errcode = '22023';
  end if;

  select * into v_pay from public.account_payments where id = p_payment;
  if not found then
    raise exception 'That payment no longer exists.' using errcode = 'P0002';
  end if;
  /* A RECEIPT SWORDFISH PAID OVER BELONGS TO NO RAPTOR CYCLE, and moving it into one is the
     first step to paying it out a second time. */
  if v_pay.paid_over_in_swordfish then
    raise exception 'That receipt was already paid over in Swordfish. It belongs to no Raptor cycle.'
      using errcode = '22023';
  end if;

  -- AN INVOICED PAYMENT DOES NOT MOVE. Its figures are on a remittance a client has had, and
  -- taking it out from under them is exactly what the reversal-as-a-negative-line rule exists to
  -- prevent. Reset the run first if that is really what is wanted.
  select r.invoice_number, r.status into v_run
    from public.payment_allocations a
    join public.payover_runs r on r.id = a.payover_run_id
   where a.payment_id = p_payment and r.status in ('approved', 'sent', 'paid')
   limit 1;
  if v_run.invoice_number is not null then
    raise exception 'That payment is on %, which is %. Reset that run first.',
      v_run.invoice_number, v_run.status using errcode = '22023';
  end if;

  -- THE CYCLE IS DECIDED BY created_at, NOT BY THE RECEIVED DATE SOMEBODY TYPED. build_payover_run
  -- claims on `p.created_at between the cycle's bounds`, so a backdated receipt still lands in the
  -- cycle it was captured in -- which is right for an audit trail and is exactly what makes a
  -- carry-forward or a negative payover untestable without this. Noon, so no timezone edge can
  -- push it into the neighbouring cycle.
  v_at := ((p_period_start + 15)::timestamp + time '12:00') at time zone 'Africa/Johannesburg';

  /* THE ALLOCATION DATE MOVES; created_at DOES NOT.
     This used to rewrite created_at, and said so honestly because created_at was what
     build_payover_run claimed on. It was always the wrong column to move: created_at is when
     the ROW was written and is the audit trail, and a testing control that edits the audit
     trail leaves no way to tell a moved receipt from one captured that day. allocated_on is
     the column that actually means "which payover cycle this was processed into", so moving a
     payment between cycles is now one honest write of the field that decides it. */
  /* S20: the cycle is the bank / capture day now, so the staging tool writes its own column rather than either. */
  update public.account_payments set cycle_test_on = v_at::date where id = p_payment;
  -- AND IT LETS GO OF ANY OPEN RUN, or the next build finds it already claimed and silently
  -- produces a run with the payment missing from both cycles.
  update public.payment_allocations set payover_run_id = null where payment_id = p_payment;

  return p_period_start;
end $function$;
