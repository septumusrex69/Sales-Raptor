-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- void_payover_run(p_run uuid)
CREATE OR REPLACE FUNCTION public.void_payover_run(p_run uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- ADMINISTRATOR ONLY, AND IT HAD NO GUARD AT ALL. This is security definer, so row-level
  -- security does not apply, and EXECUTE was granted to anon besides -- Supabase's default on a
  -- new public-schema function. Anybody who could reach the API could throw away a client's
  -- working payover: every allocation released, every line dropped. Found by the revoke list
  -- written for the client account, which is exactly the job that list does.
  if not (public.has_capability('finance.view') and public.has_capability('payover.approve')) then
    raise exception 'Approving, issuing or undoing a payover run needs Approve a payover run (payover.approve).' using errcode = '42501';
  end if;
  update public.payment_allocations set payover_run_id = null where payover_run_id = p_run;
  update public.payment_allocations set reversal_carried_run_id = null where reversal_carried_run_id = p_run;
  update public.payover_runs set carried_out_run_id = null where carried_out_run_id = p_run;
  /* AND THE CLIENT CHARGES, or they stay pointing at a voided run and are never set off. */
  update public.client_charges set payover_run_id = null where payover_run_id = p_run;
  delete from public.payover_run_lines where run_id = p_run;
  update public.payover_runs set status = 'void'
   where id = p_run and public.payover_run_is_open(status);
  if not found then raise exception 'Only a run that has not been approved can be voided.'; end if;
end $function$;
