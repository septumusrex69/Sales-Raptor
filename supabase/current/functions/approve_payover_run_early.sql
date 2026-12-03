-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- approve_payover_run_early(p_run uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.approve_payover_run_early(p_run uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (public.has_capability('finance.view') and public.has_capability('payover.approve')) then
    raise exception 'Approving, issuing or undoing a payover run needs Approve a payover run (payover.approve).' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 10 then
    raise exception 'Say why this run is being approved before its payout day.' using errcode = '22023';
  end if;
  update public.payover_runs
     set early_reason = btrim(p_reason), early_by = auth.uid(), early_at = public.raptor_now(),
         released_reason = coalesce(released_reason, btrim(p_reason)),
         released_by = coalesce(released_by, auth.uid()),
         released_at = coalesce(released_at, public.raptor_now())
   where id = p_run and public.payover_run_is_open(status);
  if not found then raise exception 'That run is not open to approve.' using errcode = '22023'; end if;
  perform public.approve_payover_run(p_run);
end $function$;
