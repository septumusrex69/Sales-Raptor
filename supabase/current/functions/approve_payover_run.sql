-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- approve_payover_run(p_run uuid)
CREATE OR REPLACE FUNCTION public.approve_payover_run(p_run uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_status text;
  v_end date;
  v_early text;
  v_why text;
begin
  if not (public.has_capability('finance.view') and public.has_capability('payover.approve')) then
    raise exception 'Approving, issuing or undoing a payover run needs Approve a payover run (payover.approve).' using errcode = '42501';
  end if;
  select status, period_end, early_reason into v_status, v_end, v_early from public.payover_runs where id = p_run;
  if v_status is null then raise exception 'No such payover run.'; end if;
  if not public.payover_run_is_open(v_status) then
    raise exception 'That run is already %.', v_status;
  end if;
  if v_end >= public.raptor_today() and nullif(btrim(coalesce(v_early, '')), '') is null then
    raise exception 'This cycle runs until %. To approve it before then, give the reason.',
      to_char(v_end, 'DD Mon YYYY') using errcode = '22023';
  end if;
  if public.raptor_today() < public.payover_pays_on(v_end) and nullif(btrim(coalesce(v_early, '')), '') is null then
    raise exception 'This run is approved on its payout day, %. Until then it stays ready and takes in anything raised for it. To approve it before then, give the reason.',
      to_char(public.payover_pays_on(v_end), 'FMDD Mon YYYY') using errcode = '22023';
  end if;

  select string_agg(b.detail, '; ') into v_why from public.payover_run_blockers(p_run) b;
  if v_why is not null then
    raise exception 'This run cannot be approved yet: %', v_why;
  end if;

  update public.payover_runs
     set status = 'approved', approved_by = auth.uid(), approved_at = public.raptor_now()
   where id = p_run;
end $function$;
