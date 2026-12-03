-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- reset_payover_run(p_run uuid)
CREATE OR REPLACE FUNCTION public.reset_payover_run(p_run uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_run public.payover_runs%rowtype;
begin
  if not (public.has_capability('finance.view') and public.has_capability('payover.approve')) then
    raise exception 'Approving, issuing or undoing a payover run needs Approve a payover run (payover.approve).' using errcode = '42501';
  end if;
  -- STAGING ONLY, ASKED IN THE DATABASE. The browser will not offer this on production, but a
  -- route guard in the browser is a courtesy and not a boundary -- the same reasoning payover.ts
  -- gives for the whole Finance section. is_staging_database() reads a row nothing in the app can
  -- write, so an Administrator cannot talk their way past it either.
  if not public.is_staging_database() then
    raise exception 'Resetting a payover run is a testing control and this is not the staging database.'
      using errcode = '42501';
  end if;

  select * into v_run from public.payover_runs where id = p_run;
  if not found then
    raise exception 'That payover run no longer exists.' using errcode = 'P0002';
  end if;

  -- EVERYTHING IT WAS HOLDING GOES BACK, so the next build re-claims it from scratch rather than
  -- finding it already spoken for and quietly producing an empty run.
  update public.payment_allocations set payover_run_id = null where payover_run_id = p_run;
  update public.payment_allocations set reversal_carried_run_id = null where reversal_carried_run_id = p_run;
  update public.payover_runs set carried_out_run_id = null where carried_out_run_id = p_run;

  -- AND THE BANK DEBIT GOES BACK ON THE UNRECONCILED LIST. Marking a run paid is matched against a
  -- real line out of the statement; leaving it reconciled against a run that no longer exists is a
  -- payment out matched to nothing, and the next test cannot reconcile it again.
  update public.bank_statement_lines
     set payover_run_id = null, status = 'unallocated', placed_at = null, placed_by = null
   where payover_run_id = p_run;

  -- THE ROW ITSELF, because UNIQUE (company_id, period_start) means leaving it would hold the
  -- cycle shut -- which is the whole thing being undone. The invoice number is freed with it, so
  -- the rebuilt run carries the same one rather than leaving a gap.
  perform set_config('raptor.reset_run', p_run::text, true);
  delete from public.payover_runs where id = p_run;
end $function$;
