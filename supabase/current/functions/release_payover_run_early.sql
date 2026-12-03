-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- release_payover_run_early(p_run uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.release_payover_run_early(p_run uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_why text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not (public.has_capability('finance.view') and public.has_capability('payover.approve')) then
    raise exception 'Approving, issuing or undoing a payover run needs Approve a payover run (payover.approve).' using errcode = '42501';
  end if;
  /* Ten characters, the same floor approving early has: "x" is not a reason. */
  if length(coalesce(v_why, '')) < 10 then
    raise exception 'Say why this client is being paid before the payout day.' using errcode = '22023';
  end if;
  update public.payover_runs
     set released_at = public.raptor_now(), released_by = auth.uid(), released_reason = v_why
   where id = p_run and status = 'approved' and released_at is null;
  if not found then
    raise exception 'Only an approved run that has not been released can be released early.' using errcode = '22023';
  end if;
end $function$;
