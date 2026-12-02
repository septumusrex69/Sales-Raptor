-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- match_payovers_by_reference()
CREATE OR REPLACE FUNCTION public.match_payovers_by_reference()
 RETURNS TABLE(matched integer, differs integer, notes text[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  l record;
  v_run public.payover_runs%rowtype;
  v_no text;
begin
  if not public.has_capability('finance.view') then
    raise exception 'The trust account is not yours to reconcile.' using errcode = '42501';
  end if;
  matched := 0; differs := 0; notes := '{}';
  for l in
    select * from public.bank_statement_lines
     where direction = 'debit' and allocation_kind is null and payover_run_id is null
       and status = 'unallocated'
     order by txn_date, id
  loop
    v_no := public.payover_number_in(coalesce(l.reference, '') || ' ' || coalesce(l.description, ''));
    continue when v_no is null;
    select * into v_run from public.payover_runs where invoice_number = v_no;
    if not found then
      differs := differs + 1;
      notes := notes || (to_char(l.txn_date, 'DD Mon') || ': names ' || v_no || ', which is not a payover run.');
      continue;
    end if;
    if v_run.status not in ('approved', 'sent', 'paid')
       or exists (select 1 from public.bank_statement_lines x where x.payover_run_id = v_run.id) then
      differs := differs + 1;
      notes := notes || (to_char(l.txn_date, 'DD Mon') || ': names ' || v_no || ', which is '
        || case when v_run.status in ('approved', 'sent', 'paid') then 'already on the statement' else v_run.status end || '.');
      continue;
    end if;
    if round(abs(l.amount), 2) <> round(v_run.net_payover, 2) then
      differs := differs + 1;
      notes := notes || (to_char(l.txn_date, 'DD Mon') || ': names ' || v_no || ' but paid R '
        || to_char(abs(l.amount), 'FM999999990.00') || ' against R ' || to_char(v_run.net_payover, 'FM999999990.00') || '.');
      continue;
    end if;
    perform public.allocate_bank_line(l.id, 'payover', null, v_run.id);
    matched := matched + 1;
  end loop;
  return next;
end $function$;
