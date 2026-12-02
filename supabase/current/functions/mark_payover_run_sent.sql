-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- mark_payover_run_sent(p_run uuid)
CREATE OR REPLACE FUNCTION public.mark_payover_run_sent(p_run uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (public.has_capability('finance.view') and public.has_capability('payover.approve')) then
    raise exception 'Approving, issuing or undoing a payover run needs Approve a payover run (payover.approve).' using errcode = '42501';
  end if;
  perform public.assert_payover_run_due(p_run);
  update public.payover_runs set status = 'sent', sent_at = public.raptor_now()
   where id = p_run and status = 'approved';
  if not found then raise exception 'Only an approved run can be sent.'; end if;
end $function$;
