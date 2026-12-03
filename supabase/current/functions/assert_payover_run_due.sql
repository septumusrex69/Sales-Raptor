-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- assert_payover_run_due(p_run uuid)
CREATE OR REPLACE FUNCTION public.assert_payover_run_due(p_run uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_run public.payover_runs%rowtype;
begin
  if not public.has_capability('finance.view') then
    raise exception 'The trust account is not yours to pay from.' using errcode = '42501';
  end if;
  select * into v_run from public.payover_runs where id = p_run;
  if not found then raise exception 'No such payover run.' using errcode = 'P0002'; end if;
  if public.raptor_today() < public.payover_pays_on(v_run.period_end) and v_run.released_at is null then
    raise exception '% pays over on %. Its advice goes out and it is paid on that day, not before. Release it early, with a reason, if this client is to be paid now.',
      v_run.invoice_number, to_char(public.payover_pays_on(v_run.period_end), 'FMDD Mon YYYY')
      using errcode = '22023';
  end if;
end $function$;
