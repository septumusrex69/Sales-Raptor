-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- record_payover_send(p_run uuid, p_sent_to text, p_subject text, p_snapshot jsonb, p_pdf_path text, p_xlsx_path text)
CREATE OR REPLACE FUNCTION public.record_payover_send(p_run uuid, p_sent_to text, p_subject text, p_snapshot jsonb, p_pdf_path text, p_xlsx_path text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_run public.payover_runs%rowtype; v_version integer;
begin
  if not public.has_capability('finance.view') then
    raise exception 'Recording a payover advice is not yours to do.' using errcode = '42501';
  end if;
  select * into v_run from public.payover_runs where id = p_run;
  if not found then raise exception 'No such payover run.' using errcode = 'P0002'; end if;
  if v_run.status not in ('approved', 'sent', 'paid') then
    raise exception 'Only an approved run is sent to a client.' using errcode = '22023';
  end if;
  if v_run.status = 'approved' then perform public.assert_payover_run_due(p_run); end if;
  if nullif(btrim(coalesce(p_pdf_path, '')), '') is null or nullif(btrim(coalesce(p_xlsx_path, '')), '') is null then
    raise exception 'The copy of what was sent has to be kept with it.' using errcode = '22023';
  end if;
  select coalesce(max(version), 0) + 1 into v_version from public.payover_run_sends where run_id = p_run;
  insert into public.payover_run_sends (run_id, company_id, version, sent_by, sent_to, subject,
                                        net_payover, snapshot, pdf_path, xlsx_path)
  values (p_run, v_run.company_id, v_version, auth.uid(), btrim(p_sent_to), p_subject,
          v_run.net_payover, p_snapshot, p_pdf_path, p_xlsx_path);
  return v_version;
end $function$;
